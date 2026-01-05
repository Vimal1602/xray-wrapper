import React, { useState, useEffect } from 'react';
import { failuresAPI, rulesAPI } from '../services/api';
import { format } from 'date-fns';

function FailureExplorer() {
    const [patterns, setPatterns] = useState([]);
    const [selectedPattern, setSelectedPattern] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState('all');
    const [showPromoteModal, setShowPromoteModal] = useState(false);

    useEffect(() => {
        loadPatterns();
    }, [filter]);

    const loadPatterns = async () => {
        try {
            setLoading(true);
            const params = {};
            if (filter === 'high-frequency') {
                params.min_frequency = 5;
            } else if (filter === 'not-promoted') {
                params.promoted_to_rule = 'false';
            }

            const response = await failuresAPI.list(params);
            setPatterns(response.data.patterns);
            setError(null);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const handlePromotePattern = async (pattern) => {
        try {
            // Determine rule type based on confidence
            let ruleType = 'prompt_guard';
            if (pattern.confidence >= 0.9) {
                ruleType = 'deterministic_override';
            } else if (pattern.confidence >= 0.6) {
                ruleType = 'retrieval_bias';
            }

            await failuresAPI.promote(pattern.id, {
                rule_type: ruleType,
                rule_name: `auto_${pattern.failure_type}_${pattern.step_type}`,
                rule_config: {
                    pattern_id: pattern.id,
                    confidence: pattern.confidence
                },
                created_by: 'manual_promotion'
            });

            alert('Pattern promoted to rule successfully!');
            loadPatterns();
            setShowPromoteModal(false);
        } catch (err) {
            alert(`Error promoting pattern: ${err.message}`);
        }
    };

    const getConfidenceBadge = (confidence) => {
        if (confidence >= 0.9) return <span className="badge badge-success">Very High</span>;
        if (confidence >= 0.7) return <span className="badge badge-info">High</span>;
        if (confidence >= 0.5) return <span className="badge badge-warning">Medium</span>;
        return <span className="badge badge-error">Low</span>;
    };

    if (loading) {
        return <div className="loading">Loading failure patterns...</div>;
    }

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title">Failure Pattern Explorer</h1>
                <p className="page-subtitle">Analyze recurring failures and promote to rules</p>
            </div>

            {error && (
                <div className="error">Error loading patterns: {error}</div>
            )}

            {/* Stats */}
            <div className="stats-grid">
                <div className="stat-card">
                    <div className="stat-value">{patterns.length}</div>
                    <div className="stat-label">Total Patterns</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {patterns.filter(p => p.promoted_to_rule).length}
                    </div>
                    <div className="stat-label">Promoted to Rules</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {patterns.filter(p => p.frequency >= 10).length}
                    </div>
                    <div className="stat-label">High Frequency (≥10)</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {patterns.filter(p => p.confidence >= 0.7).length}
                    </div>
                    <div className="stat-label">High Confidence (≥0.7)</div>
                </div>
            </div>

            {/* Filters */}
            <div className="card">
                <div className="card-header">
                    <h2 className="card-title">Failure Patterns</h2>
                    <div>
                        <button
                            className={`btn ${filter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('all')}
                            style={{ marginRight: '8px' }}
                        >
                            All Patterns
                        </button>
                        <button
                            className={`btn ${filter === 'high-frequency' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('high-frequency')}
                            style={{ marginRight: '8px' }}
                        >
                            High Frequency
                        </button>
                        <button
                            className={`btn ${filter === 'not-promoted' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('not-promoted')}
                        >
                            Not Promoted
                        </button>
                    </div>
                </div>

                {patterns.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state-icon">🔍</div>
                        <div className="empty-state-title">No failure patterns detected</div>
                        <p>Patterns will appear as the system analyzes anomalous runs</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Failure Type</th>
                                    <th>Step Type</th>
                                    <th>Frequency</th>
                                    <th>Confidence</th>
                                    <th>First Seen</th>
                                    <th>Last Seen</th>
                                    <th>Status</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {patterns.map(pattern => (
                                    <tr
                                        key={pattern.id}
                                        onClick={() => setSelectedPattern(pattern)}
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <td>
                                            <strong>{pattern.failure_type}</strong>
                                        </td>
                                        <td>
                                            <span className="badge badge-info">{pattern.step_type}</span>
                                        </td>
                                        <td>
                                            <strong>{pattern.frequency}</strong>
                                        </td>
                                        <td>
                                            {getConfidenceBadge(parseFloat(pattern.confidence))}
                                        </td>
                                        <td>{format(new Date(pattern.first_seen_at), 'MMM d')}</td>
                                        <td>{format(new Date(pattern.last_seen_at), 'MMM d')}</td>
                                        <td>
                                            {pattern.promoted_to_rule ? (
                                                <span className="badge badge-success">Promoted</span>
                                            ) : (
                                                <span className="badge badge-warning">Active</span>
                                            )}
                                        </td>
                                        <td onClick={(e) => e.stopPropagation()}>
                                            {!pattern.promoted_to_rule && pattern.frequency >= 3 && (
                                                <button
                                                    className="btn btn-primary"
                                                    onClick={() => {
                                                        setSelectedPattern(pattern);
                                                        setShowPromoteModal(true);
                                                    }}
                                                    style={{ fontSize: '12px', padding: '6px 12px' }}
                                                >
                                                    Promote to Rule
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Pattern Details */}
            {selectedPattern && !showPromoteModal && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title">Pattern Details</h2>
                        <button
                            className="btn btn-secondary"
                            onClick={() => setSelectedPattern(null)}
                        >
                            Close
                        </button>
                    </div>

                    <div style={{ marginBottom: '20px' }}>
                        <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Pattern Information</h3>
                        <div className="stats-grid">
                            <div className="stat-card">
                                <div className="stat-label">Failure Type</div>
                                <div className="stat-value" style={{ fontSize: '18px' }}>
                                    {selectedPattern.failure_type}
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Step Type</div>
                                <div className="stat-value" style={{ fontSize: '18px' }}>
                                    {selectedPattern.step_type}
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Frequency</div>
                                <div className="stat-value">{selectedPattern.frequency}</div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Confidence</div>
                                <div className="stat-value">
                                    {(parseFloat(selectedPattern.confidence) * 100).toFixed(0)}%
                                </div>
                            </div>
                        </div>
                    </div>

                    <div>
                        <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Signal Signature</h3>
                        <pre style={{
                            background: '#1d1f23',
                            padding: '16px',
                            borderRadius: '8px',
                            overflow: 'auto',
                            fontSize: '13px'
                        }}>
                            {JSON.stringify(selectedPattern.signal_signature, null, 2)}
                        </pre>
                    </div>
                </div>
            )}

            {/* Promote Modal */}
            {showPromoteModal && selectedPattern && (
                <div style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    background: 'rgba(0,0,0,0.8)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 1000
                }}>
                    <div className="card" style={{ maxWidth: '500px', margin: '20px' }}>
                        <div className="card-header">
                            <h2 className="card-title">Promote Pattern to Rule</h2>
                        </div>

                        <p style={{ marginBottom: '20px', color: '#71767b' }}>
                            This will create a new rule based on this failure pattern. The rule type will be determined by the pattern's confidence level.
                        </p>

                        <div style={{ marginBottom: '20px' }}>
                            <strong>Pattern:</strong> {selectedPattern.failure_type}<br />
                            <strong>Step Type:</strong> {selectedPattern.step_type}<br />
                            <strong>Frequency:</strong> {selectedPattern.frequency}<br />
                            <strong>Confidence:</strong> {(parseFloat(selectedPattern.confidence) * 100).toFixed(0)}%<br />
                            <strong>Recommended Rule Type:</strong>{' '}
                            {selectedPattern.confidence >= 0.9
                                ? 'Deterministic Override'
                                : selectedPattern.confidence >= 0.6
                                    ? 'Retrieval Bias'
                                    : 'Prompt Guard'}
                        </div>

                        <div style={{ display: 'flex', gap: '12px' }}>
                            <button
                                className="btn btn-primary"
                                onClick={() => handlePromotePattern(selectedPattern)}
                            >
                                Confirm Promotion
                            </button>
                            <button
                                className="btn btn-secondary"
                                onClick={() => setShowPromoteModal(false)}
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default FailureExplorer;
