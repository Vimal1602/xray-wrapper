

# ARCHITECTURE.md

**X-Ray Multi-Layer Decision & Diagnostics Architecture**

---

## 1. System Overview (Architecture Only)

The system is composed of **two tightly scoped components**:

1. **Decision Component** – produces a final decision
2. **Diagnostics Component** – attacks the reasoning behind that decision

Every intermediate artifact is **persisted** so failures can be localized to a **specific step**.

```
Application
   |
   | (X-Ray SDK)
   v
┌────────────────────────────┐
│        X-Ray API            │
│  /api/decisions             │
└─────────────┬──────────────┘
              |
              v
┌────────────────────────────┐
│   PostgreSQL (JSONB)        │
│  Full decision audit trail  │
└────────────────────────────┘
```

---

<img width="450" height="450" align="center" alt="Screenshot 2026-01-05 at 2 17 09 PM" src="https://github.com/user-attachments/assets/808cfa1b-30dc-4ebb-ab5c-666b5edcf389" />

## 2. Multi-Layer Decision Architecture

```
LLM Proposal Generator (purple)
        ↓
Rule Validator (red / green)
        ↓
ML Classifier (blue)
        ↓
Decision Combiner (orange)   ← ONLY authority
        ↓
LLM Critic (yellow)          ← diagnostics only
```

### Authority Model (Strict)

| Layer    | Propose | Reject | Decide |
| -------- | ------- | ------ | ------ |
| LLM      | ✅       | ❌      | ❌      |
| Rules    | ❌       | ✅      | ❌      |
| ML       | ❌       | ❌      | ❌      |
| Combiner | ❌       | ❌      | ✅      |
| Critic   | ❌       | ❌      | ❌      |

---

## 3. Phase 1 – Database & Infrastructure

### 3.1 Core Tables (`003_decision_traces.sql`)

#### `decision_traces`

Final outcome per step.

```sql
id UUID PK
run_id UUID
step_name TEXT
step_type TEXT
final_decision TEXT
final_score FLOAT
weights JSONB
created_at TIMESTAMP
```

---

#### `llm_proposals`

Raw LLM hypotheses (top-K).

```sql
id UUID PK
decision_trace_id UUID FK
proposals JSONB
model TEXT
latency_ms INT
created_at TIMESTAMP
```

Example `proposals`:

```json
[
  { "category": "Phone Cases", "confidence": 0.61, "reason": "mentions iPhone" },
  { "category": "Mobile Accessories", "confidence": 0.27 },
  { "category": "Laptop Accessories", "confidence": 0.12 }
]
```

---

#### `rule_validations`

Deterministic rule enforcement.

```sql
id UUID PK
decision_trace_id UUID FK
allowed JSONB
rejected JSONB
created_at TIMESTAMP
```

```json
{
  "allowed": ["Phone Cases", "Mobile Accessories"],
  "rejected": {
    "Laptop Accessories": "no laptop entity present"
  }
}
```

---

#### `ml_classifications`

Statistical probabilities.

```sql
id UUID PK
decision_trace_id UUID FK
probabilities JSONB
model_version TEXT
created_at TIMESTAMP
```

```json
{
  "Phone Cases": 0.87,
  "Mobile Accessories": 0.11,
  "Laptop Accessories": 0.02
}
```

---

#### `critic_reviews`

Post-hoc diagnostic critique.

```sql
id UUID PK
decision_trace_id UUID FK
verdict TEXT
confidence FLOAT
issues JSONB
missing_evidence JSONB
created_at TIMESTAMP
```

```json
{
  "verdict": "WEAK_SUPPORT",
  "confidence": 0.4,
  "issues": ["Missing device compatibility"],
  "missing_evidence": ["device_model"]
}
```

---

### 3.2 Views & Functions

* `v_decision_audit_trail` – full step-by-step breakdown
* `v_llm_ml_agreement` – LLM vs ML divergence
* `v_critic_patterns` – recurring critique themes
* `get_decision_breakdown(run_id)` → single JSON object for UI/debugging

---


## 4. Phase 2 – Core Decision Logic

