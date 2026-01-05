const { v4: uuidv4 } = require('uuid');
const fetch = require('node-fetch');
const SignalDetector = require('./utils/signal-detector');

/**
 * X-Ray SDK Client
 * Instruments pipeline steps with non-blocking signal capture
 * Philosophy: Never block production pipeline execution
 */
class XRayClient {
    constructor(config = {}) {
        this.apiUrl = config.apiUrl || process.env.XRAY_API_URL || 'http://localhost:4000/api';
        this.bufferSize = config.bufferSize || parseInt(process.env.SDK_BUFFER_SIZE || '100');
        this.flushInterval = config.flushInterval || parseInt(process.env.SDK_FLUSH_INTERVAL_MS || '5000');
        this.maxRetries = config.maxRetries || parseInt(process.env.SDK_MAX_RETRIES || '3');
        this.enabled = config.enabled !== false;

        // Internal state
        this.buffer = [];
        this.flushTimer = null;
        this.signalDetector = new SignalDetector();
        this.circuitBreakerOpen = false;
        this.failureCount = 0;

        // Start auto-flush
        if (this.enabled) {
            this._startAutoFlush();
        }
    }

    /**
     * Start a new pipeline run
     * @param {Object} runData - Run metadata
     * @returns {string} Run ID
     */
    async startRun(runData) {
        if (!this.enabled) return null;

        const runId = runData.run_id || uuidv4();
        const run = {
            run_id: runId,
            pipeline_name: runData.pipeline_name,
            product_id: runData.product_id,
            metadata: runData.metadata || {},
            started_at: new Date().toISOString()
        };

        // Non-blocking write
        this._bufferWrite('run', run);

        return runId;
    }

    /**
     * Record a pipeline step execution
     * @param {string} runId - Run ID
     * @param {Object} stepData - Step execution data
     * @returns {Promise<void>}
     */
    async recordStep(runId, stepData) {
        if (!this.enabled) return;

        const stepId = uuidv4();
        const startTime = Date.now();

        try {
            // Validate required fields
            this._validateStepData(stepData);

            // Build step record
            const step = {
                step_id: stepId,
                run_id: runId,
                step_name: stepData.step_name,
                step_type: stepData.step_type,
                input_count: stepData.input_count || 0,
                output_count: stepData.output_count || 0,
                duration_ms: stepData.duration_ms,
                confidence_score: stepData.confidence_score,
                started_at: stepData.started_at || new Date().toISOString(),
                completed_at: stepData.completed_at || new Date().toISOString()
            };

            // Compute signals
            const signals = this._computeSignals(stepData);

            // Detect anomalies
            const anomalyResult = this.signalDetector.detectAnomalies(signals);

            // Determine artifact storage strategy
            const artifacts = await this._determineArtifacts(step, stepData, anomalyResult);

            // Buffer the complete step record
            this._bufferWrite('step', {
                step,
                signals,
                anomaly: anomalyResult,
                artifacts
            });

            const recordTime = Date.now() - startTime;
            if (recordTime > 100) {
                console.warn(`X-Ray SDK: Step recording took ${recordTime}ms - may impact pipeline`);
            }

        } catch (error) {
            console.error('X-Ray SDK: Error recording step:', error);
            // Never throw - SDK must not break pipeline
        }
    }

    /**
     * Compute all signals for a step
     * @param {Object} stepData - Step execution data
     * @returns {Array} Array of signal objects
     */
    _computeSignals(stepData) {
        const signals = [];

        // 1. Disagreement Signal
        if (stepData.outputs) {
            const disagreementSignal = this.signalDetector.computeDisagreementSignal(stepData.outputs);
            signals.push(disagreementSignal);
        }

        // 2. Similarity Signal
        if (stepData.similarity_data) {
            const similaritySignal = this.signalDetector.computeSimilaritySignal(stepData.similarity_data);
            signals.push(similaritySignal);
        }

        // 3. Rejection Signal
        if (stepData.rejection_data) {
            const rejectionSignal = this.signalDetector.computeRejectionSignal(stepData.rejection_data);
            signals.push(rejectionSignal);
        }

        return signals;
    }

    /**
     * Determine which artifacts to store based on step data and anomalies
     * @param {Object} step - Step record
     * @param {Object} stepData - Original step data
     * @param {Object} anomalyResult - Anomaly detection result
     * @returns {Object} Artifact storage instructions
     */
    async _determineArtifacts(step, stepData, anomalyResult) {
        const artifacts = {
            store_aggregated_stats: true,
            store_top_k: false,
            store_rejection_samples: false,
            store_full_snapshot: false,
            data: {}
        };

        // Always store aggregated stats
        artifacts.data.aggregated_stats = {
            step_id: step.step_id,
            input_count: step.input_count,
            output_count: step.output_count,
            drop_rate: step.input_count > 0 ? 1.0 - (step.output_count / step.input_count) : 0,
            duration_ms: step.duration_ms,
            rejection_breakdown: stepData.rejection_breakdown,
            score_histogram: stepData.score_histogram
        };

        // Store top-K for ranking/selection steps
        if (['rank', 'select'].includes(step.step_type) && stepData.candidates) {
            artifacts.store_top_k = true;
            artifacts.data.top_k = {
                step_id: step.step_id,
                candidates: stepData.candidates
            };
        }

        // Store rejection samples for filter steps with high drop rate
        const dropRate = step.input_count > 0 ? 1.0 - (step.output_count / step.input_count) : 0;
        if (step.step_type === 'filter' && dropRate > 0.5 && stepData.rejection_samples) {
            artifacts.store_rejection_samples = true;
            artifacts.data.rejection_samples = {
                step_id: step.step_id,
                rejection_samples: stepData.rejection_samples
            };
        }

        // Store full snapshot if anomaly detected and conditions met
        if (anomalyResult.has_anomaly && this._shouldTriggerFullSnapshot(step, anomalyResult)) {
            artifacts.store_full_snapshot = true;
            artifacts.data.full_snapshot = {
                step_id: step.step_id,
                full_data: stepData.full_data || stepData,
                known_failure_pattern_matched: stepData.known_failure_pattern_matched
            };
        }

        return artifacts;
    }

