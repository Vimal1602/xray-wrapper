const db = require('../database/db');

/**
 * Rule Generator
 * Generates rules from failure patterns
 * Three types: prompt guards, retrieval biases, deterministic overrides
 */
class RuleGenerator {
    constructor() {
        this.promotionThreshold = parseInt(process.env.RULE_PROMOTION_THRESHOLD || '10');
    }

    /**
     * Generate prompt guard from failure pattern
     * Soft constraint injected into LLM prompt
     * @param {Object} pattern - Failure pattern
     * @returns {Object} Prompt guard rule
     */
    generatePromptGuard(pattern) {
        const signalSignature = pattern.signal_signature;

        let constraint = '';

        if (pattern.failure_type === 'misclassification') {
            // Extract misclassification details
            constraint = this._generateMisclassificationGuard(signalSignature);
        } else if (pattern.failure_type === 'semantic_drift') {
            constraint = this._generateSemanticDriftGuard(signalSignature);
        }

        return {
            rule_type: 'prompt_guard',
            rule_name: `guard_${pattern.failure_type}_${pattern.step_type}`,
            rule_config: {
                step_type: pattern.step_type,
                constraint,
                pattern_id: pattern.id,
                confidence: pattern.confidence
            }
        };
    }

    /**
     * Generate retrieval bias from failure pattern
     * Boost/demote categories in vector search
     * @param {Object} pattern - Failure pattern
     * @returns {Object} Retrieval bias rule
     */
    generateRetrievalBias(pattern) {
        const signalSignature = pattern.signal_signature;

        let biases = {};

        if (pattern.failure_type === 'upstream_failure') {
            // Boost correct categories, demote problematic ones
            biases = this._generateUpstreamFailureBias(signalSignature);
        } else if (pattern.failure_type === 'misclassification') {
            biases = this._generateMisclassificationBias(signalSignature);
        }

        return {
            rule_type: 'retrieval_bias',
            rule_name: `bias_${pattern.failure_type}_${pattern.step_type}`,
            rule_config: {
                step_type: pattern.step_type,
                biases,
                pattern_id: pattern.id,
                confidence: pattern.confidence
            }
        };
    }

    /**
     * Generate deterministic override from failure pattern
     * Hard rule that bypasses LLM
     * @param {Object} pattern - Failure pattern
     * @returns {Object} Deterministic override rule
     */
    generateDeterministicOverride(pattern) {
        const signalSignature = pattern.signal_signature;

        // Only promote to deterministic override if very high confidence
        if (pattern.confidence < 0.9) {
            return null;
        }

        let override = {};

        if (pattern.failure_type === 'misclassification') {
            override = this._generateMisclassificationOverride(signalSignature);
        }

        return {
            rule_type: 'deterministic_override',
            rule_name: `override_${pattern.failure_type}_${pattern.step_type}`,
            rule_config: {
                step_type: pattern.step_type,
                override,
                pattern_id: pattern.id,
                confidence: pattern.confidence
            }
        };
    }

    /**
     * Auto-promote high-confidence patterns to rules
     * @returns {Array} Created rules
     */
    async autoPromotePatterns() {
        // Get patterns ready for promotion
        const patternsResult = await db.query(`
      SELECT * FROM failure_patterns
      WHERE frequency >= $1
      AND promoted_to_rule = FALSE
      ORDER BY frequency DESC, confidence DESC
    `, [this.promotionThreshold]);

        const patterns = patternsResult.rows;
        const createdRules = [];

        for (const pattern of patterns) {
            try {
                // Generate appropriate rule type based on confidence
                let rule;

                if (pattern.confidence >= 0.9) {
                    // Very high confidence -> deterministic override
                    rule = this.generateDeterministicOverride(pattern);
                } else if (pattern.confidence >= 0.6) {
                    // Medium confidence -> retrieval bias
                    rule = this.generateRetrievalBias(pattern);
                } else {
                    // Lower confidence -> prompt guard
                    rule = this.generatePromptGuard(pattern);
                }

                if (!rule) continue;

                // Create rule in database
                const createdRule = await db.insertOne('rule_overrides', {
                    rule_type: rule.rule_type,
                    rule_name: rule.rule_name,
                    rule_config: JSON.stringify(rule.rule_config),
                    source_pattern_id: pattern.id,
                    created_by: 'auto_promotion',
                    enabled: true,
                    version: 1
                });

                // Mark pattern as promoted
                await db.query(`
          UPDATE failure_patterns
          SET promoted_to_rule = TRUE
          WHERE id = $1
        `, [pattern.id]);

                console.log(`Auto-promoted pattern ${pattern.id} to ${rule.rule_type}: ${rule.rule_name}`);
                createdRules.push(createdRule);
            } catch (error) {
                console.error(`Error promoting pattern ${pattern.id}:`, error);
            }
        }

        return createdRules;
    }

    /**
     * Generate misclassification guard
     * @param {Object} signature - Signal signature
     * @returns {string} Constraint text
     */
    _generateMisclassificationGuard(signature) {
        // This would be more sophisticated in production
        return `Ensure output category is semantically consistent with input. Avoid misclassification.`;
    }

    /**
     * Generate semantic drift guard
     * @param {Object} signature - Signal signature
     * @returns {string} Constraint text
     */
    _generateSemanticDriftGuard(signature) {
        return `Maintain semantic similarity between input and output. Similarity should be above ${signature.semantic_similarity || 0.55}.`;
    }

    /**
     * Generate upstream failure bias
     * @param {Object} signature - Signal signature
     * @returns {Object} Biases
     */
    _generateUpstreamFailureBias(signature) {
        const dominantReason = signature.dominant_reason;

        return {
            boost: [],
            demote: dominantReason ? [dominantReason] : [],
            boost_factor: 1.5,
            demote_factor: 0.5
        };
    }

    /**
     * Generate misclassification bias
     * @param {Object} signature - Signal signature
     * @returns {Object} Biases
     */
    _generateMisclassificationBias(signature) {
        return {
            boost: [],
            demote: [],
            boost_factor: 1.3,
            demote_factor: 0.7
        };
    }

    /**
     * Generate misclassification override
     * @param {Object} signature - Signal signature
     * @returns {Object} Override config
     */
    _generateMisclassificationOverride(signature) {
        return {
            condition: 'llm_isolated',
            action: 'use_rule_output',
            description: 'Use rule-based output when LLM is isolated from rule and ML consensus'
        };
    }
}

module.exports = RuleGenerator;
