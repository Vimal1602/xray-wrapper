import React, { useState, useEffect } from 'react';
import { rulesAPI } from '../services/api';
import { format } from 'date-fns';

function RuleManagement() {
    const [rules, setRules] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState(null);
    const [filter, setFilter] = useState('all');
    const [selectedRule, setSelectedRule] = useState(null);

    useEffect(() => {
        loadRules();
    }, [filter]);

    const loadRules = async () => {
        try {
            setLoading(true);
            const params = {};
            if (filter !== 'all') {
                params.rule_type = filter;
            }

            const response = await rulesAPI.list(params);
            setRules(response.data.rules);
            setError(null);
        } catch (err) {
            setError(err.message);
        } finally {
            setLoading(false);
        }
    };

    const handleToggleRule = async (rule) => {
        try {
            await rulesAPI.update(rule.id, {
                enabled: !rule.enabled
            });
            loadRules();
        } catch (err) {
            alert(`Error updating rule: ${err.message}`);
        }
    };

    const handleDeleteRule = async (rule) => {
        if (!window.confirm(`Are you sure you want to delete rule "${rule.rule_name}"?`)) {
            return;
        }

        try {
            await rulesAPI.delete(rule.id);
            loadRules();
            setSelectedRule(null);
        } catch (err) {
            alert(`Error deleting rule: ${err.message}`);
        }
    };

    const getRuleTypeBadge = (ruleType) => {
        const badges = {
            prompt_guard: <span className="badge badge-info">Prompt Guard</span>,
            retrieval_bias: <span className="badge badge-warning">Retrieval Bias</span>,
            deterministic_override: <span className="badge badge-error">Deterministic Override</span>
        };
        return badges[ruleType] || <span className="badge">{ruleType}</span>;
    };

    if (loading) {
        return <div className="loading">Loading rules...</div>;
    }

    return (
        <div>
            <div className="page-header">
                <h1 className="page-title">Rule Management</h1>
                <p className="page-subtitle">Manage prompt guards, retrieval biases, and deterministic overrides</p>
            </div>

            {error && (
                <div className="error">Error loading rules: {error}</div>
            )}

            {/* Stats */}
            <div className="stats-grid">
                <div className="stat-card">
                    <div className="stat-value">{rules.length}</div>
                    <div className="stat-label">Total Rules</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {rules.filter(r => r.enabled).length}
                    </div>
                    <div className="stat-label">Active Rules</div>
                    <div className="stat-change positive">
                        {rules.length > 0
                            ? `${((rules.filter(r => r.enabled).length / rules.length) * 100).toFixed(0)}%`
                            : '0%'}
                    </div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {rules.filter(r => r.rule_type === 'prompt_guard').length}
                    </div>
                    <div className="stat-label">Prompt Guards</div>
                </div>
                <div className="stat-card">
                    <div className="stat-value">
                        {rules.filter(r => r.rule_type === 'deterministic_override').length}
                    </div>
                    <div className="stat-label">Overrides</div>
                </div>
            </div>

            {/* Filters */}
            <div className="card">
                <div className="card-header">
                    <h2 className="card-title">Rules</h2>
                    <div>
                        <button
                            className={`btn ${filter === 'all' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('all')}
                            style={{ marginRight: '8px' }}
                        >
                            All Rules
                        </button>
                        <button
                            className={`btn ${filter === 'prompt_guard' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('prompt_guard')}
                            style={{ marginRight: '8px' }}
                        >
                            Prompt Guards
                        </button>
                        <button
                            className={`btn ${filter === 'retrieval_bias' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('retrieval_bias')}
                            style={{ marginRight: '8px' }}
                        >
                            Retrieval Biases
                        </button>
                        <button
                            className={`btn ${filter === 'deterministic_override' ? 'btn-primary' : 'btn-secondary'}`}
                            onClick={() => setFilter('deterministic_override')}
                        >
                            Overrides
                        </button>
                    </div>
                </div>

                {rules.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state-icon">⚙️</div>
                        <div className="empty-state-title">No rules found</div>
                        <p>Rules will be created automatically when failure patterns are promoted</p>
                    </div>
                ) : (
                    <div className="table-container">
                        <table>
                            <thead>
                                <tr>
                                    <th>Rule Name</th>
                                    <th>Type</th>
                                    <th>Version</th>
                                    <th>Created</th>
                                    <th>Source Pattern</th>
                                    <th>Status</th>
                                    <th>Actions</th>
                                </tr>
                            </thead>
                            <tbody>
                                {rules.map(rule => (
                                    <tr
                                        key={rule.id}
                                        onClick={() => setSelectedRule(rule)}
                                        style={{ cursor: 'pointer' }}
                                    >
                                        <td>
                                            <strong>{rule.rule_name}</strong>
                                        </td>
                                        <td>{getRuleTypeBadge(rule.rule_type)}</td>
                                        <td>v{rule.version}</td>
                                        <td>{format(new Date(rule.created_at), 'MMM d, yyyy')}</td>
                                        <td>
                                            {rule.failure_type ? (
                                                <span className="badge badge-info">{rule.failure_type}</span>
                                            ) : (
                                                <span style={{ color: '#71767b' }}>Manual</span>
                                            )}
                                        </td>
                                        <td>
                                            {rule.enabled ? (
                                                <span className="badge badge-success">Active</span>
                                            ) : (
                                                <span className="badge" style={{ background: '#2f3336', color: '#71767b' }}>
                                                    Disabled
                                                </span>
                                            )}
                                        </td>
                                        <td onClick={(e) => e.stopPropagation()}>
                                            <button
                                                className={`btn ${rule.enabled ? 'btn-secondary' : 'btn-primary'}`}
                                                onClick={() => handleToggleRule(rule)}
                                                style={{ fontSize: '12px', padding: '6px 12px', marginRight: '8px' }}
                                            >
                                                {rule.enabled ? 'Disable' : 'Enable'}
                                            </button>
                                            <button
                                                className="btn btn-secondary"
                                                onClick={() => handleDeleteRule(rule)}
                                                style={{ fontSize: '12px', padding: '6px 12px', color: '#f4212e' }}
                                            >
                                                Delete
                                            </button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </div>

            {/* Rule Details */}
            {selectedRule && (
                <div className="card">
                    <div className="card-header">
                        <h2 className="card-title">Rule Details</h2>
                        <button
                            className="btn btn-secondary"
                            onClick={() => setSelectedRule(null)}
                        >
                            Close
                        </button>
                    </div>

                    <div style={{ marginBottom: '20px' }}>
                        <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Rule Information</h3>
                        <div className="stats-grid">
                            <div className="stat-card">
                                <div className="stat-label">Rule Name</div>
                                <div className="stat-value" style={{ fontSize: '16px' }}>
                                    {selectedRule.rule_name}
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Type</div>
                                <div className="stat-value" style={{ fontSize: '16px' }}>
                                    {selectedRule.rule_type}
                                </div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Version</div>
                                <div className="stat-value">v{selectedRule.version}</div>
                            </div>
                            <div className="stat-card">
                                <div className="stat-label">Status</div>
                                <div className="stat-value" style={{ fontSize: '16px' }}>
                                    {selectedRule.enabled ? '✅ Active' : '❌ Disabled'}
                                </div>
                            </div>
                        </div>
                    </div>

                    {selectedRule.failure_type && (
                        <div style={{ marginBottom: '20px' }}>
                            <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Source Pattern</h3>
                            <div style={{
                                background: '#1d1f23',
                                padding: '16px',
                                borderRadius: '8px'
                            }}>
                                <div><strong>Failure Type:</strong> {selectedRule.failure_type}</div>
                                <div><strong>Frequency:</strong> {selectedRule.frequency || 'N/A'}</div>
                            </div>
                        </div>
                    )}

                    <div>
                        <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Rule Configuration</h3>
                        <pre style={{
                            background: '#1d1f23',
                            padding: '16px',
                            borderRadius: '8px',
                            overflow: 'auto',
                            fontSize: '13px'
                        }}>
                            {JSON.stringify(selectedRule.rule_config, null, 2)}
                        </pre>
                    </div>

                    <div style={{ marginTop: '20px' }}>
                        <h3 style={{ marginBottom: '12px', fontSize: '16px' }}>Audit Trail</h3>
                        <div style={{
                            background: '#1d1f23',
                            padding: '16px',
                            borderRadius: '8px',
                            fontSize: '13px'
                        }}>
                            <div><strong>Created:</strong> {format(new Date(selectedRule.created_at), 'MMM d, yyyy HH:mm:ss')}</div>
                            <div><strong>Created By:</strong> {selectedRule.created_by || 'System'}</div>
                            <div><strong>Last Updated:</strong> {format(new Date(selectedRule.updated_at), 'MMM d, yyyy HH:mm:ss')}</div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default RuleManagement;