### 4.1 LLM Proposal Generator

* Generates top-K hypotheses
* Never selects a winner
* Output is stored **before any filtering**

Purpose:
➡️ Verify whether the correct option was ever considered.

---

### 4.2 Rule Validator (`rule-validator.js`)

* Enforces hard constraints
* Has veto power
* Deterministic
* Cached (60s TTL)

Purpose:
➡️ Identify if valid options were wrongly eliminated.

---

### 4.3 ML Classifier (`ml-classifier.js`)

* Produces calibrated probabilities
* No reasoning, no hallucinations
* Replaceable model interface

Purpose:
➡️ Ground LLM proposals in historical data.

---

### 4.4 Decision Combiner (`multi-layer-decision.js`)

Only component allowed to decide.

```text
score = 0.3 × LLM + 0.5 × ML + 0.2 × Rule
```

Stored as:

```json
{
  "final_decision": "Phone Cases",
  "final_score": 0.69,
  "weights": {
    "llm": 0.3,
    "ml": 0.5,
    "rule": 0.2
  }
}
```

Purpose:
➡️ Make weighting mistakes visible and auditable.

---

### 4.5 Constrained LLM Critic (`llm-critic.js`)

Runs **after** decision.

Constraints:

* Cannot propose alternatives
* Cannot override
* Cannot add external knowledge

Purpose:
➡️ Attack assumptions and expose weak evidence.

---

## 5. Phase 3 – API Layer (`routes/decisions.js`)

### POST `/api/decisions`

Creates a decision + full trace.

**Request**

```json
{
  "product": {
    "title": "iPhone Case",
    "description": "Protective silicone case"
  }
}
```

**Response**

```json
{
  "trace_id": "uuid",
  "final_decision": "Phone Cases",
  "final_score": 0.69
}
```

---
Runs (pipeline boundary)

POST /api/runs – Starts a traceable execution context for a multi-step decision flow.

GET /api/runs/:id – Retrieves the full execution context to debug where a decision failed.

GET /api/runs – Lists past runs for comparison and failure analysis.

POST /api/runs/:id/steps – Records inputs, candidates, filters, outputs, and signals for a decision step.

GET /api/steps/:id – Inspects a single step to understand what data was available and what was eliminated.

GET /api/steps – Queries steps across runs to find recurring failure patterns.


### GET `/api/decisions/:id`

Returns full decision breakdown.

---

### GET `/api/decisions/:id/critic`

Returns only diagnostic critique.

---

### GET `/api/decisions/stats/agreement`

LLM vs ML agreement rates.

---

### GET `/api/decisions/stats/critic-patterns`

Common failure patterns.

---

### GET `/api/decisions`

Paginated list with filters.

---

## 6. Phase 4 – SDK Integration (`xray-sdk.js`)

### SDK Contract

```js
const client = new XRayClient();

const runId = await client.startRun({
  pipeline_name: 'product_categorization',
  product_id: 'prod_123'
});

const result = await client.recordDecision(
  runId,
  { step_name: 'categorization', step_type: 'categorization' },
  productPayload
);
```

SDK Responsibilities:

* Passive observer
* Non-blocking
* Drops data on failure
* Never alters decision behavior

---

## 7. Phase 6 – Frontend Visualization

Uses `get_decision_breakdown(run_id)`.

UI shows:

* Timeline of layers
* LLM proposals
* Rule rejections
* ML probabilities
* Final score
* Critic verdict

Purpose:
➡️ Humans debug visually, not by SQL.

---

## 8. Error Localization Matrix

| Failure Symptom         | Inspect                   |
| ----------------------- | ------------------------- |
| Correct option missing  | `llm_proposals`           |
| Option rejected         | `rule_validations`        |
| Low confidence decision | `ml_classifications`      |
| Weighting issue         | `decision_traces.weights` |
| Overconfidence          | `critic_reviews`          |

---

## 9. Key Architectural Guarantees

* Every decision is reproducible
* No hidden authority
* Diagnostics never mutate outcomes
* Errors are localized, not guessed

This architecture does not promise correctness.
It guarantees **explainability under failure**.
