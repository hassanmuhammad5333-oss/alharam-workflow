import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import Layout from './components/Layout';
import StockPage from './pages/Stock';
import ConversationsPage from './pages/Conversations';
import { DecisionsPage, CustomersPage, RatesPage, MarketSizesPage } from './pages/OtherPages';
import { decisions as decisionsApi } from './api';
import './index.css';

export default function App() {
  const [pendingDecisions, setPendingDecisions] = useState(0);

  useEffect(() => {
    const refresh = async () => {
      try {
        const data = await decisionsApi.getAll();
        setPendingDecisions(data.length);
      } catch {}
    };
    refresh();
    const id = setInterval(refresh, 30000);
    return () => clearInterval(id);
  }, []);

  return (
    <BrowserRouter>
      <Layout pendingDecisions={pendingDecisions}>
        <Routes>
          <Route path="/"               element={<Navigate to="/stock" replace />} />
          <Route path="/stock"          element={<StockPage />} />
          <Route path="/conversations"  element={<ConversationsPage />} />
          <Route path="/decisions"      element={<DecisionsPage />} />
          <Route path="/customers"      element={<CustomersPage />} />
          <Route path="/rates"          element={<RatesPage />} />
          <Route path="/sizes"          element={<MarketSizesPage />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  );
}
