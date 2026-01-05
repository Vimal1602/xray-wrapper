const crypto = require('crypto');
const db = require('../database/db');

/**
 * Failure Analyzer
 * Detects runs with anomalies and identifies recurring failure signatures
 */
class FailureAnalyzer {
    constructor() {
        this.dropRateThreshold = parseFloat(process.env.DROP_RATE_THRESHOLD || '0.95');
        this.similarityThreshold = parseFloat(process.env.SIMILARITY_THRESHOLD || '0.55');
        this.disagreementThreshold = parseFloat(process.env.DISAGREEMENT_THRESHOLD || '0.7');
        this.minPatternFrequency = parseInt(process.env.FAILURE_PATTERN_MIN_FREQUENCY || '3');
    }

    /**
     * Analyze runs for anomalies and extract failure patterns
     * @param {number} batchSize - Number of runs to analyze
     * @returns {Object} Analysis results
     */
    async analyzeRuns(batchSize = 100) {
        console.log('Starting failure analysis...');

        // Get recent runs with anomalies that haven't been analyzed
        const runs = await this._getUnanalyzedAnomalousRuns(batchSize);

        if (runs.length === 0) {
            console.log('No unanalyzed anomalous runs found');
            return { analyzed: 0, patterns_detected: 0 };
        }

        console.log(`Analyzing ${runs.length} anomalous runs...`);

        let patternsDetected = 0;

        for (const run of runs) {
            try {
                const patterns = await this._analyzeRun(run);
                patternsDetected += patterns.length;

                // Mark run as analyzed
                await db.query(`
          UPDATE runs SET metadata = COALESCE(metadata, '{}'::jsonb) || '{"analyzed": true}'::jsonb
          WHERE id = $1
        `, [run.id]);
            } catch (error) {
                console.error(`Error analyzing run ${run.run_id}:`, error);
            }
        }

        console.log(`Analysis complete: ${runs.length} runs analyzed, ${patternsDetected} patterns detected`);

        return {
            analyzed: runs.length,
            patterns_detected: patternsDetected
        };
    }

    /**
     * Get unanalyzed anomalous runs
     * @param {number} limit - Maximum number of runs
     * @returns {Array} Runs to analyze
     */
    async _getUnanalyzedAnomalousRuns(limit) {
        const result = await db.query(`
      SELECT * FROM runs
      WHERE has_anomaly = TRUE
      AND (metadata->>'analyzed' IS NULL OR metadata->>'analyzed' = 'false')
      ORDER BY started_at DESC
      LIMIT $1
    `, [limit]);

        return result.rows;
    }

    /**
     * Analyze a single run and extract failure patterns
     * @param {Object} run - Run to analyze
     * @returns {Array} Detected patterns
     */
    async _analyzeRun(run) {
        const patterns = [];

        // Get all steps with signals for this run
        const stepsResult = await db.query(`
      SELECT s.*, 
             json_agg(ss.*) FILTER (WHERE ss.id IS NOT NULL) as signals
      FROM steps s
      LEFT JOIN step_signals ss ON s.id = ss.step_id
      WHERE s.run_id = $1
      GROUP BY s.id
      ORDER BY s.started_at
    `, [run.id]);

        const steps = stepsResult.rows;

        // Analyze each step for failure patterns
        for (const step of steps) {
            if (!step.signals || step.signals.length === 0) continue;

            // Extract failure signatures
            const signatures = this._extractFailureSignatures(step);

            for (const signature of signatures) {
                const pattern = await this._recordFailurePattern(signature);
                if (pattern) {
                    patterns.push(pattern);
                }
            }
        }

        return patterns;
    }

    /**
     * Extract failure signatures from a step
     * @param {Object} step - Step with signals
     * @returns {Array} Failure signatures
     */
    _extractFailureSignatures(step) {
        const signatures = [];

        for (const signal of step.signals) {
            if (!signal.anomaly_detected) continue;

            // Build signature based on signal type
            if (signal.signal_type === 'disagreement') {
                signatures.push({
                    failure_type: 'misclassification',
                    step_type: step.step_type,
                    signal_signature: {
                        low_agreement: signal.agreement_score < this.disagreementThreshold,
                        llm_isolated: signal.signal_data?.llm_isolated || false,
                        agreement_score: signal.agreement_score
                    }
                });
            }

            if (signal.signal_type === 'similarity') {
                signatures.push({
                    failure_type: 'semantic_drift',
                    step_type: step.step_type,
                    signal_signature: {
                        low_similarity: signal.semantic_similarity < this.similarityThreshold,
                        semantic_similarity: signal.semantic_similarity
                    }
                });
            }

            if (signal.signal_type === 'rejection') {
                const signalData = signal.signal_data || {};
                if (signalData.drop_rate > this.dropRateThreshold) {
                    signatures.push({
                        failure_type: 'upstream_failure',
                        step_type: step.step_type,
                        signal_signature: {
                            massive_drop: true,
                            drop_rate: signalData.drop_rate,
                            dominant_reason: signalData.dominant_reason,
                            upstream_failure_suspected: true
                        }
                    });
                }
            }
        }

        return signatures;
    }

