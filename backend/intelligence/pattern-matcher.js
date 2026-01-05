const db = require('../database/db');

/**
 * Pattern Matcher
 * Matches current runs against known failure patterns
 * Triggers deeper capture for matching patterns
 */
class PatternMatcher {
    constructor() {
        this.similarityThreshold = 0.7; // Pattern similarity threshold
    }

    /**
     * Match a step against known failure patterns
     * @param {Object} step - Step with signals
     * @returns {Object} Match result
     */
    async matchStep(step) {
        // Get all known patterns for this step type
        const patternsResult = await db.query(`
      SELECT * FROM failure_patterns
      WHERE step_type = $1
      AND frequency >= 2
      ORDER BY frequency DESC
    `, [step.step_type]);

        const patterns = patternsResult.rows;

        if (patterns.length === 0) {
            return {
                matched: false,
                pattern: null,
                similarity: 0
            };
        }

        // Get step signals
        const signalsResult = await db.query(`
      SELECT * FROM step_signals
      WHERE step_id = $1
    `, [step.id]);

        const signals = signalsResult.rows;

        // Try to match against each pattern
        for (const pattern of patterns) {
            const similarity = this._computePatternSimilarity(signals, pattern);

            if (similarity >= this.similarityThreshold) {
                console.log(`Pattern match: ${pattern.failure_type} (similarity: ${similarity.toFixed(2)})`);

                return {
                    matched: true,
                    pattern,
                    similarity
                };
            }
        }

        return {
            matched: false,
            pattern: null,
            similarity: 0
        };
    }

    /**
     * Compute similarity between step signals and pattern signature
     * @param {Array} signals - Step signals
     * @param {Object} pattern - Failure pattern
     * @returns {number} Similarity score (0-1)
     */
    _computePatternSimilarity(signals, pattern) {
        const patternSignature = pattern.signal_signature;
        let matchScore = 0;
        let totalChecks = 0;

        // Check each signal characteristic
        for (const signal of signals) {
            if (signal.signal_type === 'disagreement' && patternSignature.low_agreement !== undefined) {
                totalChecks++;
                const hasLowAgreement = signal.agreement_score < 0.7;
                if (hasLowAgreement === patternSignature.low_agreement) {
                    matchScore++;
                }
            }

            if (signal.signal_type === 'similarity' && patternSignature.low_similarity !== undefined) {
                totalChecks++;
                const hasLowSimilarity = signal.semantic_similarity < 0.55;
                if (hasLowSimilarity === patternSignature.low_similarity) {
                    matchScore++;
                }
            }

            if (signal.signal_type === 'rejection' && patternSignature.massive_drop !== undefined) {
                totalChecks++;
                const signalData = signal.signal_data || {};
                const hasMassiveDrop = signalData.drop_rate > 0.95;
                if (hasMassiveDrop === patternSignature.massive_drop) {
                    matchScore++;
                }
            }
        }

        return totalChecks > 0 ? matchScore / totalChecks : 0;
    }

    /**
     * Update pattern frequency when matched
     * @param {string} patternId - Pattern ID
     */
    async updatePatternFrequency(patternId) {
        await db.query(`
      UPDATE failure_patterns
      SET frequency = frequency + 1,
          last_seen_at = NOW()
      WHERE id = $1
    `, [patternId]);
    }

    /**
     * Get active patterns for a pipeline
     * @param {string} pipelineName - Pipeline name
     * @returns {Array} Active patterns
     */
    async getActivePatternsForPipeline(pipelineName) {
        const result = await db.query(`
      SELECT DISTINCT fp.*
      FROM failure_patterns fp
      JOIN steps s ON fp.step_type = s.step_type
      JOIN runs r ON s.run_id = r.id
      WHERE r.pipeline_name = $1
      AND fp.last_seen_at > NOW() - INTERVAL '7 days'
      ORDER BY fp.frequency DESC
    `, [pipelineName]);

        return result.rows;
    }

    /**
     * Check if step should trigger full snapshot based on pattern matching
     * @param {Object} step - Step object
     * @returns {boolean} Should trigger full snapshot
     */
    async shouldTriggerFullSnapshot(step) {
        const matchResult = await this.matchStep(step);

        if (matchResult.matched && matchResult.pattern.frequency >= 5) {
            console.log(`Full snapshot triggered by pattern match: ${matchResult.pattern.failure_type}`);
            return true;
        }

        return false;
    }
}

module.exports = PatternMatcher;
