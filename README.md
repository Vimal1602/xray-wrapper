# X-Ray Decision Intelligence System

A decision audit and failure intelligence system for billion-scale competitor matching pipelines. This system identifies errors, detects LLM hallucinations indirectly, and learns from failures without LLM retraining.

## Philosophy

**This is NOT a logging system. This is a decision intelligence system.**

- **LLM reasoning is hypothesis, not truth**: We detect errors via inconsistency, not by trusting LLM explanations
- **Errors are detected via inconsistency**: Disagreement signals, downstream rejection patterns, semantic similarity
- **We debug decision boundaries, not raw data**: Store only decision-useful evidence
- **Observability ≠ intelligence**: Less data, more signal
- **Never block production**: SDK uses buffered writes with circuit breaker

## Architecture

```
Product Pipeline
   ↓
X-Ray SDK (Node.js)
   ↓
Express Ingestion API
   ↓
PostgreSQL (metadata, signals, failure patterns)
   ↓
S3/Local Storage (forensic artifacts)
   ↓
Failure Intelligence Engine (async jobs)
   ↓
Rules / Prompt Guards / Retrieval Bias
   ↓
Improved Next Runs
```

## Quick Start

### 1. Install Dependencies

```bash
cd xray-system
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
# Edit .env with your database credentials
```

### 3. Initialize Database

```bash
npm run db:init
```

### 4. Start API Server

```bash
npm run dev
```

### 5. Start Intelligence Engine

```bash
# In a separate terminal
npm run intelligence:start
```

### 6. Run Mock Pipeline

```bash
npm run test:pipeline
```

## SDK Integration

### Basic Usage

```javascript
const XRayClient = require('./backend/xray-sdk');

const xray = new XRayClient({
  apiUrl: 'http://localhost:4000/api'
});

// Start a run
const runId = await xray.startRun({
  pipeline_name: 'competitor_matching_v1',
  product_id: 'p123'
});

// Record a step
await xray.recordStep(runId, {
  step_name: 'categorization',
  step_type: 'categorization',
  input_count: 1,
  output_count: 1,
  duration_ms: 150,
  confidence_score: 0.85,
  
  // Disagreement signal
  outputs: {
    llm_output: 'Phone Cases',
    rule_output: 'Phone Cases',
    ml_output: 'Phone Cases'
  },
  
  // Similarity signal
  similarity_data: {
    input_text: 'iPhone 14 Case',
    output_text: 'Phone Cases',
    input_embedding: [...],
    output_embedding: [...]
  }
});

// Always close to flush buffer
await xray.close();
```

## Signal Types

### 1. Disagreement Signal
Compares outputs from independent systems (LLM vs rules vs ML):
- Agreement score < 0.7 → Anomaly detected
- LLM isolated from rule+ML consensus → Likely hallucination

### 2. Similarity Signal
Measures semantic distance between input and output:
- Similarity < 0.55 → Anomaly detected
- Uses embedding cosine similarity or Jaccard similarity

### 3. Rejection Signal
Analyzes downstream drop rates:
- Drop rate > 95% → Massive drop, upstream failure suspected
- Tracks rejection breakdown by reason

## Artifact Storage Strategy

### Aggregated Statistics (DEFAULT)
- Counts, drop rates, rejection breakdowns
- Score histograms
- Always stored

### Top-K Candidates (K ≤ 50)
- For ranking/selection steps
- Stores top candidates only

### Rejection Samples
- Up to 10 samples per rejection reason
- Highly valuable for debugging

### Full Snapshot (RARE, CONDITIONAL)
Triggered only when:
- Drop rate > 95%
- Confidence < threshold
- Known failure pattern matched
- **Auto-deleted after TTL**

## Failure Intelligence

### Pattern Detection
The system automatically:
1. Analyzes anomalous runs
2. Extracts failure signatures
3. Tracks pattern frequency
4. Calculates confidence scores

### Rule Promotion
High-confidence patterns are promoted to rules:

**Prompt Guards (Soft)**
```json
{
  "rule_type": "prompt_guard",
  "constraint": "Products containing 'iphone case' should not map to Laptop Accessories"
}
```

**Retrieval Bias (Strong)**
```json
{
  "rule_type": "retrieval_bias",
  "biases": {
    "boost": ["Phone Cases"],
    "demote": ["Laptop Accessories"]
  }
}
```

**Deterministic Override (Strongest)**
```json
{
  "rule_type": "deterministic_override",
  "condition": "llm_isolated",
  "action": "use_rule_output"
}
```

## API Endpoints

### Runs
- `POST /api/runs` - Create run
- `GET /api/runs` - List runs (filter by anomaly, status)
- `GET /api/runs/:id` - Get run details with steps
- `POST /api/runs/:id/steps` - Record step execution

### Steps
- `GET /api/steps` - Query steps (filter by drop_rate, similarity, etc.)
- `GET /api/steps/:id` - Get step details
- `GET /api/steps/stats/summary` - Aggregated statistics

### Failures
- `GET /api/failures` - List failure patterns
- `GET /api/failures/:id` - Get pattern details
- `POST /api/failures/:id/promote` - Promote to rule
- `GET /api/failures/stats/trending` - Trending patterns

### Rules
- `GET /api/rules` - List all rules
- `POST /api/rules` - Create rule
- `PUT /api/rules/:id` - Update rule
- `DELETE /api/rules/:id` - Delete rule

## Database Schema

7 core tables:
- `runs` - Pipeline run metadata
- `steps` - Step execution records
- `step_signals` - Signal data (JSONB)
- `s3_artifacts` - Artifact metadata with TTL
- `failure_patterns` - Detected patterns with frequency
- `rule_overrides` - Promoted rules
- `anomaly_flags` - Flagged runs

Optimized indexes on:
- `step_type`, `drop_rate`, `agreement_score`, `semantic_similarity`

## Configuration

Key environment variables:

```bash
# Anomaly Thresholds
DROP_RATE_THRESHOLD=0.95
SIMILARITY_THRESHOLD=0.55
DISAGREEMENT_THRESHOLD=0.7

# Intelligence Engine
ANALYSIS_INTERVAL_MS=60000
FAILURE_PATTERN_MIN_FREQUENCY=3
RULE_PROMOTION_THRESHOLD=10

# SDK
SDK_BUFFER_SIZE=100
SDK_FLUSH_INTERVAL_MS=5000
```

## Production Deployment

### Scale Considerations
- Use managed PostgreSQL (AWS RDS, Google Cloud SQL)
- Enable read replicas for query performance
- Use S3 with lifecycle policies for artifacts
- Horizontal scaling for Express API
- Message queue (SQS, RabbitMQ) for async jobs

### Monitoring
- Track SDK flush latency (should be < 100ms)
- Monitor circuit breaker status
- Alert on high anomaly rates
- Track rule effectiveness

## License

MIT
