/**
 * Signal Detector
 * Detects anomalies and computes signals without trusting LLM outputs
 * Philosophy: LLM reasoning is hypothesis, not truth
 */
class SignalDetector {
    constructor() {
        this.disagreementThreshold = parseFloat(process.env.DISAGREEMENT_THRESHOLD || '0.7');
        this.similarityThreshold = parseFloat(process.env.SIMILARITY_THRESHOLD || '0.55');
        this.dropRateThreshold = parseFloat(process.env.DROP_RATE_THRESHOLD || '0.95');
    }

    /**
     * Compute disagreement signal
     * Compares outputs from independent systems (LLM vs rules vs ML)
     * @param {Object} outputs - Outputs from different systems
     * @returns {Object} Disagreement signal
     */
    computeDisagreementSignal(outputs) {
        const { llm_output, rule_output, ml_output } = outputs;

        // Count agreements
        const systems = [llm_output, rule_output, ml_output].filter(Boolean);
        if (systems.length < 2) {
            return {
                signal_type: 'disagreement',
                agreement_score: null,
                status: 'INSUFFICIENT_DATA',
                signal_data: outputs
            };
        }

        // Calculate agreement score
        let agreements = 0;
        let comparisons = 0;

        if (llm_output && rule_output) {
            comparisons++;
            if (this._outputsMatch(llm_output, rule_output)) agreements++;
        }
        if (llm_output && ml_output) {
            comparisons++;
            if (this._outputsMatch(llm_output, ml_output)) agreements++;
        }
        if (rule_output && ml_output) {
            comparisons++;
            if (this._outputsMatch(rule_output, ml_output)) agreements++;
        }

        const agreementScore = comparisons > 0 ? agreements / comparisons : 0;

        // Determine status
        let status = 'AGREEMENT';
        let anomalyDetected = false;

        if (agreementScore < this.disagreementThreshold) {
            status = 'DISAGREEMENT';
            anomalyDetected = true;
        }

        // If LLM disagrees with both rule and ML, it's likely hallucinating
        const llmIsolated = llm_output && rule_output && ml_output &&
            !this._outputsMatch(llm_output, rule_output) &&
            !this._outputsMatch(llm_output, ml_output) &&
            this._outputsMatch(rule_output, ml_output);

        return {
            signal_type: 'disagreement',
            agreement_score: agreementScore,
            status,
            anomaly_detected: anomalyDetected,
            llm_isolated: llmIsolated,
            signal_data: {
                llm_output,
                rule_output,
                ml_output,
                agreements,
                comparisons
            }
        };
    }

    /**
     * Compute semantic similarity signal
     * Measures embedding similarity between input and output
     * @param {Object} data - Input and output data
     * @returns {Object} Similarity signal
     */
    computeSimilaritySignal(data) {
        const { input_embedding, output_embedding, input_text, output_text } = data;

        let semanticSimilarity = null;

        // If embeddings provided, compute cosine similarity
        if (input_embedding && output_embedding) {
            semanticSimilarity = this._cosineSimilarity(input_embedding, output_embedding);
        } else if (input_text && output_text) {
            // Fallback to simple text similarity (Jaccard)
            semanticSimilarity = this._jaccardSimilarity(input_text, output_text);
        }

        if (semanticSimilarity === null) {
            return {
                signal_type: 'similarity',
                semantic_similarity: null,
                status: 'NO_EMBEDDINGS',
                signal_data: { input_text, output_text }
            };
        }

        // Determine status
        let status = 'NORMAL';
        let anomalyDetected = false;

        if (semanticSimilarity < this.similarityThreshold) {
            status = 'LOW_SIMILARITY';
            anomalyDetected = true;
        }

        return {
            signal_type: 'similarity',
            semantic_similarity: semanticSimilarity,
            threshold: this.similarityThreshold,
            status,
            anomaly_detected: anomalyDetected,
            signal_data: {
                input_text: input_text?.substring(0, 200),
                output_text: output_text?.substring(0, 200),
                similarity_score: semanticSimilarity
            }
        };
    }

