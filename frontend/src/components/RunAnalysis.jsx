import React from 'react';

/**
 * Run Analysis Component
 * Displays detailed breakdown of LLM vs ML vs Rule outputs with root cause analysis
 */
function RunAnalysis({ steps }) {
    if (!steps || steps.length === 0) {
        return null;
    }

    // Helper to extract disagreement signal data
    const getDisagreementData = (step) => {
        const signals = step.signals || [];
        const disagreementSignal = signals.find(s => s.signal_type === 'disagreement');
        return disagreementSignal?.signal_data || null;
    };

    // Helper to extract rejection data
    const getRejectionData = (step) => {
        const signals = step.signals || [];
        const rejectionSignal = signals.find(s => s.signal_type === 'rejection');
        return rejectionSignal?.signal_data || null;
    };

    // Helper to get similarity score
    const getSimilarityScore = (step) => {
        const signals = step.signals || [];
        const similaritySignal = signals.find(s => s.signal_type === 'similarity');
        const score = similaritySignal?.semantic_similarity;
        return score !== null && score !== undefined ? parseFloat(score) : null;
    };

    // Check if step has disagreement
    const hasDisagreement = (step) => {
        const signals = step.signals || [];
        return signals.some(s => s.signal_type === 'disagreement' && s.anomaly_detected);
    };

    // Determine root cause
    const analyzeRootCause = () => {
        const categorizationStep = steps.find(s => s.step_type === 'categorization');
        const filterStep = steps.find(s => s.step_type === 'filter');
        const rankStep = steps.find(s => s.step_type === 'rank');

        if (categorizationStep && hasDisagreement(categorizationStep) && filterStep && filterStep.drop_rate > 0.9) {
            return {
                type: 'category_drift',
                step: 'categorization',
                description: 'LLM hallucinated category → wrong candidates retrieved → massive filtering',
                severity: 'critical'
            };
        }

        if (filterStep && filterStep.drop_rate > 0.95) {
            return {
                type: 'upstream_failure',
                step: 'categorization or recall',
                description: 'Massive candidate elimination suggests incorrect upstream categorization',
                severity: 'high'
            };
        }

        if (rankStep && rankStep.confidence_score && parseFloat(rankStep.confidence_score) < 0.5) {
            return {
                type: 'poor_ranking',
                step: 'ranking',
                description: 'Low ranking confidence, but candidates were valid',
                severity: 'medium'
            };
        }

        return null;
    };

    const rootCause = analyzeRootCause();

    return (
        <div className="card" style={{ marginTop: '24px' }}>
            <div className="card-header">
                <h2 className="card-title">🔬 X-Ray Analysis</h2>
                <p style={{ color: '#64748b', fontSize: '14px', marginTop: '4px' }}>
                    Step-by-step breakdown of decision pipeline
                </p>
            </div>

            <div style={{ padding: '24px' }}>
                {steps.map((step, index) => {
                    const disagreementData = getDisagreementData(step);
                    const rejectionData = getRejectionData(step);
                    const similarityScore = getSimilarityScore(step);
                    const hasAnomalies = (step.signals || []).some(s => s.anomaly_detected);

                    return (
                        <div
                            key={step.id}
                            style={{
                                marginBottom: index < steps.length - 1 ? '24px' : '0',
                                padding: '24px',
                                background: hasAnomalies
                                    ? 'rgba(254, 226, 226, 0.7)'
                                    : 'rgba(255, 255, 255, 0.6)',
                                backdropFilter: 'blur(20px)',
                                WebkitBackdropFilter: 'blur(20px)',
                                border: `2px solid ${hasAnomalies ? 'rgba(220, 38, 38, 0.4)' : 'rgba(226, 232, 240, 0.6)'}`,
                                borderRadius: '16px',
                                boxxxxx: hasAnomalies
                                    ? '0 8px 32px rgba(220, 38, 38, 0.15)'
                                    : '0 4px 20px rgba(15, 23, 42, 0.08)'
                            }}
                        >
                            {/* Step Header */}
                            <div style={{ marginBottom: '16px' }}>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '8px' }}>
                                    <h3 style={{ fontSize: '18px', fontWeight: '700', margin: 0, color: '#0f172a' }}>
                                        {step.step_name}
                                    </h3>
                                    <span className="badge badge-info">
                                        {step.step_type}
                                    </span>
                                    {hasAnomalies && (
                                        <span className="badge badge-error">
                                            ⚠️ Anomaly Detected
                                        </span>
                                    )}
                                </div>
                                <div style={{ fontSize: '14px', color: '#64748b' }}>
                                    {step.input_count.toLocaleString()} inputs → {step.output_count.toLocaleString()} outputs
                                    {step.drop_rate > 0 && (
                                        <span style={{
                                            marginLeft: '12px',
                                            color: step.drop_rate > 0.9 ? '#dc2626' : '#f59e0b',
                                            fontWeight: '700'
                                        }}>
                                            ({(step.drop_rate * 100).toFixed(1)}% dropped)
                                        </span>
                                    )}
                                </div>
                            </div>

                            {/* Disagreement Analysis (for categorization steps) */}
                            {disagreementData && (
                                <div style={{ marginBottom: '16px' }}>
                                    <div style={{
                                        display: 'grid',
                                        gridTemplateColumns: '1fr 1fr 1fr',
                                        gap: '12px'
                                    }}>
                                        {/* LLM Output */}
                                        <div style={{
                                            padding: '18px',
                                            background: disagreementData.llm_isolated
                                                ? 'rgba(254, 226, 226, 0.8)'
                                                : 'rgba(255, 255, 255, 0.7)',
                                            backdropFilter: 'blur(16px)',
                                            WebkitBackdropFilter: 'blur(16px)',
                                            borderRadius: '12px',
                                            border: disagreementData.llm_isolated
                                                ? '2px solid rgba(220, 38, 38, 0.5)'
                                                : '2px solid rgba(226, 232, 240, 0.6)',
                                            boxxxxx: disagreementData.llm_isolated
                                                ? '0 4px 16px rgba(220, 38, 38, 0.2)'
                                                : '0 2px 12px rgba(15, 23, 42, 0.06)'
                                        }}>
                                            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '8px', fontWeight: '600' }}>
                                                LLM Output
                                            </div>
                                            <div style={{
                                                fontSize: '16px',
                                                fontWeight: '700',
                                                color: disagreementData.llm_isolated ? '#991b1b' : '#0f172a'
                                            }}>
                                                "{disagreementData.llm_output}"
                                            </div>
                                            {similarityScore !== null && (
                                                <div style={{
                                                    fontSize: '12px',
                                                    marginTop: '8px',
                                                    color: similarityScore < 0.55 ? '#dc2626' : '#64748b',
                                                    fontWeight: '600'
                                                }}>
                                                    Similarity: {similarityScore.toFixed(2)}
                                                </div>
                                            )}
                                            {disagreementData.llm_isolated && (
                                                <div style={{
                                                    fontSize: '11px',
                                                    marginTop: '10px',
                                                    color: '#991b1b',
                                                    fontWeight: '700',
                                                    background: 'rgba(254, 242, 242, 0.9)',
                                                    backdropFilter: 'blur(8px)',
                                                    padding: '6px 12px',
                                                    borderRadius: '8px',
                                                    border: '1px solid rgba(220, 38, 38, 0.3)',
                                                    boxxxxx: '0 2px 8px rgba(153, 27, 27, 0.15)'
                                                }}>
                                                    ⚠️ ISOLATED (likely hallucination)
                                                </div>
                                            )}
                                        </div>

                                        {/* ML Output */}
                                        <div style={{
                                            padding: '18px',
                                            background: 'rgba(255, 255, 255, 0.7)',
                                            backdropFilter: 'blur(16px)',
                                            WebkitBackdropFilter: 'blur(16px)',
                                            borderRadius: '12px',
                                            border: '2px solid rgba(226, 232, 240, 0.6)',
                                            boxxxxx: '0 2px 12px rgba(15, 23, 42, 0.06)'
                                        }}>
                                            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '8px', fontWeight: '600' }}>
                                                ML Output
                                            </div>
                                            <div style={{ fontSize: '16px', fontWeight: ' 700', color: '#0f172a' }}>
                                                "{disagreementData.ml_output}"
                                            </div>
                                            {step.confidence_score !== null && step.confidence_score !== undefined && (
                                                <div style={{ fontSize: '12px', marginTop: '8px', color: '#64748b', fontWeight: '600' }}>
                                                    Confidence: {parseFloat(step.confidence_score).toFixed(2)}
                                                </div>
                                            )}
                                        </div>

                                        {/* Rule Output */}
                                        <div style={{
                                            padding: '18px',
                                            background: 'rgba(255, 255, 255, 0.7)',
                                            backdropFilter: 'blur(16px)',
                                            WebkitBackdropFilter: 'blur(16px)',
                                            borderRadius: '12px',
                                            border: '2px solid rgba(226, 232, 240, 0.6)',
                                            boxxxxx: '0 2px 12px rgba(15, 23, 42, 0.06)'
                                        }}>
                                            <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '8px', fontWeight: '600' }}>
                                                Rule Output
                                            </div>
                                            <div style={{ fontSize: '16px', fontWeight: '700', color: '#0f172a' }}>
                                                "{disagreementData.rule_output}"
                                            </div>
                                            <div style={{ fontSize: '12px', marginTop: '10px', color: '#059669', fontWeight: '700', background: 'rgba(209, 250, 229, 0.8)', backdropFilter: 'blur(8px)', padding: '6px 12px', borderRadius: '8px', display: 'inline-block', border: '1px solid rgba(5, 150, 105, 0.3)', boxxxxx: '0 2px 8px rgba(5, 150, 105, 0.15)' }}>
                                                ✓ Deterministic
                                            </div>
                                        </div>
                                    </div>

                                    {/* Agreement Score */}
                                    {disagreementData.agreements !== undefined && (
                                        <div style={{
                                            marginTop: '16px',
                                            padding: '16px',
                                            background: 'rgba(248, 250, 252, 0.8)',
                                            backdropFilter: 'blur(12px)',
                                            WebkitBackdropFilter: 'blur(12px)',
                                            borderRadius: '12px',
                                            fontSize: '14px',
                                            border: '1px solid rgba(226, 232, 240, 0.6)',
                                            boxxxxx: '0 2px 12px rgba(15, 23, 42, 0.05)'
                                        }}>
                                            <strong>Agreement:</strong> {disagreementData.agreements}/{disagreementData.comparisons} comparisons
                                            {disagreementData.llm_isolated && (
                                                <span style={{ color: '#dc2626', marginLeft: '12px', fontWeight: '700' }}>
                                                    → Rule and ML agree, LLM disagrees
                                                </span>
                                            )}
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Rejection Analysis (for filter steps) */}
                            {rejectionData && rejectionData.rejection_breakdown && (
                                <div style={{ marginBottom: '16px' }}>
                                    <div style={{ fontSize: '14px', fontWeight: '600', marginBottom: '12px' }}>
                                        Rejection Breakdown:
                                    </div>
                                    <div style={{
                                        display: 'grid',
                                        gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                                        gap: '12px'
                                    }}>
                                        {Object.entries(rejectionData.rejection_breakdown).map(([reason, count]) => {
                                            const percentage = rejectionData.total_rejected > 0
                                                ? (count / rejectionData.total_rejected * 100).toFixed(1)
                                                : 0;
                                            const isDominant = reason === rejectionData.dominant_reason;

                                            return (
                                                <div
                                                    key={reason}
                                                    style={{
                                                        padding: '16px',
                                                        background: isDominant
                                                            ? 'rgba(254, 226, 226, 0.8)'
                                                            : 'rgba(255, 255, 255, 0.7)',
                                                        backdropFilter: 'blur(16px)',
                                                        WebkitBackdropFilter: 'blur(16px)',
                                                        border: isDominant
                                                            ? '2px solid rgba(220, 38, 38, 0.5)'
                                                            : '1px solid rgba(226, 232, 240, 0.6)',
                                                        borderRadius: '12px',
                                                        boxxxxx: isDominant
                                                            ? '0 4px 16px rgba(220, 38, 38, 0.2)'
                                                            : '0 2px 12px rgba(15, 23, 42, 0.05)'
                                                    }}
                                                >
                                                    <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '4px', fontWeight: '600', textTransform: 'capitalize' }}>
                                                        {reason.replace(/_/g, ' ')}
                                                    </div>
                                                    <div style={{ fontSize: '20px', fontWeight: '800', color: '#0f172a' }}>
                                                        {count.toLocaleString()}
                                                    </div>
                                                    <div style={{
                                                        fontSize: '12px',
                                                        color: isDominant ? '#dc2626' : '#64748b',
                                                        marginTop: '4px',
                                                        fontWeight: '700'
                                                    }}>
                                                        {percentage}%
                                                        {isDominant && ' (dominant)'}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>

                                    {step.drop_rate > 0.95 && (
                                        <div style={{
                                            marginTop: '16px',
                                            padding: '16px',
                                            background: 'rgba(254, 226, 226, 0.8)',
                                            backdropFilter: 'blur(16px)',
                                            WebkitBackdropFilter: 'blur(16px)',
                                            border: '2px solid rgba(220, 38, 38, 0.5)',
                                            borderRadius: '14px',
                                            fontSize: '14px',
                                            color: '#991b1b',
                                            fontWeight: '600',
                                            boxxxxx: '0 6px 24px rgba(220, 38, 38, 0.2)'
                                        }}>
                                            ⚠️ <strong>Massive Drop:</strong> {(step.drop_rate * 100).toFixed(1)}% of candidates eliminated
                                            → Suggests upstream categorization error
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* Ranking Context */}
                            {step.step_type === 'rank' && step.input_count < 100 && (
                                <div style={{
                                    padding: '14px',
                                    background: 'rgba(254, 243, 199, 0.8)',
                                    backdropFilter: 'blur(16px)',
                                    WebkitBackdropFilter: 'blur(16px)',
                                    borderRadius: '12px',
                                    fontSize: '14px',
                                    color: '#92400e',
                                    border: '2px solid rgba(251, 191, 36, 0.5)',
                                    fontWeight: '600',
                                    boxxxxx: '0 4px 16px rgba(245, 158, 11, 0.2)'
                                }}>
                                    ⚠️ <strong>Limited Candidates:</strong> Only {step.input_count} candidates available for ranking
                                    {step.input_count < 10 && ' → Forced choice scenario'}
                                </div>
                            )}
                        </div>
                    );
                })}

                {/* Root Cause Analysis */}
                {rootCause && (
                    <div style={{
                        marginTop: '32px',
                        padding: '28px',
                        background: rootCause.severity === 'critical'
                            ? 'rgba(254, 226, 226, 0.8)'
                            : 'rgba(254, 243, 199, 0.8)',
                        backdropFilter: 'blur(24px)',
                        WebkitBackdropFilter: 'blur(24px)',
                        border: `2px solid ${rootCause.severity === 'critical' ? 'rgba(220, 38, 38, 0.5)' : 'rgba(245, 158, 11, 0.5)'}`,
                        borderRadius: '20px',
                        boxxxxx: rootCause.severity === 'critical'
                            ? '0 12px 40px rgba(220, 38, 38, 0.2)'
                            : '0 12px 40px rgba(245, 158, 11, 0.2)'
                    }}>
                        <h3 style={{ fontSize: '20px', fontWeight: '800', marginBottom: '16px', color: '#0f172a' }}>
                            🎯 Root Cause Analysis
                        </h3>
                        <div style={{ fontSize: '15px', marginBottom: '10px', color: '#334155' }}>
                            <strong>Problem Type:</strong> {rootCause.type.replace(/_/g, ' ')}
                        </div>
                        <div style={{ fontSize: '15px', marginBottom: '10px', color: '#334155' }}>
                            <strong>Failed Step:</strong> {rootCause.step}
                        </div>
                        <div style={{ fontSize: '15px', marginBottom: '16px', color: '#334155' }}>
                            <strong>Chain of Failure:</strong> {rootCause.description}
                        </div>
                        <div style={{
                            display: 'inline-block',
                            padding: '8px 16px',
                            background: rootCause.severity === 'critical'
                                ? 'linear-gradient(135deg, #dc2626, #991b1b)'
                                : 'linear-gradient(135deg, #f59e0b, #d97706)',
                            color: 'white',
                            borderRadius: '8px',
                            fontSize: '13px',
                            fontWeight: '800',
                            textTransform: 'uppercase',
                            letterSpacing: '0.5px',
                            boxxxxx: '0 2px 8px rgba(0, 0, 0, 0.15)'
                        }}>
                            Severity: {rootCause.severity}
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
}

export default RunAnalysis;
