/**
 * Embedded admin dashboard — server-rendered HTML pages.
 * Uses Alpine.js for reactivity, Chart.js for data visualization.
 */

import { Hono } from "hono";

export const dashboardRoutes = new Hono();

/* ─── SVG Icons (Lucide-style, 20x20) ─── */

const ICONS = {
  dashboard: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>`,
  users: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>`,
  ticket: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"/><path d="M13 5v2"/><path d="M13 17v2"/><path d="M13 11v2"/></svg>`,
  shield: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/></svg>`,
  sun: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>`,
  moon: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
  logout: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>`,
  chevronLeft: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 18-6-6 6-6"/></svg>`,
  chevronRight: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m9 18 6-6-6-6"/></svg>`,
  copy: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/></svg>`,
  trendingUp: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="22 7 13.5 15.5 8.5 10.5 2 17"/><polyline points="16 7 22 7 22 13"/></svg>`,
  activity: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/></svg>`,
  check: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`,
  x: `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"/><path d="m6 6 12 12"/></svg>`,
  lock: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>`,
};

/* ─── CSS Design System ─── */

const STYLES = `
  :root {
    --bg: #fafafa;
    --bg-card: #ffffff;
    --bg-sidebar: #ffffff;
    --bg-hover: #f4f4f5;
    --bg-accent: #f4f4f5;
    --bg-muted: #f4f4f5;
    --border: #e4e4e7;
    --border-hover: #d4d4d8;
    --ring: rgba(9,9,11,0.08);
    --text: #09090b;
    --text-secondary: #3f3f46;
    --text-muted: #71717a;
    --text-placeholder: #a1a1aa;
    --primary: #18181b;
    --primary-fg: #fafafa;
    --destructive: #ef4444;
    --destructive-fg: #ffffff;
    --destructive-bg: #fef2f2;
    --destructive-border: #fecaca;
    --success: #22c55e;
    --success-fg: #ffffff;
    --success-bg: #f0fdf4;
    --success-border: #bbf7d0;
    --warning: #eab308;
    --warning-bg: #fefce8;
    --warning-border: #fef08a;
    --warning-fg: #854d0e;
    --chart-1: #2563eb;
    --chart-2: #7c3aed;
    --chart-3: #0891b2;
    --chart-4: #059669;
    --sidebar-width: 240px;
    --sidebar-collapsed: 64px;
    --radius: 0.5rem;
    --radius-sm: 0.375rem;
    --font-sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", sans-serif;
    --font-mono: "SF Mono", "Cascadia Code", "Fira Code", Monaco, Consolas, monospace;
    --shadow-sm: 0 1px 2px 0 rgba(0,0,0,0.05);
    --shadow: 0 1px 3px 0 rgba(0,0,0,0.1), 0 1px 2px -1px rgba(0,0,0,0.1);
    --transition: 150ms cubic-bezier(0.4, 0, 0.2, 1);
  }

  .dark {
    --bg: #09090b;
    --bg-card: #0a0a0c;
    --bg-sidebar: #0a0a0c;
    --bg-hover: #18181b;
    --bg-accent: #18181b;
    --bg-muted: #18181b;
    --border: #27272a;
    --border-hover: #3f3f46;
    --ring: rgba(250,250,250,0.08);
    --text: #fafafa;
    --text-secondary: #d4d4d8;
    --text-muted: #a1a1aa;
    --text-placeholder: #71717a;
    --primary: #fafafa;
    --primary-fg: #09090b;
    --destructive: #ef4444;
    --destructive-fg: #ffffff;
    --destructive-bg: #1c0a0a;
    --destructive-border: #5c1a1a;
    --success: #22c55e;
    --success-fg: #ffffff;
    --success-bg: #052e16;
    --success-border: #166534;
    --warning: #eab308;
    --warning-bg: #1a1500;
    --warning-border: #854d0e;
    --warning-fg: #fef08a;
    --chart-1: #3b82f6;
    --chart-2: #8b5cf6;
    --chart-3: #06b6d4;
    --chart-4: #10b981;
    --shadow-sm: 0 1px 2px 0 rgba(0,0,0,0.3);
    --shadow: 0 1px 3px 0 rgba(0,0,0,0.4), 0 1px 2px -1px rgba(0,0,0,0.3);
  }

  *, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
  html { font-size: 14px; }
  body {
    font-family: var(--font-sans);
    background: var(--bg);
    color: var(--text);
    line-height: 1.6;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

  /* ── Layout ── */
  .layout { display: flex; min-height: 100vh; }

  .sidebar {
    width: var(--sidebar-width);
    background: var(--bg-sidebar);
    border-right: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    position: fixed;
    top: 0;
    left: 0;
    bottom: 0;
    z-index: 40;
    transition: width var(--transition);
    overflow: hidden;
  }
  .sidebar.collapsed { width: var(--sidebar-collapsed); }

  .sidebar-brand {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 1.25rem 1rem;
    border-bottom: 1px solid var(--border);
    min-height: 57px;
  }
  .sidebar-brand-icon {
    width: 32px;
    height: 32px;
    background: var(--primary);
    color: var(--primary-fg);
    border-radius: var(--radius);
    display: flex;
    align-items: center;
    justify-content: center;
    font-weight: 700;
    font-size: 0.875rem;
    flex-shrink: 0;
  }
  .sidebar-brand-text {
    font-weight: 700;
    font-size: 0.9375rem;
    color: var(--text);
    white-space: nowrap;
    overflow: hidden;
  }
  .collapsed .sidebar-brand-text { opacity: 0; width: 0; }

  .sidebar-nav { flex: 1; padding: 0.75rem 0.5rem; display: flex; flex-direction: column; gap: 2px; }

  .sidebar-link {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.875rem;
    font-weight: 500;
    transition: all var(--transition);
    white-space: nowrap;
    overflow: hidden;
  }
  .sidebar-link:hover { color: var(--text); background: var(--bg-hover); }
  .sidebar-link.active { color: var(--text); background: var(--bg-accent); font-weight: 600; }
  .sidebar-link svg { flex-shrink: 0; }
  .collapsed .sidebar-link span { opacity: 0; width: 0; }

  .sidebar-footer {
    padding: 0.75rem 0.5rem;
    border-top: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .sidebar-toggle {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-card);
    color: var(--text-muted);
    cursor: pointer;
    position: absolute;
    right: -14px;
    top: 68px;
    z-index: 50;
    transition: all var(--transition);
  }
  .sidebar-toggle:hover { background: var(--bg-hover); color: var(--text); border-color: var(--border-hover); }

  .main {
    margin-left: var(--sidebar-width);
    flex: 1;
    transition: margin-left var(--transition);
    min-width: 0;
  }
  .sidebar.collapsed ~ .main { margin-left: var(--sidebar-collapsed); }

  .topbar {
    height: 57px;
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 0 1.5rem;
    background: var(--bg-card);
    position: sticky;
    top: 0;
    z-index: 30;
  }
  .topbar-title { font-weight: 600; font-size: 1rem; color: var(--text); }
  .topbar-actions { display: flex; align-items: center; gap: 0.5rem; }

  .theme-toggle {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-sm);
    border: 1px solid var(--border);
    background: var(--bg-card);
    color: var(--text-muted);
    cursor: pointer;
    transition: all var(--transition);
  }
  .theme-toggle:hover { background: var(--bg-hover); color: var(--text); border-color: var(--border-hover); }

  .content { padding: 1.5rem; max-width: 1200px; }

  /* ── Cards ── */
  .card {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1.5rem;
    margin-bottom: 1.5rem;
  }
  .card-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 1rem;
  }
  .card-title { font-size: 0.9375rem; font-weight: 600; color: var(--text); }
  .card-description { font-size: 0.8125rem; color: var(--text-muted); margin-top: 0.125rem; }

  .metric-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 1rem; margin-bottom: 1.5rem; }
  .metric-card {
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 1.25rem 1.5rem;
  }
  .metric-label { font-size: 0.8125rem; color: var(--text-muted); font-weight: 500; }
  .metric-value { font-size: 1.75rem; font-weight: 700; color: var(--text); margin-top: 0.25rem; letter-spacing: -0.025em; }
  .metric-trend { display: flex; align-items: center; gap: 0.25rem; font-size: 0.75rem; color: var(--success); margin-top: 0.25rem; }

  /* ── Tables ── */
  .table-wrapper { overflow-x: auto; }
  table { width: 100%; border-collapse: collapse; font-size: 0.875rem; }
  thead { background: var(--bg-muted); }
  th {
    text-align: left;
    padding: 0.625rem 1rem;
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-muted);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border-bottom: 1px solid var(--border);
    white-space: nowrap;
  }
  td {
    padding: 0.75rem 1rem;
    border-bottom: 1px solid var(--border);
    color: var(--text-secondary);
  }
  tr:last-child td { border-bottom: none; }
  tbody tr { transition: background var(--transition); }
  tbody tr:hover { background: var(--bg-hover); }

  /* ── Badges ── */
  .badge {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    padding: 0.125rem 0.625rem;
    border-radius: 9999px;
    font-size: 0.75rem;
    font-weight: 500;
    border: 1px solid transparent;
    line-height: 1.5;
  }
  .badge-approved, .badge-allow { background: var(--success-bg); color: #16a34a; border-color: var(--success-border); }
  .badge-pending { background: var(--warning-bg); color: var(--warning-fg); border-color: var(--warning-border); }
  .badge-suspended, .badge-deny { background: var(--destructive-bg); color: var(--destructive); border-color: var(--destructive-border); }
  .badge-error { background: var(--warning-bg); color: var(--warning-fg); border-color: var(--warning-border); }
  .dark .badge-approved, .dark .badge-allow { color: var(--success); }

  /* ── Buttons ── */
  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.375rem;
    padding: 0.5rem 0.875rem;
    border-radius: var(--radius-sm);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    transition: all var(--transition);
    border: 1px solid transparent;
    white-space: nowrap;
    font-family: var(--font-sans);
    line-height: 1.25;
  }
  .btn:disabled { opacity: 0.5; cursor: not-allowed; pointer-events: none; }
  .btn-primary { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }
  .btn-primary:hover { opacity: 0.9; }
  .btn-outline { background: var(--bg-card); color: var(--text); border-color: var(--border); }
  .btn-outline:hover { background: var(--bg-hover); border-color: var(--border-hover); }
  .btn-destructive { background: var(--destructive); color: var(--destructive-fg); border-color: var(--destructive); }
  .btn-destructive:hover { opacity: 0.9; }
  .btn-ghost { background: transparent; color: var(--text-muted); border: none; }
  .btn-ghost:hover { background: var(--bg-hover); color: var(--text); }
  .btn-success { background: var(--success); color: var(--success-fg); border-color: var(--success); }
  .btn-success:hover { opacity: 0.9; }
  .btn-sm { padding: 0.3rem 0.625rem; font-size: 0.75rem; }
  .btn-icon {
    width: 32px;
    height: 32px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  /* ── Forms ── */
  .input, input[type=text], input[type=password], input[type=number], select {
    height: 36px;
    padding: 0 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    font-size: 0.875rem;
    font-family: var(--font-sans);
    background: var(--bg-card);
    color: var(--text);
    transition: all var(--transition);
    outline: none;
  }
  .input:focus, input[type=text]:focus, input[type=password]:focus, input[type=number]:focus, select:focus {
    border-color: var(--border-hover);
    box-shadow: 0 0 0 3px var(--ring);
  }
  .input::placeholder, input::placeholder { color: var(--text-placeholder); }
  select { cursor: pointer; }
  label { font-size: 0.8125rem; font-weight: 500; color: var(--text); }

  .form-row { display: flex; gap: 0.75rem; align-items: center; flex-wrap: wrap; }
  .form-group { display: flex; flex-direction: column; gap: 0.375rem; }

  /* ── Utilities ── */
  .mono { font-family: var(--font-mono); font-size: 0.8125rem; }
  .text-muted { color: var(--text-muted); }
  .text-sm { font-size: 0.8125rem; }
  .empty-state {
    padding: 3rem 1.5rem;
    text-align: center;
    color: var(--text-muted);
    font-size: 0.875rem;
  }
  .truncate { max-width: 260px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

  .pagination { display: flex; gap: 0.25rem; margin-top: 1rem; justify-content: center; align-items: center; }
  .page-btn {
    min-width: 32px;
    height: 32px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: 1px solid var(--border);
    border-radius: var(--radius-sm);
    background: var(--bg-card);
    color: var(--text-muted);
    font-size: 0.8125rem;
    cursor: pointer;
    transition: all var(--transition);
    font-family: var(--font-sans);
  }
  .page-btn:hover { background: var(--bg-hover); color: var(--text); border-color: var(--border-hover); }
  .page-btn.active { background: var(--primary); color: var(--primary-fg); border-color: var(--primary); }

  /* ── Charts ── */
  .chart-container { position: relative; height: 260px; }

  /* ── Toasts ── */
  .toast-container {
    position: fixed;
    bottom: 1.5rem;
    right: 1.5rem;
    z-index: 100;
    display: flex;
    flex-direction: column-reverse;
    gap: 0.5rem;
    pointer-events: none;
  }
  .toast {
    pointer-events: auto;
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0.75rem 1rem;
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    box-shadow: var(--shadow);
    font-size: 0.8125rem;
    color: var(--text);
    min-width: 280px;
    max-width: 420px;
    animation: toast-in 200ms ease-out;
  }
  .toast-icon { flex-shrink: 0; }
  .toast-success .toast-icon { color: var(--success); }
  .toast-error .toast-icon { color: var(--destructive); }
  .toast-dismiss {
    margin-left: auto;
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 0.125rem;
    display: flex;
  }
  .toast-dismiss:hover { color: var(--text); }
  @keyframes toast-in {
    from { opacity: 0; transform: translateY(8px); }
    to { opacity: 1; transform: translateY(0); }
  }

  /* ── Login ── */
  .login-page {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--bg);
    padding: 1rem;
  }
  .login-card {
    width: 100%;
    max-width: 380px;
    background: var(--bg-card);
    border: 1px solid var(--border);
    border-radius: var(--radius);
    padding: 2rem;
  }
  .login-header { text-align: center; margin-bottom: 1.5rem; }
  .login-icon {
    width: 48px;
    height: 48px;
    margin: 0 auto 1rem;
    background: var(--bg-muted);
    border-radius: var(--radius);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
  }
  .login-title { font-size: 1.125rem; font-weight: 600; color: var(--text); }
  .login-subtitle { font-size: 0.8125rem; color: var(--text-muted); margin-top: 0.25rem; }
  .login-form { display: flex; flex-direction: column; gap: 1rem; }
  .login-form input { width: 100%; height: 40px; }
  .login-form .btn { width: 100%; height: 40px; }
  .login-error { color: var(--destructive); font-size: 0.8125rem; text-align: center; min-height: 1.25rem; }
  .login-footer { text-align: center; margin-top: 1rem; font-size: 0.75rem; color: var(--text-placeholder); }
`;

/* ─── Alpine.js helpers & toast system ─── */

const ALPINE_HELPERS = `
  function apiFetch(path, opts = {}) {
    return fetch(path, {
      ...opts,
      headers: { 'Content-Type': 'application/json', ...(opts.headers || {}) },
      credentials: 'same-origin',
    }).then(async (r) => {
      if (r.status === 401) { location.href = '/_admin/'; return {}; }
      return r.json();
    });
  }

  async function checkAuth() {
    const res = await fetch('/_admin/session', { credentials: 'same-origin' });
    if (!res.ok) location.href = '/_admin/';
  }

  function formatDate(ts) {
    if (!ts) return '-';
    return new Date(Number(ts)).toLocaleString(undefined, {
      year: 'numeric', month: 'short', day: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  }

  function formatNumber(n) {
    if (n == null) return '-';
    return Number(n).toLocaleString();
  }

  function initTheme() {
    const stored = localStorage.getItem('theme');
    if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
      document.documentElement.classList.add('dark');
      return true;
    }
    return false;
  }

  document.addEventListener('alpine:init', () => {
    Alpine.store('toast', {
      items: [],
      _id: 0,
      show(message, type = 'success') {
        const id = ++this._id;
        this.items.push({ id, message, type });
        setTimeout(() => this.dismiss(id), 4000);
      },
      dismiss(id) {
        this.items = this.items.filter(t => t.id !== id);
      }
    });
  });
`;

/* ─── Layout renderer ─── */

function renderLayout(title: string, activePage: string, bodyContent: string): string {
  const navItems = [
    { id: "dashboard", label: "Dashboard", href: "/_admin/dashboard", icon: ICONS.dashboard },
    { id: "tenants", label: "Tenants", href: "/_admin/tenants", icon: ICONS.users },
    { id: "quotas", label: "Quotas", href: "/_admin/quotas", icon: ICONS.activity },
    { id: "invite-codes", label: "Invite Codes", href: "/_admin/invite-codes", icon: ICONS.ticket },
    { id: "audit", label: "Audit Log", href: "/_admin/audit", icon: ICONS.shield },
  ];

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title} - ClawGate Admin</title>
  <style>${STYLES}</style>
  <script defer src="https://cdn.jsdelivr.net/npm/alpinejs@3/dist/cdn.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/chart.js@4/dist/chart.umd.min.js"></script>
  <script>${ALPINE_HELPERS}</script>
</head>
<body x-data="{ sidebarOpen: localStorage.getItem('sidebar') !== 'collapsed', dark: initTheme() }">

  <div class="layout">
    <!-- Sidebar -->
    <aside class="sidebar" :class="{ 'collapsed': !sidebarOpen }">
      <div class="sidebar-brand">
        <div class="sidebar-brand-icon">PC</div>
        <span class="sidebar-brand-text">ClawGate</span>
      </div>
      <button class="sidebar-toggle"
        @click="sidebarOpen = !sidebarOpen; localStorage.setItem('sidebar', sidebarOpen ? 'open' : 'collapsed')"
        :title="sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'">
        <span x-show="sidebarOpen">${ICONS.chevronLeft}</span>
        <span x-show="!sidebarOpen">${ICONS.chevronRight}</span>
      </button>

      <nav class="sidebar-nav">
        ${navItems
          .map(
            (item) => `
          <a href="${item.href}" class="sidebar-link ${activePage === item.id ? "active" : ""}">
            ${item.icon}<span>${item.label}</span>
          </a>
        `,
          )
          .join("")}
      </nav>

      <div class="sidebar-footer">
        <a href="#" class="sidebar-link"
          @click.prevent="fetch('/_admin/logout',{method:'POST',credentials:'same-origin'}).then(()=>location.href='/_admin/')">
          ${ICONS.logout}<span>Logout</span>
        </a>
      </div>
    </aside>

    <!-- Main -->
    <div class="main" :style="{ marginLeft: sidebarOpen ? 'var(--sidebar-width)' : 'var(--sidebar-collapsed)' }">
      <header class="topbar">
        <h1 class="topbar-title">${title}</h1>
        <div class="topbar-actions">
          <button class="theme-toggle"
            @click="dark = !dark; document.documentElement.classList.toggle('dark'); localStorage.setItem('theme', dark ? 'dark' : 'light')"
            :title="dark ? 'Switch to light mode' : 'Switch to dark mode'">
            <span x-show="!dark">${ICONS.moon}</span>
            <span x-show="dark">${ICONS.sun}</span>
          </button>
        </div>
      </header>

      <div class="content">
        ${bodyContent}
      </div>
    </div>
  </div>

  <!-- Toasts -->
  <div class="toast-container" x-data>
    <template x-for="t in $store.toast.items" :key="t.id">
      <div class="toast" :class="'toast-' + t.type">
        <span class="toast-icon">
          <template x-if="t.type === 'success'">${ICONS.check}</template>
          <template x-if="t.type === 'error'">${ICONS.x}</template>
        </span>
        <span x-text="t.message"></span>
        <button class="toast-dismiss" @click="$store.toast.dismiss(t.id)">${ICONS.x}</button>
      </div>
    </template>
  </div>

  <script>checkAuth();</script>
</body>
</html>`;
}

/* ═══════════════════════════════════════════════
   Pages
   ═══════════════════════════════════════════════ */

// ── Login ──
dashboardRoutes.get("/_admin/", (c) => {
  return c.html(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Login - ClawGate Admin</title>
  <style>${STYLES}</style>
  <script defer src="https://cdn.jsdelivr.net/npm/alpinejs@3/dist/cdn.min.js"></script>
  <script>
    function initTheme() {
      const stored = localStorage.getItem('theme');
      if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
        document.documentElement.classList.add('dark');
      }
    }
    initTheme();

    fetch('/_admin/session', { credentials: 'same-origin' })
      .then((r) => { if (r.ok) location.href = '/_admin/dashboard'; });
  </script>
</head>
<body>
  <div class="login-page" x-data="{ key: '', error: '', loading: false }">
    <div class="login-card">
      <div class="login-header">
        <div class="login-icon">${ICONS.lock}</div>
        <div class="login-title">ClawGate Admin</div>
        <div class="login-subtitle">Enter your admin API key to continue</div>
      </div>
      <div class="login-form">
        <div class="form-group">
          <label for="key">API Key</label>
          <input type="password" id="key" placeholder="sk-admin-..." x-model="key"
            @keydown.enter="$refs.loginBtn.click()">
        </div>
        <button class="btn btn-primary" x-ref="loginBtn" :disabled="loading || !key.trim()"
          @click="
            loading = true; error = '';
            fetch('/_admin/session', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              credentials: 'same-origin',
              body: JSON.stringify({ apiKey: key.trim() }),
            }).then(r => {
              if (!r.ok) throw new Error('Invalid key');
              location.href = '/_admin/dashboard';
            }).catch(() => {
              error = 'Invalid API key. Please try again.';
              loading = false;
            })
          ">
          <span x-show="!loading">Sign in</span>
          <span x-show="loading">Signing in...</span>
        </button>
        <div class="login-error" x-text="error"></div>
      </div>
      <div class="login-footer">Secured admin access</div>
    </div>
  </div>
</body>
</html>`);
});

// ── Dashboard ──
dashboardRoutes.get("/_admin/dashboard", (c) => {
  return c.html(
    renderLayout(
      "Dashboard",
      "dashboard",
      `
    <div x-data="{
      metrics: {},
      userUsage: [],
      recentEvents: [],
      loading: true,
      async init() {
        const [m, usage, audit] = await Promise.all([
          apiFetch('/api/v1/admin/metrics'),
          apiFetch('/api/v1/admin/usage/by-user'),
          apiFetch('/api/v1/admin/audit?limit=5&offset=0')
        ]);
        this.metrics = m;
        this.userUsage = usage.users || [];
        this.recentEvents = audit.events || [];
        this.loading = false;
        this.$nextTick(() => this.renderCharts());
      },
      formatCost(cents) {
        if (cents == null || cents === 0) return '$0.00';
        if (cents < 1) return '$' + (cents / 100).toFixed(4);
        return '$' + (cents / 100).toFixed(2);
      },
      formatTokens(n) {
        if (n == null) return '-';
        if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (n >= 1000) return (n / 1000).toFixed(1) + 'K';
        return String(n);
      },
      channelBadge(ch) {
        if (ch === 'slack') return 'Slack';
        if (ch === 'telegram') return 'Telegram';
        if (ch === 'whatsapp') return 'WhatsApp';
        return ch;
      },
      renderCharts() {
        const isDark = document.documentElement.classList.contains('dark');
        const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
        const textColor = isDark ? '#a1a1aa' : '#71717a';

        // Token usage chart
        const tokenEl = document.getElementById('tokenChart');
        if (tokenEl) {
          const daily = this.metrics.daily_usage || [];
          new Chart(tokenEl.getContext('2d'), {
            type: 'bar',
            data: {
              labels: daily.length ? daily.map(d => d.label) : ['No data'],
              datasets: [{
                label: 'Tokens',
                data: daily.length ? daily.map(d => d.tokens) : [0],
                backgroundColor: isDark ? 'rgba(59,130,246,0.6)' : 'rgba(37,99,235,0.7)',
                borderRadius: 4,
                borderSkipped: false,
                barPercentage: 0.6,
              }]
            },
            options: {
              responsive: true, maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: {
                x: { grid: { display: false }, ticks: { color: textColor, font: { size: 11 } } },
                y: { grid: { color: gridColor }, ticks: { color: textColor, font: { size: 11 }, callback: v => v >= 1000 ? (v/1000)+'K' : v }, border: { display: false } }
              }
            }
          });
        }

        // Cost chart
        const costEl = document.getElementById('costChart');
        if (costEl) {
          const daily = this.metrics.daily_cost || [];
          new Chart(costEl.getContext('2d'), {
            type: 'line',
            data: {
              labels: daily.length ? daily.map(d => d.label) : ['No data'],
              datasets: [{
                label: 'Cost ($)',
                data: daily.length ? daily.map(d => d.cost_cents / 100) : [0],
                borderColor: isDark ? '#22c55e' : '#16a34a',
                backgroundColor: isDark ? 'rgba(34,197,94,0.1)' : 'rgba(22,163,74,0.1)',
                fill: true,
                tension: 0.3,
                pointRadius: 4,
                pointBackgroundColor: isDark ? '#22c55e' : '#16a34a',
              }]
            },
            options: {
              responsive: true, maintainAspectRatio: false,
              plugins: { legend: { display: false } },
              scales: {
                x: { grid: { display: false }, ticks: { color: textColor, font: { size: 11 } } },
                y: { grid: { color: gridColor }, ticks: { color: textColor, font: { size: 11 }, callback: v => '$'+v.toFixed(2) }, border: { display: false } }
              }
            }
          });
        }
      }
    }">

      <!-- Metric Cards -->
      <div class="metric-grid">
        <div class="metric-card">
          <div class="metric-label">Total Tenants</div>
          <div class="metric-value" x-text="formatNumber(metrics.tenants)"></div>
          <div class="metric-trend">${ICONS.users} <span class="text-sm">Registered users</span></div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Total Cost</div>
          <div class="metric-value" x-text="formatCost(metrics.total_cost_cents)"></div>
          <div class="metric-trend">${ICONS.trendingUp} <span class="text-sm">Cumulative spend</span></div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Tokens Used</div>
          <div class="metric-value" x-text="formatTokens(metrics.total_tokens_used)"></div>
          <div class="metric-trend">${ICONS.activity} <span class="text-sm">Across all tenants</span></div>
        </div>
        <div class="metric-card">
          <div class="metric-label">Audit Events</div>
          <div class="metric-value" x-text="formatNumber(metrics.audit_events)"></div>
          <div class="metric-trend">${ICONS.shield} <span class="text-sm">Total logged</span></div>
        </div>
      </div>

      <!-- Charts Row -->
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:1rem;margin-bottom:1.5rem">
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Token Usage (7 days)</div>
              <div class="card-description">Daily token consumption</div>
            </div>
          </div>
          <div class="chart-container"><canvas id="tokenChart"></canvas></div>
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <div class="card-title">Cost (7 days)</div>
              <div class="card-description">Daily spend in USD</div>
            </div>
          </div>
          <div class="chart-container"><canvas id="costChart"></canvas></div>
        </div>
      </div>

      <!-- Per-User Usage Table -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Usage by User</div>
            <div class="card-description">Sorted by cost (highest first)</div>
          </div>
        </div>
        <template x-if="userUsage.length === 0 && !loading">
          <div class="empty-state">No usage data</div>
        </template>
        <template x-if="userUsage.length > 0">
          <div class="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>Channels</th>
                  <th>Status</th>
                  <th style="text-align:right">Tokens</th>
                  <th style="text-align:right">Cost</th>
                  <th>Last Active</th>
                </tr>
              </thead>
              <tbody>
                <template x-for="u in userUsage" :key="u.id">
                  <tr>
                    <td>
                      <div style="display:flex;flex-direction:column;gap:0.125rem">
                        <span style="font-weight:500" x-text="u.display_name || u.id"></span>
                        <span x-show="u.display_name" class="mono text-muted" style="font-size:0.7rem" x-text="u.id"></span>
                      </div>
                    </td>
                    <td>
                      <div style="display:flex;gap:0.25rem;flex-wrap:wrap">
                        <template x-for="ch in u.channels" :key="ch">
                          <span class="badge badge-approved" style="font-size:0.7rem;text-transform:capitalize" x-text="channelBadge(ch)"></span>
                        </template>
                        <span x-show="!u.channels || u.channels.length === 0" class="text-muted text-sm">-</span>
                      </div>
                    </td>
                    <td>
                      <span class="badge"
                        :class="{
                          'badge-approved': u.status === 'approved',
                          'badge-pending': u.status === 'pending',
                          'badge-suspended': u.status === 'suspended'
                        }"
                        x-text="u.status"></span>
                    </td>
                    <td style="text-align:right;font-variant-numeric:tabular-nums" x-text="formatNumber(u.total_tokens)"></td>
                    <td style="text-align:right;font-variant-numeric:tabular-nums;font-weight:500" x-text="formatCost(u.total_cost_cents)"></td>
                    <td class="text-muted text-sm" x-text="u.last_active_at ? formatDate(u.last_active_at) : '-'"></td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </template>
      </div>

      <!-- Recent Activity -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Recent Activity</div>
            <div class="card-description">Latest audit events</div>
          </div>
          <a href="/_admin/audit" class="btn btn-outline btn-sm">View all</a>
        </div>
        <template x-if="recentEvents.length === 0 && !loading">
          <div class="empty-state">No recent activity</div>
        </template>
        <template x-if="recentEvents.length > 0">
          <div class="table-wrapper">
            <table>
              <thead><tr><th>Time</th><th>Tenant</th><th>Action</th><th>Outcome</th></tr></thead>
              <tbody>
                <template x-for="e in recentEvents" :key="e.id">
                  <tr>
                    <td class="text-muted text-sm" x-text="formatDate(e.created_at)"></td>
                    <td class="mono" x-text="e.tenant_id || '-'"></td>
                    <td x-text="e.action || '-'"></td>
                    <td>
                      <span class="badge"
                        :class="{
                          'badge-allow': e.outcome === 'allow',
                          'badge-deny': e.outcome === 'deny',
                          'badge-error': e.outcome === 'error'
                        }"
                        x-text="e.outcome || '-'"></span>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </template>
      </div>

    </div>
  `,
    ),
  );
});

// ── Tenants ──
dashboardRoutes.get("/_admin/tenants", (c) => {
  return c.html(
    renderLayout(
      "Tenants",
      "tenants",
      `
    <div x-data="{
      users: [],
      total: 0,
      page: 0,
      perPage: 25,
      loading: true,
      async init() { await this.load(); },
      async load() {
        this.loading = true;
        const d = await apiFetch('/api/v1/admin/tenants?limit=' + this.perPage + '&offset=' + (this.page * this.perPage));
        this.users = d.users || [];
        this.total = d.total || 0;
        this.loading = false;
      },
      get totalPages() { return Math.ceil(this.total / this.perPage); },
      get pageNumbers() {
        const pages = [];
        const tp = this.totalPages;
        const max = Math.min(tp, 10);
        let start = Math.max(0, this.page - 4);
        if (start + max > tp) start = Math.max(0, tp - max);
        for (let i = start; i < start + max; i++) pages.push(i);
        return pages;
      },
      async doAction(id, action) {
        await apiFetch('/api/v1/admin/tenants/' + id + '/' + action, { method: 'POST' });
        Alpine.store('toast').show(
          action === 'approve' ? 'Tenant approved successfully' : 'Tenant suspended',
          action === 'approve' ? 'success' : 'error'
        );
        await this.load();
      }
    }">

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">All Tenants</div>
            <div class="card-description" x-text="total + ' total tenant' + (total !== 1 ? 's' : '')"></div>
          </div>
        </div>

        <template x-if="users.length === 0 && !loading">
          <div class="empty-state">No tenants found</div>
        </template>

        <template x-if="users.length > 0">
          <div class="table-wrapper">
            <table>
              <thead>
                <tr><th>Tenant ID</th><th>Status</th><th>Created</th><th style="text-align:right">Actions</th></tr>
              </thead>
              <tbody>
                <template x-for="u in users" :key="u.id">
                  <tr>
                    <td class="mono" x-text="u.id || '-'"></td>
                    <td>
                      <span class="badge"
                        :class="{
                          'badge-approved': u.status === 'approved',
                          'badge-pending': u.status === 'pending',
                          'badge-suspended': u.status === 'suspended'
                        }"
                        x-text="u.status || '-'"></span>
                    </td>
                    <td class="text-muted text-sm" x-text="formatDate(u.created_at)"></td>
                    <td style="text-align:right">
                      <template x-if="u.status !== 'approved'">
                        <button class="btn btn-success btn-sm" @click="doAction(u.id, 'approve')">
                          ${ICONS.check} Approve
                        </button>
                      </template>
                      <template x-if="u.status !== 'suspended'">
                        <button class="btn btn-destructive btn-sm" style="margin-left:0.375rem"
                          @click="if(confirm('Suspend tenant ' + u.id + '?')) doAction(u.id, 'suspend')">
                          ${ICONS.x} Suspend
                        </button>
                      </template>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </template>

        <template x-if="totalPages > 1">
          <div class="pagination">
            <button class="page-btn" :disabled="page === 0" @click="page--; load()">${ICONS.chevronLeft}</button>
            <template x-for="p in pageNumbers" :key="p">
              <button class="page-btn" :class="{ 'active': p === page }"
                @click="page = p; load()" x-text="p + 1"></button>
            </template>
            <button class="page-btn" :disabled="page >= totalPages - 1" @click="page++; load()">${ICONS.chevronRight}</button>
          </div>
        </template>
      </div>

    </div>
  `,
    ),
  );
});

// ── Quotas ──
dashboardRoutes.get("/_admin/quotas", (c) => {
  return c.html(
    renderLayout(
      "Quotas",
      "quotas",
      `
    <div x-data="{
      users: [],
      loading: true,
      selectedUserIds: [],
      bulkDollars: 20,
      bulkSaving: false,
      async init() { await this.load(); },
      async load() {
        this.loading = true;
        const d = await apiFetch('/api/v1/admin/quotas');
        this.users = (d.users || []).map((u) => ({
          ...u,
          limit_dollars: Number(((u.max_cost_per_month_cents || 0) / 100).toFixed(2)),
          saving: false,
        }));
        this.loading = false;
      },
      formatCost(cents) {
        return '$' + ((Number(cents || 0)) / 100).toFixed(2);
      },
      usagePct(user) {
        const max = Number(user.max_cost_per_month_cents || 0);
        if (max <= 0) return '0%';
        const used = Number(user.cost_this_month_cents || 0);
        return Math.min(999, Math.round((used / max) * 100)) + '%';
      },
      toggleAll(event) {
        if (event.target.checked) {
          this.selectedUserIds = this.users.map((u) => u.user_id);
        } else {
          this.selectedUserIds = [];
        }
      },
      toggleUser(userId, event) {
        const checked = event.target.checked;
        if (checked) {
          if (!this.selectedUserIds.includes(userId)) this.selectedUserIds.push(userId);
          return;
        }
        this.selectedUserIds = this.selectedUserIds.filter((id) => id !== userId);
      },
      async saveUser(user) {
        const nextLimit = Number(user.limit_dollars);
        if (!Number.isFinite(nextLimit) || nextLimit <= 0) {
          Alpine.store('toast').show('Enter a valid dollar amount', 'error');
          return;
        }
        user.saving = true;
        const res = await apiFetch('/api/v1/admin/quotas/' + user.user_id, {
          method: 'PUT',
          body: JSON.stringify({ max_cost_per_month_dollars: nextLimit })
        });
        user.saving = false;
        if (res.error) {
          Alpine.store('toast').show(res.error, 'error');
          return;
        }
        Alpine.store('toast').show('Quota updated', 'success');
        await this.load();
      },
      async saveBulk() {
        const nextLimit = Number(this.bulkDollars);
        if (!Number.isFinite(nextLimit) || nextLimit <= 0) {
          Alpine.store('toast').show('Enter a valid dollar amount', 'error');
          return;
        }
        if (this.selectedUserIds.length === 0) {
          Alpine.store('toast').show('Select at least one user', 'error');
          return;
        }
        this.bulkSaving = true;
        const res = await apiFetch('/api/v1/admin/quotas/bulk', {
          method: 'PUT',
          body: JSON.stringify({
            user_ids: this.selectedUserIds,
            max_cost_per_month_dollars: nextLimit,
          })
        });
        this.bulkSaving = false;
        if (res.error) {
          Alpine.store('toast').show(res.error, 'error');
          return;
        }
        Alpine.store('toast').show('Bulk quotas updated', 'success');
        this.selectedUserIds = [];
        await this.load();
      }
    }">
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Bulk Update</div>
            <div class="card-description">Set monthly cost limits in dollars for selected users</div>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label>Selected users</label>
            <input type="text" :value="selectedUserIds.length + ' selected'" readonly style="width:120px">
          </div>
          <div class="form-group">
            <label>New monthly limit ($)</label>
            <input type="number" min="0.01" step="0.01" x-model.number="bulkDollars" style="width:140px">
          </div>
          <button class="btn btn-primary" style="align-self:flex-end"
            :disabled="bulkSaving || selectedUserIds.length === 0"
            @click="saveBulk()">
            <span x-show="!bulkSaving">Apply to selected</span>
            <span x-show="bulkSaving">Applying...</span>
          </button>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">User Quotas</div>
            <div class="card-description">Default monthly limit is $20.00 for users without an override</div>
          </div>
        </div>
        <template x-if="users.length === 0 && !loading">
          <div class="empty-state">No users found</div>
        </template>
        <template x-if="users.length > 0">
          <div class="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th style="width:32px">
                    <input type="checkbox" @change="toggleAll($event)" :checked="selectedUserIds.length === users.length && users.length > 0">
                  </th>
                  <th>User</th>
                  <th>Channels</th>
                  <th>Status</th>
                  <th style="text-align:right">Used This Month</th>
                  <th style="text-align:right">Monthly Limit</th>
                  <th style="text-align:right">Usage</th>
                  <th style="text-align:right">Action</th>
                </tr>
              </thead>
              <tbody>
                <template x-for="u in users" :key="u.user_id">
                  <tr>
                    <td>
                      <input type="checkbox"
                        :checked="selectedUserIds.includes(u.user_id)"
                        @change="toggleUser(u.user_id, $event)">
                    </td>
                    <td>
                      <div style="display:flex;flex-direction:column;gap:0.125rem">
                        <span style="font-weight:500" x-text="u.display_name || u.user_id"></span>
                        <span x-show="u.display_name" class="mono text-muted" style="font-size:0.7rem" x-text="u.user_id"></span>
                      </div>
                    </td>
                    <td>
                      <div style="display:flex;gap:0.25rem;flex-wrap:wrap">
                        <template x-for="ch in u.channels" :key="ch">
                          <span class="badge badge-approved" style="font-size:0.7rem;text-transform:capitalize" x-text="ch"></span>
                        </template>
                        <span x-show="!u.channels || u.channels.length === 0" class="text-muted text-sm">-</span>
                      </div>
                    </td>
                    <td>
                      <span class="badge"
                        :class="{
                          'badge-approved': u.status === 'approved',
                          'badge-pending': u.status === 'pending',
                          'badge-suspended': u.status === 'suspended'
                        }"
                        x-text="u.status"></span>
                    </td>
                    <td style="text-align:right;font-variant-numeric:tabular-nums" x-text="formatCost(u.cost_this_month_cents)"></td>
                    <td style="text-align:right">
                      <input type="number" min="0.01" step="0.01" x-model.number="u.limit_dollars" style="width:96px;text-align:right">
                    </td>
                    <td style="text-align:right" x-text="usagePct(u)"></td>
                    <td style="text-align:right">
                      <button class="btn btn-outline btn-sm"
                        :disabled="u.saving"
                        @click="saveUser(u)">
                        <span x-show="!u.saving">Save</span>
                        <span x-show="u.saving">Saving...</span>
                      </button>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </template>
      </div>
    </div>
  `,
    ),
  );
});

// ── Invite Codes ──
dashboardRoutes.get("/_admin/invite-codes", (c) => {
  return c.html(
    renderLayout(
      "Invite Codes",
      "invite-codes",
      `
    <div x-data="{
      codes: [],
      maxUses: 10,
      loading: true,
      creating: false,
      async init() { await this.loadCodes(); },
      async loadCodes() {
        this.loading = true;
        const d = await apiFetch('/api/v1/admin/invite-codes');
        this.codes = d.codes || [];
        this.loading = false;
      },
      async createCode() {
        this.creating = true;
        const result = await apiFetch('/api/v1/admin/invite-codes', {
          method: 'POST',
          body: JSON.stringify({ max_uses: this.maxUses })
        });
        Alpine.store('toast').show('Invite code created: ' + result.code, 'success');
        this.creating = false;
        await this.loadCodes();
      },
      async revokeCode(code) {
        if (!confirm('Revoke invite code ' + code + '?')) return;
        await apiFetch('/api/v1/admin/invite-codes/' + code, { method: 'DELETE' });
        Alpine.store('toast').show('Invite code revoked', 'error');
        await this.loadCodes();
      },
      copyCode(code) {
        navigator.clipboard.writeText(code).then(() => {
          Alpine.store('toast').show('Code copied to clipboard', 'success');
        });
      }
    }">

      <!-- Create Code -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Create Invite Code</div>
            <div class="card-description">Generate a new code for user registration</div>
          </div>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label for="max-uses">Max uses</label>
            <input type="number" id="max-uses" x-model.number="maxUses" min="1" style="width:100px">
          </div>
          <button class="btn btn-primary" @click="createCode()" :disabled="creating"
            style="align-self:flex-end">
            <span x-show="!creating">Create Code</span>
            <span x-show="creating">Creating...</span>
          </button>
        </div>
      </div>

      <!-- Codes Table -->
      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Active Codes</div>
            <div class="card-description" x-text="codes.length + ' code' + (codes.length !== 1 ? 's' : '')"></div>
          </div>
        </div>

        <template x-if="codes.length === 0 && !loading">
          <div class="empty-state">No invite codes yet</div>
        </template>

        <template x-if="codes.length > 0">
          <div class="table-wrapper">
            <table>
              <thead>
                <tr><th>Code</th><th>Uses</th><th>Max Uses</th><th>Expires</th><th>Created</th><th style="text-align:right">Actions</th></tr>
              </thead>
              <tbody>
                <template x-for="code in codes" :key="code.code">
                  <tr>
                    <td>
                      <div style="display:flex;align-items:center;gap:0.5rem">
                        <span class="mono" x-text="code.code || '-'"></span>
                        <button class="btn btn-ghost btn-icon btn-sm" @click="copyCode(code.code)"
                          title="Copy code">${ICONS.copy}</button>
                      </div>
                    </td>
                    <td x-text="code.uses ?? 0"></td>
                    <td x-text="code.max_uses ?? 0"></td>
                    <td class="text-muted text-sm" x-text="code.expires_at ? formatDate(code.expires_at) : 'Never'"></td>
                    <td class="text-muted text-sm" x-text="formatDate(code.created_at)"></td>
                    <td style="text-align:right">
                      <button class="btn btn-destructive btn-sm" @click="revokeCode(code.code)">Revoke</button>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </template>
      </div>

    </div>
  `,
    ),
  );
});

// ── Audit Log ──
dashboardRoutes.get("/_admin/audit", (c) => {
  return c.html(
    renderLayout(
      "Audit Log",
      "audit",
      `
    <div x-data="{
      events: [],
      total: 0,
      page: 0,
      perPage: 30,
      loading: true,
      filters: { tenant_id: '', action: '', outcome: '' },
      async init() { await this.loadAudit(); },
      async loadAudit() {
        this.loading = true;
        const params = new URLSearchParams({ limit: this.perPage, offset: this.page * this.perPage });
        if (this.filters.tenant_id) params.set('tenant_id', this.filters.tenant_id);
        if (this.filters.action) params.set('action', this.filters.action);
        if (this.filters.outcome) params.set('outcome', this.filters.outcome);
        const d = await apiFetch('/api/v1/admin/audit?' + params.toString());
        this.events = d.events || [];
        this.total = d.total || 0;
        this.loading = false;
      },
      applyFilters() { this.page = 0; this.loadAudit(); },
      clearFilters() {
        this.filters = { tenant_id: '', action: '', outcome: '' };
        this.page = 0;
        this.loadAudit();
      },
      get totalPages() { return Math.ceil(this.total / this.perPage); },
      get pageNumbers() {
        const pages = [];
        const tp = this.totalPages;
        const max = Math.min(tp, 10);
        let start = Math.max(0, this.page - 4);
        if (start + max > tp) start = Math.max(0, tp - max);
        for (let i = start; i < start + max; i++) pages.push(i);
        return pages;
      }
    }">

      <div class="card">
        <div class="card-header">
          <div>
            <div class="card-title">Audit Events</div>
            <div class="card-description" x-text="total + ' total event' + (total !== 1 ? 's' : '')"></div>
          </div>
        </div>

        <!-- Filters -->
        <div class="form-row" style="margin-bottom:1rem">
          <div class="form-group">
            <label>Tenant ID</label>
            <input type="text" x-model="filters.tenant_id" placeholder="Filter by tenant..." style="width:180px">
          </div>
          <div class="form-group">
            <label>Action</label>
            <input type="text" x-model="filters.action" placeholder="Filter by action..." style="width:180px">
          </div>
          <div class="form-group">
            <label>Outcome</label>
            <select x-model="filters.outcome" style="width:140px">
              <option value="">All</option>
              <option value="allow">Allow</option>
              <option value="deny">Deny</option>
              <option value="error">Error</option>
            </select>
          </div>
          <div style="display:flex;gap:0.5rem;align-self:flex-end">
            <button class="btn btn-primary" @click="applyFilters()">Filter</button>
            <button class="btn btn-outline" @click="clearFilters()">Clear</button>
          </div>
        </div>

        <template x-if="events.length === 0 && !loading">
          <div class="empty-state">No audit events found</div>
        </template>

        <template x-if="events.length > 0">
          <div class="table-wrapper">
            <table>
              <thead>
                <tr><th>Time</th><th>Tenant</th><th>Action</th><th>Resource</th><th>Outcome</th><th>Detail</th></tr>
              </thead>
              <tbody>
                <template x-for="e in events" :key="e.id">
                  <tr>
                    <td class="text-muted text-sm" x-text="formatDate(e.created_at)"></td>
                    <td class="mono" x-text="e.tenant_id || '-'"></td>
                    <td x-text="e.action || '-'"></td>
                    <td x-text="e.resource || '-'"></td>
                    <td>
                      <span class="badge"
                        :class="{
                          'badge-allow': e.outcome === 'allow',
                          'badge-deny': e.outcome === 'deny',
                          'badge-error': e.outcome === 'error'
                        }"
                        x-text="e.outcome || '-'"></span>
                    </td>
                    <td>
                      <span class="truncate" style="display:block" x-text="e.detail || '-'" :title="e.detail || ''"></span>
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </template>

        <template x-if="totalPages > 1">
          <div class="pagination">
            <button class="page-btn" :disabled="page === 0" @click="page--; loadAudit()">${ICONS.chevronLeft}</button>
            <template x-for="p in pageNumbers" :key="p">
              <button class="page-btn" :class="{ 'active': p === page }"
                @click="page = p; loadAudit()" x-text="p + 1"></button>
            </template>
            <button class="page-btn" :disabled="page >= totalPages - 1" @click="page++; loadAudit()">${ICONS.chevronRight}</button>
          </div>
        </template>
      </div>

    </div>
  `,
    ),
  );
});