    /**
     * Compute downstream rejection signal
     * Analyzes rejection patterns from filtering steps
     * @param {Object} data - Rejection data
     * @returns {Object} Rejection signal
     */
    computeRejectionSignal(data) {
        const { input_count, output_count, rejection_breakdown } = data;

        if (!input_count || input_count === 0) {
            return {
                signal_type: 'rejection',
                status: 'NO_INPUT',
                signal_data: data
            };
        }

        const dropRate = 1.0 - (output_count / input_count);

        // Analyze rejection breakdown
        const rejectionReasons = rejection_breakdown || {};
        const totalRejected = input_count - output_count;

        // Find dominant rejection reason
        let dominantReason = null;
        let dominantCount = 0;

        for (const [reason, count] of Object.entries(rejectionReasons)) {
            if (count > dominantCount) {
                dominantReason = reason;
                dominantCount = count;
            }
        }

        // Determine status
        let status = 'NORMAL';
        let anomalyDetected = false;

        if (dropRate > this.dropRateThreshold) {
            status = 'MASSIVE_DROP';
            anomalyDetected = true;
        } else if (dropRate > 0.8) {
            status = 'HIGH_DROP';
        }

        // Massive drop suggests upstream semantic failure
        const upstreamFailureSuspected = dropRate > this.dropRateThreshold;

        return {
            signal_type: 'rejection',
            drop_rate: dropRate,
            status,
            anomaly_detected: anomalyDetected,
            upstream_failure_suspected: upstreamFailureSuspected,
            signal_data: {
                input_count,
                output_count,
                total_rejected: totalRejected,
                drop_rate: dropRate,
                rejection_breakdown: rejectionReasons,
                dominant_reason: dominantReason,
                dominant_count: dominantCount,
                dominant_percentage: totalRejected > 0 ? (dominantCount / totalRejected) : 0
            }
        };
    }

    /**
     * Detect anomalies across all signals
     * @param {Array} signals - Array of signal objects
     * @returns {Object} Anomaly summary
     */
    detectAnomalies(signals) {
        const anomalies = signals.filter(s => s.anomaly_detected);
        const hasAnomaly = anomalies.length > 0;

        // Calculate anomaly score (0-1)
        let anomalyScore = 0;

        for (const signal of signals) {
            if (signal.signal_type === 'disagreement' && signal.anomaly_detected) {
                anomalyScore += 0.4;
            }
            if (signal.signal_type === 'similarity' && signal.anomaly_detected) {
                anomalyScore += 0.3;
            }
            if (signal.signal_type === 'rejection' && signal.anomaly_detected) {
                anomalyScore += 0.3;
            }
        }

        anomalyScore = Math.min(anomalyScore, 1.0);

        return {
            has_anomaly: hasAnomaly,
            anomaly_score: anomalyScore,
            anomaly_count: anomalies.length,
            anomaly_types: anomalies.map(a => a.signal_type),
            severity: this._calculateSeverity(anomalyScore)
        };
    }

    /**
     * Check if two outputs match (case-insensitive, trimmed)
     * @param {string} output1 - First output
     * @param {string} output2 - Second output
     * @returns {boolean} Outputs match
     */
    _outputsMatch(output1, output2) {
        if (!output1 || !output2) return false;
        return output1.toString().trim().toLowerCase() ===
            output2.toString().trim().toLowerCase();
    }

    /**
     * Calculate cosine similarity between two vectors
     * @param {Array} vec1 - First vector
     * @param {Array} vec2 - Second vector
     * @returns {number} Cosine similarity (0-1)
     */
    _cosineSimilarity(vec1, vec2) {
        if (!vec1 || !vec2 || vec1.length !== vec2.length) return 0;

        let dotProduct = 0;
        let norm1 = 0;
        let norm2 = 0;

        for (let i = 0; i < vec1.length; i++) {
            dotProduct += vec1[i] * vec2[i];
            norm1 += vec1[i] * vec1[i];
            norm2 += vec2[i] * vec2[i];
        }

        norm1 = Math.sqrt(norm1);
        norm2 = Math.sqrt(norm2);

        if (norm1 === 0 || norm2 === 0) return 0;

        return dotProduct / (norm1 * norm2);
    }

    /**
     * Calculate Jaccard similarity between two texts
     * @param {string} text1 - First text
     * @param {string} text2 - Second text
     * @returns {number} Jaccard similarity (0-1)
     */
    _jaccardSimilarity(text1, text2) {
        if (!text1 || !text2) return 0;

        const words1 = new Set(text1.toLowerCase().split(/\s+/));
        const words2 = new Set(text2.toLowerCase().split(/\s+/));

        const intersection = new Set([...words1].filter(x => words2.has(x)));
        const union = new Set([...words1, ...words2]);

        return intersection.size / union.size;
    }

    /**
     * Calculate severity level from anomaly score
     * @param {number} score - Anomaly score (0-1)
     * @returns {string} Severity level
     */
    _calculateSeverity(score) {
        if (score >= 0.8) return 'critical';
        if (score >= 0.6) return 'high';
        if (score >= 0.3) return 'medium';
        return 'low';
    }
}

module.exports = SignalDetector;