    /**
     * Record or update a failure pattern
     * @param {Object} signature - Failure signature
     * @returns {Object} Failure pattern record
     */
    async _recordFailurePattern(signature) {
        // Generate hash for signature
        const hash = this._generateSignatureHash(signature);

        // Check if pattern already exists
        const existingResult = await db.query(
            'SELECT * FROM failure_patterns WHERE pattern_hash = $1',
            [hash]
        );

        if (existingResult.rows.length > 0) {
            // Update existing pattern
            const pattern = existingResult.rows[0];
            const newFrequency = pattern.frequency + 1;
            const newConfidence = Math.min(newFrequency / 100, 0.99); // Cap at 0.99

            const updated = await db.query(`
        UPDATE failure_patterns
        SET frequency = $1,
            confidence = $2,
            last_seen_at = NOW()
        WHERE id = $3
        RETURNING *
      `, [newFrequency, newConfidence, pattern.id]);

            console.log(`Updated pattern ${hash}: frequency=${newFrequency}, confidence=${newConfidence.toFixed(2)}`);

            return updated.rows[0];
        } else {
            // Create new pattern
            const pattern = await db.insertOne('failure_patterns', {
                pattern_hash: hash,
                failure_type: signature.failure_type,
                step_type: signature.step_type,
                signal_signature: JSON.stringify(signature.signal_signature),
                frequency: 1,
                confidence: 0.01
            });

            console.log(`New pattern detected: ${signature.failure_type} in ${signature.step_type}`);

            return pattern;
        }
    }

    /**
     * Generate hash for failure signature
     * @param {Object} signature - Failure signature
     * @returns {string} Hash
     */
    _generateSignatureHash(signature) {
        const normalized = {
            failure_type: signature.failure_type,
            step_type: signature.step_type,
            // Normalize signal signature to key characteristics only
            signal_keys: Object.keys(signature.signal_signature).sort()
        };

        const str = JSON.stringify(normalized);
        return crypto.createHash('sha256').update(str).digest('hex');
    }

    /**
     * Get high-confidence patterns ready for rule promotion
     * @param {number} threshold - Frequency threshold
     * @returns {Array} Patterns ready for promotion
     */
    async getPatternsForPromotion(threshold = null) {
        const promotionThreshold = threshold || parseInt(process.env.RULE_PROMOTION_THRESHOLD || '10');

        const result = await db.query(`
      SELECT * FROM failure_patterns
      WHERE frequency >= $1
      AND promoted_to_rule = FALSE
      ORDER BY frequency DESC, confidence DESC
    `, [promotionThreshold]);

        return result.rows;
    }

    /**
     * Calculate anomaly score for a run
     * @param {Object} run - Run object
     * @returns {number} Anomaly score (0-1)
     */
    async calculateAnomalyScore(run) {
        const stepsResult = await db.query(`
      SELECT s.*, ss.anomaly_detected, ss.signal_type
      FROM steps s
      LEFT JOIN step_signals ss ON s.id = ss.step_id
      WHERE s.run_id = $1
    `, [run.id]);

        const steps = stepsResult.rows;
        if (steps.length === 0) return 0;

        let anomalyScore = 0;
        const anomalySteps = steps.filter(s => s.anomaly_detected);

        // Base score from anomaly ratio
        anomalyScore += (anomalySteps.length / steps.length) * 0.5;

        // Boost for critical anomalies
        const criticalAnomalies = anomalySteps.filter(s =>
            s.signal_type === 'disagreement' || s.drop_rate > this.dropRateThreshold
        );
        anomalyScore += (criticalAnomalies.length / steps.length) * 0.5;

        return Math.min(anomalyScore, 1.0);
    }
}

module.exports = FailureAnalyzer;
