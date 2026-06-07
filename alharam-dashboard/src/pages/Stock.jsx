import React, { useState, useEffect, useRef } from 'react';
import { PageHeader, PageBody } from '../components/Layout';
import { Card, CardHeader, Btn, Badge, MetricCard, Table, Spinner, Empty } from '../components/ui';
import { stock as stockApi, uploadStock } from '../api';

export default function StockPage() {
  const [reels, setReels]       = useState([]);
  const [summary, setSummary]   = useState(null);
  const [loading, setLoading]   = useState(true);
  const [filter, setFilter]     = useState('all');
  const [showUpload, setShowUpload] = useState(false);

  const load = async () => {
    setLoading(true);
    const [data, sum] = await Promise.all([stockApi.getAll(), stockApi.summary()]);
    setReels(data);
    setSummary(sum);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const filtered = reels.filter(r => {
    if (filter === 'all')     return true;
    if (filter === 'prime')   return !r.isSlitted;
    if (filter === 'slitted') return r.isSlitted;
    return r.category === filter;
  });

  const tabs = ['all','prime','slitted','board','paper'];

  return (
    <>
      <PageHeader
        title="Stock Inventory"
        action={
          <div style={{ display:'flex', gap:8, alignItems:'center' }}>
            {summary && (
              <span style={{ fontSize:12, color:'var(--muted)' }}>
                Last updated: {new Date().toLocaleDateString()}
              </span>
            )}
            <Btn variant="primary" onClick={() => setShowUpload(true)}>
              ↑ Upload Stock
            </Btn>
          </div>
        }
      />
      <PageBody>
        {/* Metrics */}
        <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:12, marginBottom:24 }}>
          <MetricCard label="Total rolls"    value={summary?.total_rolls || '—'}   sub="in stock" />
          <MetricCard label="Total weight"   value={summary ? `${(+summary.prime_weight_kg||0).toLocaleString()} kg` : '—'} sub="prime reels" />
          <MetricCard label="Slitted reels"  value={summary?.slitted_count || '0'} sub={`${(+summary?.slitted_weight_kg||0).toLocaleString()} kg`} />
          <MetricCard label="Categories"     value="Board + Paper" sub="FBB & Art" />
        </div>

        {/* Filter tabs */}
        <div style={{ display:'flex', gap:4, marginBottom:16 }}>
          {tabs.map(t => (
            <button key={t} onClick={() => setFilter(t)} style={{
              padding:'5px 14px', borderRadius:6,
              border: filter===t ? '1px solid var(--brand)' : '1px solid var(--border)',
              background: filter===t ? '#f0fdf8' : 'var(--surface)',
              color: filter===t ? 'var(--brand)' : 'var(--muted)',
              fontWeight: filter===t ? 500 : 400,
              cursor:'pointer', textTransform:'capitalize',
            }}>{t}</button>
          ))}
        </div>

        {/* Stock table */}
        <Card>
          <CardHeader title={`${filtered.length} reels`} />
          {loading ? <Spinner /> : filtered.length === 0 ? <Empty message="No reels match this filter" /> : (
            <Table
              headers={['Brand','Width','GSM','Category','Weight (kg)','Type','Status']}
              rows={filtered.map(r => [
                <strong>{r.brand}</strong>,
                `${r.width}"`,
                r.gsm,
                <Badge color={r.category==='board'?'blue':'amber'}>{r.category}</Badge>,
                (+r.weightKg).toLocaleString(),
                r.isSlitted ? <Badge color="gray">Slitted</Badge> : <Badge color="green">Prime</Badge>,
                <Badge color="green">In stock</Badge>,
              ])}
            />
          )}
        </Card>

        {/* Upload modal */}
        {showUpload && (
          <UploadModal onClose={() => { setShowUpload(false); load(); }} />
        )}
      </PageBody>
    </>
  );
}

function UploadModal({ onClose }) {
  const [file, setFile]         = useState(null);
  const [parsed, setParsed]     = useState(null);
  const [parsing, setParsing]   = useState(false);
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState('');
  const inputRef = useRef();

  const handleParse = async () => {
    if (!file) return;
    setParsing(true); setError('');
    try {
      const fd = new FormData();
      fd.append('image', file);
      const data = await uploadStock(fd);
      setParsed(data);
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setParsing(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await stockApi.confirm(parsed);
      onClose();
    } catch (e) {
      setError(e.response?.data?.error || e.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{
      position:'fixed', inset:0, background:'rgba(0,0,0,.4)',
      display:'flex', alignItems:'center', justifyContent:'center', zIndex:100,
    }}>
      <div style={{
        background:'var(--surface)', borderRadius:10, width:640,
        maxHeight:'80vh', overflow:'auto', padding:24,
        boxShadow:'0 20px 60px rgba(0,0,0,.2)',
      }}>
        <div style={{ display:'flex', justifyContent:'space-between', marginBottom:20 }}>
          <h2 style={{ fontSize:16, fontWeight:600 }}>Upload Busy Stock Report</h2>
          <button onClick={onClose} style={{ background:'none', border:'none', fontSize:20, cursor:'pointer', color:'var(--muted)' }}>×</button>
        </div>

        {/* Drop zone */}
        <div
          onClick={() => inputRef.current.click()}
          style={{
            border:'2px dashed var(--border)', borderRadius:8,
            padding:'32px', textAlign:'center', cursor:'pointer',
            background:'#fafaf9', marginBottom:16,
          }}
        >
          <div style={{ fontSize:32 }}>📷</div>
          <div style={{ fontWeight:500, marginTop:8 }}>
            {file ? file.name : 'Drop screenshot or click to upload'}
          </div>
          <div style={{ fontSize:12, color:'var(--muted)', marginTop:4 }}>
            PNG, JPG — Claude Vision will parse items automatically
          </div>
          <input ref={inputRef} type="file" accept="image/*" style={{ display:'none' }}
            onChange={e => { setFile(e.target.files[0]); setParsed(null); }}
          />
        </div>

        {error && <div style={{ color:'var(--red)', marginBottom:12, fontSize:13 }}>{error}</div>}

        <Btn variant="primary" onClick={handleParse} disabled={!file || parsing}>
          {parsing ? '⏳ Parsing with AI…' : '✨ Parse with Claude Vision'}
        </Btn>

        {/* Parsed preview */}
        {parsed && parsed.length > 0 && (
          <div style={{ marginTop:20 }}>
            <div style={{ fontWeight:500, marginBottom:12 }}>
              ✅ Parsed {parsed.length} items — confirm to save
            </div>
            <Table
              headers={['Brand','Width','GSM','Category','Weight (kg)']}
              rows={parsed.map(r => [
                r.brand,
                `${r.widthInches}"`,
                r.gsm,
                <Badge color={r.category==='board'?'blue':'amber'}>{r.category}</Badge>,
                (+r.weightKg).toLocaleString(),
              ])}
            />
            <div style={{ marginTop:16, display:'flex', gap:8 }}>
              <Btn variant="primary" onClick={handleSave} disabled={saving}>
                {saving ? 'Saving…' : '💾 Save to Stock'}
              </Btn>
              <Btn onClick={() => setParsed(null)}>Re-parse</Btn>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
