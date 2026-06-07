import axios from 'axios';

const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:4000/api',
});

export const stock = {
  getAll:   (p) => api.get('/stock', { params: p }).then(r => r.data.data),
  summary:  ()  => api.get('/stock/summary').then(r => r.data.data),
  confirm:  (reels) => api.post('/stock/confirm', { reels }).then(r => r.data),
  addReel:  (reel)  => api.post('/stock/reel', reel).then(r => r.data),
};

export const customers = {
  getAll:    ()       => api.get('/customers').then(r => r.data.data),
  get:       (id)     => api.get(`/customers/${id}`).then(r => r.data.data),
  create:    (data)   => api.post('/customers', data).then(r => r.data.data),
  update:    (id, d)  => api.patch(`/customers/${id}`, d).then(r => r.data.data),
  saveRates: (id, rates) => api.put(`/customers/${id}/rates`, { rates }).then(r => r.data),
};

export const quotes = {
  getAll:    (p)    => api.get('/quotes', { params: p }).then(r => r.data.data),
  get:       (id)   => api.get(`/quotes/${id}`).then(r => r.data.data),
  override:  (id, text)  => api.post(`/quotes/${id}/override`, { text }).then(r => r.data),
  sendNow:   (id)   => api.post(`/quotes/${id}/send-now`).then(r => r.data),
  cancel:    (id)   => api.post(`/quotes/${id}/cancel`).then(r => r.data),
};

export const decisions = {
  getAll:   ()             => api.get('/decisions').then(r => r.data.data),
  resolve:  (id, resolution) => api.post(`/decisions/${id}/resolve`, { resolution }).then(r => r.data),
};

export const uploadStock = (formData) =>
  api.post('/upload/stock-screenshot', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }).then(r => r.data.data);

export default api;
