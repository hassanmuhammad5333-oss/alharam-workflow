import React, { useState, useEffect } from 'react';
import { PageHeader, PageBody } from '../components/Layout';
import { Card, CardHeader, Badge, MetricCard, Spinner, Empty, Btn } from '../components/ui';
import { quotes as quotesApi } from '../api';

const STATUS_COLOR = {
  active:          'blue',
  quote_drafted:   'amber',
  quote_sent:      'green',
  awaiting_owner:  'amber',
  completed:       'green',
  cancelled:       'gray',
};

export default function ConversationsPage() {
  const [items, setItems]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);

  const load = async () => {
    setLoading(true);
    const data = await quotesApi.getAll();
    setItems(data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const pending = items.filter(q => q.status === 'pending').length;
  const sent    = items.filter(q => q.status === 'sent').length;

  return (
    <>
      <PageHeader title="WhatsApp Conversations" />
      <PageBody>
        <div style={{ display:'grid', gridTemplateColumns:'repeat(4,1fr)', gap:12, marginBottom:24 }}>
          <MetricCard label="All quotes"       value={items.length} />
          <MetricCard label="Pending (timer)"  value={pending} color={pending ? 'var(--amber)' : undefined} />
          <MetricCard label="Sent today"       value={sent} color="var(--green)" />
          <MetricCard label="Auto-send delay"  value="2 min" sub="override anytime" />
        </div>

        <div style={{ display:'grid', gridTemplateColumns: selected ? '1fr 420px' : '1fr', gap:16 }}>
          {/* Quote list */}
          <Card>
            <CardHeader title="Recent quotes" />
            {loading ? <Spinner /> : items.length === 0 ? <Empty message="No conversations yet" /> : (
              items.map(q => (
                <div
                  key={q.id}
                  onClick={() => setSelected(q)}
                  style={{
                    display:'flex', alignItems:'flex-start', gap:12,
                    padding:'12px 18px', borderBottom:'1px solid var(--border)',
                    cursor:'pointer',
                    background: selected?.id === q.id ? '#f0fdf8' : 'transparent',
                  }}
                >
                  <div style={{
                    width:36, height:36, borderRadius:'50%',
                    background:'#E1F5EE', display:'flex', alignItems:'center',
                    justifyContent:'center', fontWeight:600, fontSize:13,
                    color:'var(--brand)', flexShrink:0,
                  }}>
                    {(q.customer_name||'?').slice(0,2).toUpperCase()}
                  </div>
                  <div style={{ flex:1, minWidth:0 }}>
                    <div style={{ display:'flex', alignItems:'center', gap:8 }}>
                      <strong style={{ fontSize:13 }}>{q.customer_name}</strong>
                      <Badge color={STATUS_COLOR[q.status] || 'gray'}>
                        {q.status.replace('_',' ')}
                      </Badge>
                    </div>
                    <div style={{ fontSize:12, color:'var(--muted)', marginTop:2,
                      whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
                      {q.message_text?.split('\n').slice(0,2).join(' · ')}
                    </div>
                  </div>
                  <div style={{ fontSize:11, color:'var(--faint)', flexShrink:0 }}>
                    {new Date(q.drafted_at).toLocaleTimeString([], { hour:'2-digit', minute:'2-digit' })}
                  </div>
                </div>
              ))
            )}
          </Card>

          {/* Quote detail panel */}
          {selected && (
            <QuotePanel
              quote={selected}
              onClose={() => setSelected(null)}
              onRefresh={load}
            />
          )}
        </div>
      </PageBody>
    </>
  );
}

function QuotePanel({ quote, onClose, onRefresh }) {
  const [editing, setEditing] = useState(false);
  const [text, setText]       = useState(quote.override_text || quote.message_text);
  const [busy, setBusy]       = useState(false);

  const handleOverride = async () => {
    setBusy(true);
    await quotesApi.override(quote.id, text);
    setBusy(false);
    setEditing(false);
    onRefresh();
  };

  const handleSendNow = async () => {
    setBusy(true);
    await quotesApi.sendNow(quote.id);
    setBusy(false);
    onRefresh();
    onClose();
  };

  const handleCancel = async () => {
    if (!confirm('Cancel this quote?')) return;
    await quotesApi.cancel(quote.id);
    onRefresh();
    onClose();
  };

  return (
    <Card>
      <CardHeader
        title={quote.customer_name}
        action={<button onClick={onClose} style={{ background:'none', border:'none', fontSize:18, cursor:'pointer', color:'var(--muted)' }}>×</button>}
      />
      <div style={{ padding:16 }}>
        {/* Timer indicator */}
        {quote.status === 'pending' && (
          <div style={{
            background:'#fef3c7', border:'1px solid #fde68a',
            borderRadius:6, padding:'8px 12px', marginBottom:12, fontSize:12,
          }}>
            ⏱ Auto-sends in ~2 min. Override below to change.
          </div>
        )}

        {/* Quote message */}
        <div style={{ marginBottom:12 }}>
          <div style={{ fontSize:11, color:'var(--muted)', marginBottom:6 }}>QUOTE MESSAGE</div>
          {editing ? (
            <textarea
              value={text}
              onChange={e => setText(e.target.value)}
              style={{
                width:'100%', height:200, padding:10,
                border:'1px solid var(--brand)', borderRadius:6,
                fontFamily:'monospace', fontSize:12, resize:'vertical',
              }}
            />
          ) : (
            <pre style={{
              background:'#f9fafb', border:'1px solid var(--border)',
              borderRadius:6, padding:12, fontSize:12,
              whiteSpace:'pre-wrap', fontFamily:'monospace',
            }}>
              {text}
            </pre>
          )}
        </div>

        {/* Working summary */}
        <details style={{ marginBottom:16 }}>
          <summary style={{ fontSize:12, color:'var(--muted)', cursor:'pointer', marginBottom:6 }}>
            View working summary
          </summary>
          <pre style={{
            background:'#f9fafb', border:'1px solid var(--border)',
            borderRadius:6, padding:12, fontSize:11,
            whiteSpace:'pre-wrap', maxHeight:200, overflow:'auto',
          }}>
            {quote.working_summary}
          </pre>
        </details>

        {/* Actions */}
        {quote.status === 'pending' && (
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            {editing ? (
              <>
                <Btn variant="primary" onClick={handleOverride} disabled={busy}>Save override</Btn>
                <Btn onClick={() => { setEditing(false); setText(quote.override_text || quote.message_text); }}>Cancel edit</Btn>
              </>
            ) : (
              <>
                <Btn variant="primary" onClick={handleSendNow} disabled={busy}>Send now</Btn>
                <Btn onClick={() => setEditing(true)}>Edit message</Btn>
                <Btn variant="danger" onClick={handleCancel} disabled={busy}>Cancel</Btn>
              </>
            )}
          </div>
        )}

        {quote.status === 'sent' && (
          <Badge color="green">✓ Sent at {new Date(quote.sent_at).toLocaleTimeString()}</Badge>
        )}
      </div>
    </Card>
  );
}
