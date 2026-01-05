import axios from 'axios';

const API_BASE_URL = process.env.REACT_APP_API_URL || 'http://localhost:4000/api';

const api = axios.create({
    baseURL: API_BASE_URL,
    headers: {
        'Content-Type': 'application/json'
    }
});

export const runsAPI = {
    list: (params) => api.get('/runs', { params }),
    get: (id) => api.get(`/runs/${id}`),
    create: (data) => api.post('/runs', data)
};

export const stepsAPI = {
    list: (params) => api.get('/steps', { params }),
    get: (id) => api.get(`/steps/${id}`),
    stats: (params) => api.get('/steps/stats/summary', { params })
};

export const failuresAPI = {
    list: (params) => api.get('/failures', { params }),
    get: (id) => api.get(`/failures/${id}`),
    promote: (id, data) => api.post(`/failures/${id}/promote`, data),
    trending: (params) => api.get('/failures/stats/trending', { params })
};

export const rulesAPI = {
    list: (params) => api.get('/rules', { params }),
    get: (id) => api.get(`/rules/${id}`),
    create: (data) => api.post('/rules', data),
    update: (id, data) => api.put(`/rules/${id}`, data),
    delete: (id) => api.delete(`/rules/${id}`),
    effectiveness: () => api.get('/rules/stats/effectiveness')
};

export default api;
