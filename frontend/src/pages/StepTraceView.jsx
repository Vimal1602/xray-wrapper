import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { runsAPI } from '../services/api';
import { format } from 'date-fns';
import RunAnalysis from '../components/RunAnalysis';


function StepTraceView() {
    const { runId } = useParams();
    const navigate = useNavigate();
    const [runData, setRunData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [selectedStep, setSelectedStep] = useState(null);

    useEffect(() => {
        loadRunData();
    }, [runId]);

    const loadRunData = async () => {
        try {
            setLoading(true);
            const response = await runsAPI.get(runId);
            setRunData(response.data);
            setError(null);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const getStepColor = (step) => {
        const signals = step.signals || [];
        const hasAnomaly = signals.some(s => s.anomaly_detected);

        if (hasAnomaly) return '#f4212e';
        if (step.drop_rate > 0.8) return '#ffb300';
        return '#00ba7c';
    };

    const getStepIcon = (stepType) => {
        const icons = {
            categorization: '🏷️',
            recall: '🔍',
            filter: '🔬',
            rank: '📊',
            select: '✅'
        };
        return icons[stepType] || '📦';
    };

    if (loading) {
        return <div className="loading">Loading run details...</div>;
    }

    if (error) {
        return (
            <div>
                <div className="error">Error loading run: {error}</div>
                <button className="btn btn-secondary" onClick={() => navigate('/')}>
                    ← Back to Dashboard
                </button>
            </div>
        );
    }

    const { run, steps, anomalies } = runData;

    return (
        <div>
            <div className="page-header">
                <button
                    className="btn btn-secondary"
                    onClick={() => navigate('/')}
                    style={{ marginBottom: '16px' }}
                >
                    ← Back to Dashboard
                </button>
                <h1 className="page-title">Step Trace View</h1>
                <p className="page-subtitle">
                    Run ID: <code>{run.run_id}</code> • {run.pipeline_name}
                </p>
            </div>

            {/* Run Summary */}
            <div className="card">
                <div className="card-header">
                    <h2 className="card-title">Run Summary</h2>
                </div>
                <div className="stats-grid">
                    <div className="stat-card">
                        <div className="stat-label">Started</div>
                        <div className="stat-value" style={{ fontSize: '16px' }}>
                            {format(new Date(run.started_at), 'MMM d, HH:mm:ss')}
                        </div>
                    </div>
                    <div className="stat-card">
                        <div className="stat-label">Total Steps</div>
                        <div className="stat-value">{steps.length}</div>
                    </div>
                    <div className="stat-card">
                        <div className="stat-label">Anomalies</div>
                        <div className="stat-value" style={{ color: anomalies.length > 0 ? '#f4212e' : '#00ba7c' }}>
                            {anomalies.length}
                        </div>
                    </div>
                    <div className="stat-card">
                        <div className="stat-label">Duration</div>
                        <div className="stat-value" style={{ fontSize: '16px' }}>
                            {run.total_duration_ms ? `${run.total_duration_ms}ms` : 'In Progress'}
                        </div>
                    </div>
                </div>
            </div>

            {/* Visual Pipeline */}
            <div className="card">
                <div className="card-header">
                    <h2 className="card-title">Pipeline Flow</h2>
                </div>
                <div style={{
                    display: 'flex',
                    gap: '20px',
                    overflowX: 'auto',
                    padding: '20px',
                    alignItems: 'center'
                }}>
                    {steps.map((step, index) => (
                        <React.Fragment key={step.id}>
                            <div
                                onClick={() => setSelectedStep(step)}
                                style={{
                                    minWidth: '150px',
                                    padding: '20px',
                                    background: '#1d1f23',
                                    border: `2px solid ${getStepColor(step)}`,
                                    borderRadius: '12px',
                                    cursor: 'pointer',
                                    transition: 'transform 0.2s',
                                    textAlign: 'center'
                                }}
                                onMouseEnter={(e) => e.currentTarget.style.transform = 'scale(1.05)'}
                                onMouseLeave={(e) => e.currentTarget.style.transform = 'scale(1)'}
                            >
                                <div style={{ fontSize: '32px', marginBottom: '8px' }}>
                                    {getStepIcon(step.step_type)}
                                </div>
                                <div style={{ fontWeight: '600', marginBottom: '4px' }}>
                                    {step.step_name}
                                </div>
                                <div style={{ fontSize: '12px', color: '#71767b', marginBottom: '8px' }}>
                                    {step.step_type}
                                </div>
                                <div style={{ fontSize: '14px' }}>
                                    {step.input_count} → {step.output_count}
                                </div>
                                {step.drop_rate > 0 && (
                                    <div style={{
                                        fontSize: '12px',
                                        color: step.drop_rate > 0.8 ? '#f4212e' : '#ffb300',
                                        marginTop: '4px'
                                    }}>
                                        Drop: {(step.drop_rate * 100).toFixed(1)}%
                                    </div>
                                )}
                            </div>
                            {index < steps.length - 1 && (
                                <div style={{ fontSize: '24px', color: '#71767b' }}>→</div>
                            )}
                        </React.Fragment>
                    ))}
                </div>
            </div>

            {/* Step Details */}
            {selectedStep && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title">
                            {getStepIcon(selectedStep.step_type)} {selectedStep.step_name} Details
                        </h2>
                    </div>

                    <div style={{ marginBottom: '20px' }}>
                        <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Metrics</h3>
                        <div className="stats-grid">
                            <div className="stat-card">
                                <div className="stat-label">Input Count</div>
                                <div className="stat-value" style={{ fontSize: '20px' }}>
                                    {selectedStep.input_count.toLocaleString()}
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Output Count</div>
                                <div className="stat-value" style={{ fontSize: '20px' }}>
                                    {selectedStep.output_count.toLocaleString()}
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Drop Rate</div>
                                <div className="stat-value" style={{ fontSize: '20px', color: selectedStep.drop_rate > 0.8 ? '#f4212e' : '#e7e9ea' }}>
                                    {(selectedStep.drop_rate * 100).toFixed(2)}%
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Duration</div>
                                <div className="stat-value" style={{ fontSize: '20px' }}>
                                    {selectedStep.duration_ms}ms
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Signals */}
                    {selectedStep.signals && selectedStep.signals.length > 0 && (
                        <div>
                            <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Signals</h3>
                            <div className="table-container">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Signal Type</th>
                                            <th>Status</th>
                                            <th>Score</th>
                                            <th>Anomaly</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {selectedStep.signals.map((signal, idx) => (
                                            <tr key={idx}>
                                                <td>{signal.signal_type}</td>
                                                <td>
                                                    {signal.signal_data?.status || 'N/A'}
                                                </td>
                                                <td>
                                                    {signal.agreement_score && `Agreement: ${signal.agreement_score.toFixed(2)}`}
                                                    {signal.semantic_similarity && `Similarity: ${signal.semantic_similarity.toFixed(2)}`}
                                                    {signal.signal_data?.drop_rate && `Drop Rate: ${(signal.signal_data.drop_rate * 100).toFixed(1)}%`}
                                                </td>
                                                <td>
                                                    {signal.anomaly_detected ? (
                                                        <span className="badge badge-error">Yes</span>
                                                    ) : (
                                                        <span className="badge badge-success">No</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}

                    {/* Artifacts */}
                    {selectedStep.artifacts && selectedStep.artifacts.length > 0 && (
                        <div style={{ marginTop: '20px' }}>
                            <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Stored Artifacts</h3>
                            <div className="table-container">
                                <table>
                                    <thead>
                                        <tr>
                                            <th>Type</th>
                                            <th>Size</th>
                                            <th>TTL Expires</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {selectedStep.artifacts.map((artifact, idx) => (
                                            <tr key={idx}>
                                                <td>
                                                    <span className="badge badge-info">{artifact.artifact_type}</span>
                                                </td>
                                                <td>{(artifact.file_size_bytes / 1024).toFixed(2)} KB</td>
                                                <td>
                                                    {artifact.ttl_expires_at
                                                        ? format(new Date(artifact.ttl_expires_at), 'MMM d, yyyy')
                                                        : 'No expiry'}
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        </div>
                    )}
                </div>
            )}

            {/* Anomalies */}
            {anomalies.length > 0 && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title">⚠️ Detected Anomalies</h2>
                    </div>
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Type</th>
                                    <th>Severity</th>
                                    <th>Description</th>
                                    <th>Detected</th>
                                </tr>
                            </thead>
                            <tbody>
                                {anomalies.map(anomaly => (
                                    <tr key={anomaly.id}>
                                        <td>{anomaly.flag_type}</td>
                                        <td>
                                            <span className={`badge badge-${anomaly.severity === 'critical' ? 'error' : 'warning'}`}>
                                                {anomaly.severity}
                                            </span>
                                        </td>
                                        <td>{anomaly.description}</td>
                                        <td>{format(new Date(anomaly.created_at), 'HH:mm:ss')}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* X-Ray Analysis */}
            <RunAnalysis steps={steps} />
        </div>
    );
}

export default StepTraceView;