    /**
     * Check if full snapshot should be triggered
     * @param {Object} step - Step record
     * @param {Object} anomalyResult - Anomaly result
     * @returns {boolean}
     */
    _shouldTriggerFullSnapshot(step, anomalyResult) {
        const dropRate = step.input_count > 0 ? 1.0 - (step.output_count / step.input_count) : 0;
        const dropRateThreshold = parseFloat(process.env.DROP_RATE_THRESHOLD || '0.95');
        const confidenceThreshold = parseFloat(process.env.SIMILARITY_THRESHOLD || '0.55');

        return (
            dropRate > dropRateThreshold ||
            (step.confidence_score && step.confidence_score < confidenceThreshold) ||
            anomalyResult.severity === 'critical'
        );
    }

    /**
     * Validate step data has required fields
     * @param {Object} stepData - Step data
     */
    _validateStepData(stepData) {
        if (!stepData.step_name) throw new Error('step_name is required');
        if (!stepData.step_type) throw new Error('step_type is required');

        const validTypes = ['categorization', 'recall', 'filter', 'rank', 'select'];
        if (!validTypes.includes(stepData.step_type)) {
            throw new Error(`Invalid step_type: ${stepData.step_type}. Must be one of: ${validTypes.join(', ')}`);
        }
    }

    /**
     * Buffer a write operation
     * @param {string} type - Write type ('run' or 'step')
     * @param {Object} data - Data to write
     */
    _bufferWrite(type, data) {
        if (this.circuitBreakerOpen) {
            console.warn('X-Ray SDK: Circuit breaker open, dropping write');
            return;
        }

        this.buffer.push({ type, data, timestamp: Date.now() });

        // Flush if buffer is full
        if (this.buffer.length >= this.bufferSize) {
            this._flush();
        }
    }

    /**
     * Flush buffered writes to API
     */
    async _flush() {
        if (this.buffer.length === 0) return;

        const batch = this.buffer.splice(0, this.buffer.length);

        try {
            await this._sendBatch(batch);
            this.failureCount = 0;
            this.circuitBreakerOpen = false;
        } catch (error) {
            console.error('X-Ray SDK: Flush failed:', error);
            this.failureCount++;

            // Open circuit breaker after 3 consecutive failures
            if (this.failureCount >= 3) {
                this.circuitBreakerOpen = true;
                console.error('X-Ray SDK: Circuit breaker opened - dropping all writes');
                setTimeout(() => {
                    this.circuitBreakerOpen = false;
                    this.failureCount = 0;
                    console.log('X-Ray SDK: Circuit breaker reset');
                }, 60000); // Reset after 1 minute
            }
        }
    }

    /**
     * Send batch to API
     * @param {Array} batch - Batch of writes
     */
    async _sendBatch(batch) {
        for (const item of batch) {
            if (item.type === 'run') {
                await this._sendToAPI('/runs', item.data);
            } else if (item.type === 'step') {
                await this._sendToAPI(`/runs/${item.data.step.run_id}/steps`, item.data);
            }
        }
    }

    /**
     * Send data to API with retries
     * @param {string} endpoint - API endpoint
     * @param {Object} data - Data to send
     */
    async _sendToAPI(endpoint, data) {
        let lastError;

        for (let attempt = 0; attempt < this.maxRetries; attempt++) {
            try {
                const response = await fetch(`${this.apiUrl}${endpoint}`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(data),
                    timeout: 5000
                });

                if (!response.ok) {
                    throw new Error(`API error: ${response.status}`);
                }

                return await response.json();
            } catch (error) {
                lastError = error;
                if (attempt < this.maxRetries - 1) {
                    await this._sleep(Math.pow(2, attempt) * 1000); // Exponential backoff
                }
            }
        }

        throw lastError;
    }

    /**
     * Start auto-flush timer
     */
    _startAutoFlush() {
        this.flushTimer = setInterval(() => {
            this._flush();
        }, this.flushInterval);
    }

    /**
     * Stop auto-flush and flush remaining buffer
     */
    async close() {
        if (this.flushTimer) {
            clearInterval(this.flushTimer);
        }
        await this._flush();
    }

    /**
     * Sleep utility
     * @param {number} ms - Milliseconds to sleep
     */
    _sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }
}

module.exports = XRayClient;
