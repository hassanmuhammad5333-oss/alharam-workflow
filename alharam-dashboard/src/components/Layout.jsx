import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';

const NAV = [
  { label:'Stock',         path:'/stock',         icon:'📦' },
  { label:'Conversations', path:'/conversations',  icon:'💬' },
  { label:'Decisions',     path:'/decisions',      icon:'⚠️',  badge:'decisions' },
  { label:'Customers',     path:'/customers',      icon:'👥' },
  { label:'Rates',         path:'/rates',          icon:'₨'  },
  { label:'Market Sizes',  path:'/sizes',          icon:'📐' },
];

export default function Layout({ children, pendingDecisions = 0 }) {
  return (
    <div style={{ display:'flex', height:'100vh', overflow:'hidden' }}>
      {/* Sidebar */}
      <aside style={{
        width:220, flexShrink:0,
        background:'var(--surface)', borderRight:'1px solid var(--border)',
        display:'flex', flexDirection:'column',
      }}>
        <div style={{ padding:'18px 16px 14px', borderBottom:'1px solid var(--border)' }}>
          <div style={{ fontWeight:600, fontSize:15 }}>Al Haram Papers</div>
          <div style={{ fontSize:11, color:'var(--muted)', marginTop:2 }}>WhatsApp Workflow</div>
        </div>

        <nav style={{ padding:'10px 8px', flex:1 }}>
          {NAV.map(item => (
            <NavLink
              key={item.path}
              to={item.path}
              style={({ isActive }) => ({
                display:'flex', alignItems:'center', gap:8,
                padding:'8px 10px', borderRadius:6, marginBottom:2,
                color: isActive ? 'var(--brand)' : 'var(--muted)',
                background: isActive ? '#f0fdf8' : 'transparent',
                fontWeight: isActive ? 500 : 400,
                transition:'background .15s',
                textDecoration:'none',
              })}
            >
              <span style={{ fontSize:15 }}>{item.icon}</span>
              <span style={{ flex:1 }}>{item.label}</span>
              {item.badge === 'decisions' && pendingDecisions > 0 && (
                <span style={{
                  background:'var(--amber)', color:'#fff',
                  borderRadius:20, padding:'1px 7px', fontSize:10, fontWeight:600,
                }}>
                  {pendingDecisions}
                </span>
              )}
            </NavLink>
          ))}
        </nav>

        <div style={{ padding:'12px 16px', borderTop:'1px solid var(--border)', fontSize:11, color:'var(--faint)' }}>
          v1.0 · Al Haram Convertec
        </div>
      </aside>

      {/* Main content */}
      <main style={{ flex:1, overflowY:'auto', display:'flex', flexDirection:'column' }}>
        {children}
      </main>
    </div>
  );
}

export function PageHeader({ title, action }) {
  return (
    <div style={{
      padding:'14px 24px', background:'var(--surface)',
      borderBottom:'1px solid var(--border)',
      display:'flex', alignItems:'center', justifyContent:'space-between',
      flexShrink:0,
    }}>
      <h1 style={{ fontSize:16, fontWeight:600 }}>{title}</h1>
      {action}
    </div>
  );
}

export function PageBody({ children }) {
  return <div style={{ padding:24, flex:1 }}>{children}</div>;
}
