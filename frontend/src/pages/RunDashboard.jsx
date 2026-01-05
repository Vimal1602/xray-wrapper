import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { runsAPI, stepsAPI } from '../services/api';
import { format } from 'date-fns';

function RunDashboard() {
    const navigate = useNavigate();
    const [runs, setRuns] = useState([]);
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState('all');

    useEffect(() => {
        loadData();
    }, [filter]);

    const loadData = async () => {
        try {
            setLoading(true);

            // Load runs
            const params = {};
            if (filter === 'anomalies') {
                params.has_anomaly = 'true';
            }

            const runsResponse = await runsAPI.list(params);
            setRuns(runsResponse.data.runs);

            // Load stats
            const statsResponse = await stepsAPI.stats({ time_range: '24h' });
            setStats(statsResponse.data);

            setError(null);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const getStatusBadge = (run) => {
        if (run.has_anomaly) {
            return <span className="badge badge-error">Anomaly Detected</span>;
        }
        if (run.status === 'completed') {
            return <span className="badge badge-success">Completed</span>;
        }
        return <span className="badge badge-info">Running</span>;
    };

    const getSeverityBadge = (score) => {
        if (score >= 0.8) return <span className="badge badge-error">Critical</span>;
        if (score >= 0.6) return <span className="badge badge-warning">High</span>;
        if (score >= 0.3) return <span className="badge badge-warning">Medium</span>;
        return <span className="badge badge-info">Low</span>;
    };

    if (loading) {
        return <div className="loading">Loading...</div>;
    }

    return (
        <div>
            <div className="page-header">
                <h1 className="text-black"> Dashboard</h1>
                <p className="page-subtitle">Monitor pipeline executions and detect anomalies</p>
            </div>

            {error && (
                <div className="error">
                    Error loading data: {error}
                </div>
            )}

            {/* Stats Grid */}
            <div className="stats-grid">
                <div className="stat-card">
                    <div className="stat-value">{runs.length}</div>
                    <div className="stat-label">Total Runs</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {runs.filter(r => r.has_anomaly).length}
                    </div>
                    <div className="stat-label">Anomalous Runs</div>
                    <div className="stat-change negative">
                        {runs.length > 0
                            ? `${((runs.filter(r => r.has_anomaly).length / runs.length) * 100).toFixed(1)}%`
                            : '0%'}
                    </div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {stats?.summary?.reduce((sum, s) => sum + s.anomaly_count, 0) || 0}
                    </div>
                    <div className="stat-label">Total Anomalies</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {stats?.summary?.[0]?.avg_drop_rate
                            ? `${(stats.summary[0].avg_drop_rate * 100).toFixed(1)}%`
                            : 'N/A'}
                    </div>
                    <div className="stat-label">Avg Drop Rate</div>
                </div>
            </div>

            {/* Filters */}
            <div className="card">
                <div className="card-header">
                    <h2 className="card-title">Recent Runs</h2>
                    <div>
                        <button
                            className={`btn ${filter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('all')}
                            style={{ marginRight: '8px' }}
                        >
                            All Runs
                        </button>
                        <button
                            className={`btn ${filter === 'anomalies' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('anomalies')}
                        >
                            Anomalies Only
                        </button>
                    </div>
                </div>

                {runs.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state-icon">📭</div>
                        <div className="empty-state-title">No runs found</div>
                        <p>Run the mock pipeline to generate test data</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Run ID</th>
                                    <th>Pipeline</th>
                                    <th>Started</th>
                                    <th>Duration</th>
                                    <th>Steps</th>
                                    <th>Status</th>
                                    <th>Anomaly Score</th>
                                </tr>
                            </thead>
                            <tbody>
                                {runs.map(run => (
                                    <tr
                                        key={run.id}
                                        onClick={() => navigate(`/run/${run.run_id}`)}
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <td>
                                            <code>{run.run_id.substring(0, 8)}</code>
                                        </td>
                                        <td>{run.pipeline_name}</td>
                                        <td>{format(new Date(run.started_at), 'MMM d, HH:mm:ss')}</td>
                                        <td>
                                            {run.total_duration_ms
                                                ? `${run.total_duration_ms}ms`
                                                : '-'}
                                        </td>
                                        <td>{run.step_count || 0}</td>
                                        <td>{getStatusBadge(run)}</td>
                                        <td>
                                            {run.anomaly_score
                                                ? getSeverityBadge(parseFloat(run.anomaly_score))
                                                : '-'}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>
        </div>
    );
}

export default RunDashboard;
