import React, { useState, useEffect } from 'react';
import { PageHeader, PageBody } from '../components/Layout';
import { Card, CardHeader, Btn, Badge, Table, Spinner, Empty, MetricCard } from '../components/ui';
import { decisions as decisionsApi, customers as customersApi } from '../api';

// ─── DECISIONS PAGE ──────────────────────────────────────────────────────────
export function DecisionsPage() {
  const [items, setItems]   = useState([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    const data = await decisionsApi.getAll();
    setItems(data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const resolve = async (id, resolution) => {
    await decisionsApi.resolve(id, resolution);
    load();
  };

  // Market sizes compatible with a given reel width
  const marketSizes = {
    25: ['25x30','25x36'],
    27: ['27x34'],
    22: ['22x28'],
    23: ['23x36'],
    28: ['28x44'],
    30: ['30x40','30x50'],
    36: ['36x50'],
  };

  return (
    <>
      <PageHeader title="Pending Decisions" />
      <PageBody>
        {loading ? <Spinner /> : items.length === 0 ? (
          <div style={{ textAlign:'center', padding:60 }}>
            <div style={{ fontSize:40, marginBottom:12 }}>✅</div>
            <div style={{ fontWeight:500 }}>No pending decisions</div>
            <div style={{ color:'var(--muted)', marginTop:4 }}>All balance reels have been resolved</div>
          </div>
        ) : items.map(d => {
          const sizes = marketSizes[Math.round(d.reel_width)] || [];
          return (
            <Card key={d.id} style={{ marginBottom:16 }}>
              <div style={{ padding:16 }}>
                <div style={{ display:'flex', alignItems:'center', gap:8, marginBottom:6 }}>
                  <Badge color="amber">⚠ Pending</Badge>
                  <span style={{ fontSize:11, color:'var(--muted)' }}>
                    {d.customer_name} · {new Date(d.created_at).toLocaleTimeString()}
                  </span>
                </div>
                <div style={{ fontWeight:600, fontSize:14, marginBottom:4 }}>
                  {d.brand} {d.reel_width}" · {d.gsm} GSM · {(+d.weight_kg).toLocaleString()} kg balance reel
                </div>
                <div style={{ fontSize:13, color:'var(--muted)', marginBottom:14 }}>
                  This balance reel is below 400 kg. Select what to cut it into, or keep in stock.
                </div>
                <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
                  {sizes.map(s => (
                    <Btn key={s} onClick={() => resolve(d.id, s)}>✂ {s}</Btn>
                  ))}
                  <Btn onClick={() => resolve(d.id, 'keep_in_stock')}>📦 Keep in stock</Btn>
                </div>
              </div>
            </Card>
          );
        })}
      </PageBody>
    </>
  );
}

// ─── CUSTOMERS PAGE ───────────────────────────────────────────────────────────
export function CustomersPage() {
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [editing, setEditing]     = useState(null);
  const [form, setForm]           = useState({});
  const [showNew, setShowNew]     = useState(false);

  const load = async () => {
    setLoading(true);
    const data = await customersApi.getAll();
    setCustomers(data);
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const save = async () => {
    if (editing === 'new') {
      await customersApi.create(form);
    } else {
      await customersApi.update(editing, form);
    }
    setEditing(null);
    setForm({});
    load();
  };

  return (
    <>
      <PageHeader
        title="Customer Profiles"
        action={<Btn variant="primary" onClick={() => { setEditing('new'); setForm({}); setShowNew(true); }}>+ Add customer</Btn>}
      />
      <PageBody>
        {loading ? <Spinner /> : (
          <Card>
            <Table
              headers={['Customer','WhatsApp','Invoice','Packing','Up-gram','']}
              rows={customers.map(c => [
                <strong>{c.name}</strong>,
                c.whatsapp_number,
                <Badge color={c.invoice_type==='with_invoice'?'green':'gray'}>
                  {c.invoice_type.replace('_',' ')}
                </Badge>,
                <Badge color={c.packing_type==='without_packing'?'red':c.packing_type==='palletized'?'blue':'green'}>
                  {c.packing_type.replace(/_/g,' ')}
                </Badge>,
                c.up_gram_charge ? <Badge color="amber">Yes</Badge> : <Badge color="gray">No</Badge>,
                <Btn onClick={() => { setEditing(c.id); setForm(c); }}>Edit</Btn>,
              ])}
            />
          </Card>
        )}

        {/* Edit modal */}
        {editing && (
          <div style={{
            position:'fixed', inset:0, background:'rgba(0,0,0,.4)',
            display:'flex', alignItems:'center', justifyContent:'center', zIndex:100,
          }}>
            <div style={{ background:'var(--surface)', borderRadius:10, width:480, padding:24 }}>
              <h2 style={{ marginBottom:20, fontSize:16, fontWeight:600 }}>
                {editing === 'new' ? 'New customer' : 'Edit customer'}
              </h2>
              <Field label="Name" value={form.name||''} onChange={v => setForm({...form, name:v})} />
              <Field label="WhatsApp number" value={form.whatsapp_number||''} onChange={v => setForm({...form, whatsapp_number:v})} placeholder="923001234567" />
              <SelectField label="Invoice type" value={form.invoice_type||'with_invoice'}
                options={[['with_invoice','With invoice'],['without_invoice','Without invoice']]}
                onChange={v => setForm({...form, invoice_type:v})} />
              <SelectField label="Packing type" value={form.packing_type||'without_packing'}
                options={[['without_packing','Without packing'],['with_packing','With packing'],['palletized','Palletized']]}
                onChange={v => setForm({...form, packing_type:v})} />
              <div style={{ display:'flex', gap:8, marginTop:20 }}>
                <Btn variant="primary" onClick={save}>Save</Btn>
                <Btn onClick={() => setEditing(null)}>Cancel</Btn>
              </div>
            </div>
          </div>
        )}
      </PageBody>
    </>
  );
}

// ─── RATES PAGE ───────────────────────────────────────────────────────────────
export function RatesPage() {
  const [customers, setCustomers] = useState([]);
  const [selected, setSelected]   = useState(null);
  const [rates, setRates]         = useState([
    { category:'board', gsm_key:'210',      rate_per_kg: 275 },
    { category:'board', gsm_key:'above210', rate_per_kg: 272 },
    { category:'paper', gsm_key:'any',      rate_per_kg: 310 },
  ]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    customersApi.getAll().then(data => {
      setCustomers(data);
      if (data.length) {
        setSelected(data[0]);
        if (data[0].rates?.[0]?.rate) {
          setRates(data[0].rates.map(r => ({
            category: r.category, gsm_key: r.gsm_key, rate_per_kg: r.rate,
          })));
        }
      }
    });
  }, []);

  const handleCustomerChange = (e) => {
    const c = customers.find(x => x.id === e.target.value);
    setSelected(c);
    if (c?.rates?.[0]?.rate) {
      setRates(c.rates.map(r => ({ category:r.category, gsm_key:r.gsm_key, rate_per_kg:r.rate })));
    }
  };

  const saveRates = async () => {
    setSaving(true);
    await customersApi.saveRates(selected.id, rates);
    setSaving(false);
  };

  return (
    <>
      <PageHeader title="Rate Management" />
      <PageBody>
        <div style={{ fontSize:13, color:'var(--muted)', marginBottom:20 }}>
          Set blanket rates per customer per GSM bracket. These are sent automatically in quotes.
        </div>
        <Card style={{ maxWidth:520 }}>
          <CardHeader
            title="Customer rates"
            action={
              <select value={selected?.id||''} onChange={handleCustomerChange}
                style={{ padding:'4px 8px', border:'1px solid var(--border)', borderRadius:6, fontSize:12 }}>
                {customers.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            }
          />
          <div style={{ padding:'4px 0' }}>
            {rates.map((r, i) => (
              <div key={i} style={{
                display:'flex', alignItems:'center', gap:12,
                padding:'10px 18px', borderBottom:'1px solid var(--border)',
              }}>
                <span style={{ flex:1 }}>
                  {r.category === 'board'
                    ? r.gsm_key === '210' ? '210 GSM board' : 'Above 210 GSM board'
                    : 'Art paper (any GSM)'}
                </span>
                <div style={{ display:'flex', alignItems:'center', gap:6 }}>
                  <span style={{ color:'var(--muted)', fontSize:13 }}>Rs.</span>
                  <input
                    type="number"
                    value={r.rate_per_kg}
                    onChange={e => {
                      const updated = [...rates];
                      updated[i] = { ...r, rate_per_kg: parseFloat(e.target.value) };
                      setRates(updated);
                    }}
                    style={{
                      width:80, padding:'5px 8px', textAlign:'right',
                      border:'1px solid var(--border)', borderRadius:6, fontSize:13,
                    }}
                  />
                  <span style={{ color:'var(--muted)', fontSize:12 }}>/kg</span>
                </div>
              </div>
            ))}
          </div>
          <div style={{ padding:16, display:'flex', gap:8 }}>
            <Btn variant="primary" onClick={saveRates} disabled={saving}>
              {saving ? 'Saving…' : '💾 Save rates'}
            </Btn>
          </div>
        </Card>
      </PageBody>
    </>
  );
}

// ─── MARKET SIZES PAGE ────────────────────────────────────────────────────────
export function MarketSizesPage() {
  const ROLL_WIDTHS    = [20,22,23,25,27,28,30,36,40,42,44,46,50,52,54,56,57,60,62,63];
  const MARKET_CUTS    = ['20x30','22x28','23x36','25x30','25x36','27x34','28x44','30x40','30x50','31x43','36x50'];

  return (
    <>
      <PageHeader title="Market Sizes" />
      <PageBody>
        <div style={{ fontSize:13, color:'var(--muted)', marginBottom:20 }}>
          Standard sizes the AI uses for slitting decisions and balance reel options.
        </div>
        <div style={{ display:'grid', gridTemplateColumns:'1fr 1fr', gap:16 }}>
          <Card>
            <CardHeader title="Standard roll widths (inches)" />
            <div style={{ padding:'16px 18px', display:'flex', flexWrap:'wrap', gap:8 }}>
              {ROLL_WIDTHS.map(w => (
                <span key={w} style={{
                  padding:'3px 12px', borderRadius:20,
                  border:'1px solid var(--border)', background:'#fafaf9',
                  fontSize:13,
                }}>{w}"</span>
              ))}
            </div>
          </Card>
          <Card>
            <CardHeader title="Market cut sizes (inches)" />
            <div style={{ padding:'16px 18px', display:'flex', flexWrap:'wrap', gap:8 }}>
              {MARKET_CUTS.map(s => (
                <span key={s} style={{
                  padding:'3px 12px', borderRadius:20,
                  border:'1px solid var(--border)', background:'#fafaf9',
                  fontSize:13,
                }}>{s}</span>
              ))}
            </div>
          </Card>
        </div>
      </PageBody>
    </>
  );
}

// ─── Helper components ────────────────────────────────────────────────────────
function Field({ label, value, onChange, placeholder }) {
  return (
    <div style={{ marginBottom:14 }}>
      <label style={{ display:'block', fontSize:12, color:'var(--muted)', marginBottom:4 }}>{label}</label>
      <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder}
        style={{ width:'100%', padding:'7px 10px', border:'1px solid var(--border)', borderRadius:6 }} />
    </div>
  );
}

function SelectField({ label, value, options, onChange }) {
  return (
    <div style={{ marginBottom:14 }}>
      <label style={{ display:'block', fontSize:12, color:'var(--muted)', marginBottom:4 }}>{label}</label>
      <select value={value} onChange={e => onChange(e.target.value)}
        style={{ width:'100%', padding:'7px 10px', border:'1px solid var(--border)', borderRadius:6 }}>
        {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
      </select>
    </div>
  );
}
