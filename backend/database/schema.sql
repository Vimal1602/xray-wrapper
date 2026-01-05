-- X-Ray Decision Intelligence System - Database Schema
-- PostgreSQL 12+

-- Runs table: stores pipeline run metadata
CREATE TABLE IF NOT EXISTS runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id VARCHAR(255) UNIQUE NOT NULL,
    pipeline_name VARCHAR(255) NOT NULL,
    product_id VARCHAR(255),
    started_at TIMESTAMP NOT NULL DEFAULT NOW(),
    completed_at TIMESTAMP,
    total_duration_ms INTEGER,
    status VARCHAR(50) DEFAULT 'running',
    anomaly_score DECIMAL(3,2) DEFAULT 0,
    has_anomaly BOOLEAN DEFAULT FALSE,
    metadata JSONB,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Steps table: stores step execution records
CREATE TABLE IF NOT EXISTS steps (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID REFERENCES runs(id) ON DELETE CASCADE,
    step_name VARCHAR(255) NOT NULL,
    step_type VARCHAR(50) NOT NULL, -- categorization, recall, filter, rank, select
    input_count INTEGER NOT NULL DEFAULT 0,
    output_count INTEGER NOT NULL DEFAULT 0,
    drop_rate DECIMAL(5,4),
    duration_ms INTEGER NOT NULL,
    confidence_score DECIMAL(3,2),
    started_at TIMESTAMP NOT NULL,
    completed_at TIMESTAMP NOT NULL,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Step signals: stores signal data (disagreement, similarity, rejection patterns)
CREATE TABLE IF NOT EXISTS step_signals (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    step_id UUID REFERENCES steps(id) ON DELETE CASCADE,
    signal_type VARCHAR(50) NOT NULL, -- disagreement, similarity, rejection
    signal_data JSONB NOT NULL,
    agreement_score DECIMAL(3,2),
    semantic_similarity DECIMAL(3,2),
    anomaly_detected BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- S3 artifacts: stores artifact metadata with S3 keys and TTL
CREATE TABLE IF NOT EXISTS s3_artifacts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    step_id UUID REFERENCES steps(id) ON DELETE CASCADE,
    artifact_type VARCHAR(50) NOT NULL, -- aggregated_stats, top_k, rejection_samples, full_snapshot
    storage_key VARCHAR(500) NOT NULL,
    file_size_bytes INTEGER,
    ttl_expires_at TIMESTAMP,
    metadata JSONB,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Failure patterns: detected failure signatures with frequency
CREATE TABLE IF NOT EXISTS failure_patterns (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    pattern_hash VARCHAR(64) UNIQUE NOT NULL,
    failure_type VARCHAR(100) NOT NULL,
    step_type VARCHAR(50) NOT NULL,
    signal_signature JSONB NOT NULL,
    frequency INTEGER DEFAULT 1,
    confidence DECIMAL(3,2) DEFAULT 0,
    first_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
    last_seen_at TIMESTAMP NOT NULL DEFAULT NOW(),
    promoted_to_rule BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Rule overrides: deterministic rules promoted from patterns
CREATE TABLE IF NOT EXISTS rule_overrides (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    rule_type VARCHAR(50) NOT NULL, -- prompt_guard, retrieval_bias, deterministic_override
    rule_name VARCHAR(255) NOT NULL,
    rule_config JSONB NOT NULL,
    source_pattern_id UUID REFERENCES failure_patterns(id),
    enabled BOOLEAN DEFAULT TRUE,
    version INTEGER DEFAULT 1,
    created_by VARCHAR(255),
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Anomaly flags: flagged runs for investigation
CREATE TABLE IF NOT EXISTS anomaly_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id UUID REFERENCES runs(id) ON DELETE CASCADE,
    step_id UUID REFERENCES steps(id) ON DELETE CASCADE,
    flag_type VARCHAR(100) NOT NULL,
    severity VARCHAR(20) NOT NULL, -- low, medium, high, critical
    description TEXT,
    auto_detected BOOLEAN DEFAULT TRUE,
    investigated BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT NOW()
);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_runs_run_id ON runs(run_id);
CREATE INDEX IF NOT EXISTS idx_runs_started_at ON runs(started_at DESC);
CREATE INDEX IF NOT EXISTS idx_runs_anomaly ON runs(has_anomaly, anomaly_score DESC);
CREATE INDEX IF NOT EXISTS idx_runs_status ON runs(status);

CREATE INDEX IF NOT EXISTS idx_steps_run_id ON steps(run_id);
CREATE INDEX IF NOT EXISTS idx_steps_type ON steps(step_type);
CREATE INDEX IF NOT EXISTS idx_steps_drop_rate ON steps(drop_rate DESC);
CREATE INDEX IF NOT EXISTS idx_steps_confidence ON steps(confidence_score);

CREATE INDEX IF NOT EXISTS idx_signals_step_id ON step_signals(step_id);
CREATE INDEX IF NOT EXISTS idx_signals_type ON step_signals(signal_type);
CREATE INDEX IF NOT EXISTS idx_signals_agreement ON step_signals(agreement_score);
CREATE INDEX IF NOT EXISTS idx_signals_similarity ON step_signals(semantic_similarity);
CREATE INDEX IF NOT EXISTS idx_signals_anomaly ON step_signals(anomaly_detected);

CREATE INDEX IF NOT EXISTS idx_artifacts_step_id ON s3_artifacts(step_id);
CREATE INDEX IF NOT EXISTS idx_artifacts_type ON s3_artifacts(artifact_type);
CREATE INDEX IF NOT EXISTS idx_artifacts_ttl ON s3_artifacts(ttl_expires_at);

CREATE INDEX IF NOT EXISTS idx_patterns_hash ON failure_patterns(pattern_hash);
CREATE INDEX IF NOT EXISTS idx_patterns_type ON failure_patterns(failure_type);
CREATE INDEX IF NOT EXISTS idx_patterns_step_type ON failure_patterns(step_type);
CREATE INDEX IF NOT EXISTS idx_patterns_frequency ON failure_patterns(frequency DESC);
CREATE INDEX IF NOT EXISTS idx_patterns_promoted ON failure_patterns(promoted_to_rule);

CREATE INDEX IF NOT EXISTS idx_rules_type ON rule_overrides(rule_type);
CREATE INDEX IF NOT EXISTS idx_rules_enabled ON rule_overrides(enabled);

CREATE INDEX IF NOT EXISTS idx_anomalies_run_id ON anomaly_flags(run_id);
CREATE INDEX IF NOT EXISTS idx_anomalies_severity ON anomaly_flags(severity);
CREATE INDEX IF NOT EXISTS idx_anomalies_investigated ON anomaly_flags(investigated);

-- Function to automatically calculate drop rate
CREATE OR REPLACE FUNCTION calculate_drop_rate()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.input_count > 0 THEN
        NEW.drop_rate := 1.0 - (NEW.output_count::DECIMAL / NEW.input_count::DECIMAL);
    ELSE
        NEW.drop_rate := 0;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trigger_calculate_drop_rate
    BEFORE INSERT OR UPDATE ON steps
    FOR EACH ROW
    EXECUTE FUNCTION calculate_drop_rate();

-- Function to clean up expired artifacts
CREATE OR REPLACE FUNCTION cleanup_expired_artifacts()
RETURNS INTEGER AS $$
DECLARE
    deleted_count INTEGER;
BEGIN
    DELETE FROM s3_artifacts
    WHERE ttl_expires_at IS NOT NULL
    AND ttl_expires_at < NOW();
    
    GET DIAGNOSTICS deleted_count = ROW_COUNT;
    RETURN deleted_count;
END;
$$ LANGUAGE plpgsql;

-- View for anomalous runs with details
CREATE OR REPLACE VIEW v_anomalous_runs AS
SELECT 
    r.id,
    r.run_id,
    r.pipeline_name,
    r.started_at,
    r.total_duration_ms,
    r.anomaly_score,
    COUNT(DISTINCT s.id) as total_steps,
    COUNT(DISTINCT af.id) as anomaly_count,
    MAX(s.drop_rate) as max_drop_rate,
    MIN(ss.semantic_similarity) as min_similarity,
    MIN(ss.agreement_score) as min_agreement
FROM runs r
LEFT JOIN steps s ON r.id = s.run_id
LEFT JOIN anomaly_flags af ON r.id = af.run_id
LEFT JOIN step_signals ss ON s.id = ss.step_id
WHERE r.has_anomaly = TRUE
GROUP BY r.id, r.run_id, r.pipeline_name, r.started_at, r.total_duration_ms, r.anomaly_score;

-- View for failure pattern analysis
CREATE OR REPLACE VIEW v_failure_pattern_stats AS
SELECT 
    fp.id,
    fp.failure_type,
    fp.step_type,
    fp.frequency,
    fp.confidence,
    fp.promoted_to_rule,
    COUNT(DISTINCT ro.id) as rule_count,
    fp.first_seen_at,
    fp.last_seen_at,
    EXTRACT(EPOCH FROM (fp.last_seen_at - fp.first_seen_at)) / 3600 as hours_active
FROM failure_patterns fp
LEFT JOIN rule_overrides ro ON fp.id = ro.source_pattern_id
GROUP BY fp.id, fp.failure_type, fp.step_type, fp.frequency, fp.confidence, 
         fp.promoted_to_rule, fp.first_seen_at, fp.last_seen_at;
