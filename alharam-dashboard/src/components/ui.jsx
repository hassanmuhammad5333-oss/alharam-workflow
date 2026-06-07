import React from 'react';

export const Badge = ({ children, color = 'gray' }) => {
  const colors = {
    green:  { bg: '#dcfce7', text: '#166534' },
    amber:  { bg: '#fef3c7', text: '#92400e' },
    red:    { bg: '#fee2e2', text: '#991b1b' },
    blue:   { bg: '#dbeafe', text: '#1e40af' },
    gray:   { bg: '#f5f5f4', text: '#57534e' },
  };
  const s = colors[color] || colors.gray;
  return (
    <span style={{
      display:'inline-flex', alignItems:'center',
      padding:'2px 8px', borderRadius:20,
      fontSize:11, fontWeight:500,
      background: s.bg, color: s.text,
    }}>
      {children}
    </span>
  );
};

export const Card = ({ children, style }) => (
  <div style={{
    background:'var(--surface)', border:'1px solid var(--border)',
    borderRadius:'var(--radius)', boxShadow:'var(--shadow)', ...style,
  }}>
    {children}
  </div>
);

export const CardHeader = ({ title, action }) => (
  <div style={{
    padding:'12px 18px', borderBottom:'1px solid var(--border)',
    display:'flex', alignItems:'center', justifyContent:'space-between',
  }}>
    <span style={{ fontWeight:500, fontSize:14 }}>{title}</span>
    {action}
  </div>
);

export const Btn = ({ children, variant='default', onClick, disabled, style }) => {
  const variants = {
    default: { background:'var(--surface)', border:'1px solid var(--border)', color:'var(--text)' },
    primary: { background:'var(--brand)', border:'1px solid var(--brand)', color:'#fff' },
    danger:  { background:'var(--red)', border:'1px solid var(--red)', color:'#fff' },
    ghost:   { background:'transparent', border:'1px solid transparent', color:'var(--muted)' },
  };
  const v = variants[variant] || variants.default;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      style={{
        display:'inline-flex', alignItems:'center', gap:6,
        padding:'6px 14px', borderRadius:'var(--radius)',
        fontWeight:500, transition:'opacity .15s',
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        ...v, ...style,
      }}
    >
      {children}
    </button>
  );
};

export const MetricCard = ({ label, value, sub, color }) => (
  <div style={{
    background:'var(--surface)', border:'1px solid var(--border)',
    borderRadius:'var(--radius)', padding:'14px 16px',
  }}>
    <div style={{ fontSize:11, color:'var(--muted)', marginBottom:4 }}>{label}</div>
    <div style={{ fontSize:24, fontWeight:600, color: color || 'var(--text)' }}>{value}</div>
    {sub && <div style={{ fontSize:11, color:'var(--faint)', marginTop:2 }}>{sub}</div>}
  </div>
);

export const Table = ({ headers, rows }) => (
  <div style={{ overflowX:'auto' }}>
    <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
      <thead>
        <tr>
          {headers.map(h => (
            <th key={h} style={{
              padding:'8px 18px', textAlign:'left',
              fontSize:11, fontWeight:500, color:'var(--muted)',
              background:'#fafaf9', borderBottom:'1px solid var(--border)',
            }}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, i) => (
          <tr key={i} style={{ borderBottom:'1px solid var(--border)' }}>
            {row.map((cell, j) => (
              <td key={j} style={{ padding:'10px 18px', verticalAlign:'middle' }}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </div>
);

export const Spinner = () => (
  <div style={{ display:'flex', justifyContent:'center', padding:40, color:'var(--muted)' }}>
    Loading…
  </div>
);

export const Empty = ({ message }) => (
  <div style={{ padding:40, textAlign:'center', color:'var(--faint)' }}>{message}</div>
);
