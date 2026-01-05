import React from 'react';
import { BrowserRouter as Router, Routes, Route, NavLink } from 'react-router-dom';
import RunDashboard from './pages/RunDashboard';
import StepTraceView from './pages/StepTraceView';
import FailureExplorer from './pages/FailureExplorer';
import RuleManagement from './pages/RuleManagement';

function App() {
    return (
        <Router>
            <div className="app">
                {/* Top Header Navigation */}
                <header className="top-header">
                    <div className="header-content">
                        <NavLink to="/" className="header-logo">
                            <span >X-Ray Wrapper</span>
                        </NavLink>

                        <nav>
                            <ul className="header-nav">
                                <li>
                                    <NavLink to="/" end>
                                        <span>📊</span>
                                        <span>Dashboard</span>
                                    </NavLink>
                                </li>
                                <li>
                                    <NavLink to="/failures">
                                        <span>🔍</span>
                                        <span>Failures</span>
                                    </NavLink>
                                </li>
                                <li>
                                    <NavLink to="/rules">
                                        <span>⚙️</span>
                                        <span>Rules</span>
                                    </NavLink>
                                </li>
                            </ul>
                        </nav>
                    </div>
                </header>

                <main className="main-content">
                    <Routes>
                        <Route path="/" element={<RunDashboard />} />
                        <Route path="/run/:runId" element={<StepTraceView />} />
                        <Route path="/failures" element={<FailureExplorer />} />
                        <Route path="/rules" element={<RuleManagement />} />
                    </Routes>
                </main>
            </div>
        </Router>
    );
}

export default App;
