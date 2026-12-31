import { useState, useEffect } from 'react';
import Sidebar from '../components/Sidebar';
import RevenueChart from '../components/RevenueChart';
import { apiFetch } from '../utils/api';

const money = (n) => n.toLocaleString('vi-VN') + ' ₫';
const periods = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly' };

export default function Reports() {
  const [branch, setBranch] = useState(false);
  const [period, setPeriod] = useState('daily');
  const [rows, setRows] = useState([]);
  const [state, setState] = useState('Loading…');
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await apiFetch('/sales' + (branch ? '/by-branch' : '') + '?period=' + period, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const list = await response.json();
        if (!controller.signal.aborted) {
          setRows(list);
          setState(list.length ? '' : 'No sales in this period.');
        }
      } catch {
        if (!controller.signal.aborted) setState('Could not load sales. Try another period or reload.');
      }
    }
    load();
    return () => controller.abort();
  }, [branch, period]);
  const revenue = rows.reduce((sum, r) => sum + r.revenue, 0);
  const orders = rows.reduce((sum, r) => sum + r.order_count, 0);
  const stats = [
    ['Total revenue', money(revenue)],
    ['Orders', orders],
    branch
      ? ['Branches with sales', rows.length]
      : ['Average order value', money(orders ? Math.round(revenue / orders) : 0)],
  ];
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-content">
        <div className="topbar">
          <div>
            <h1>Reports</h1>
            <p>{{ daily: 'Last 7 days', weekly: 'Last 4 weeks', monthly: 'Last 3 months' }[period]}</p>
          </div>
          <div className="period-toggle">
            {Object.entries(periods).map(([id, label]) => (
              <button
                key={id}
                aria-pressed={period === id}
                onClick={() => {
                  if (period !== id) {
                    setState('Loading…');
                    setPeriod(id);
                  }
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="section-tabs">
          {['Overview', 'By Branch'].map((label, i) => (
            <button
              key={label}
              aria-pressed={branch === Boolean(i)}
              onClick={() => {
                if (branch !== Boolean(i)) {
                  setState('Loading…');
                  setBranch(Boolean(i));
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
        {state ? (
          <p role="status">{state}</p>
        ) : (
          <>
            <div className="stats-row">
              {stats.map(([label, value]) => (
                <div className="stat-card" key={label}>
                  <span>{label}</span>
                  <strong>{value}</strong>
                </div>
              ))}
            </div>
            <section className="cs-card">
              <h2>{branch ? 'Revenue by branch' : 'Revenue trend'}</h2>
              <RevenueChart rows={rows} byBranch={branch} />
            </section>
            <section className="cs-card table-panel mt-4">
              <h2>{branch ? 'Branch breakdown' : 'Sales breakdown'}</h2>
              <table className="cs-table">
                <thead>
                  <tr>
                    {branch && <th>Rank</th>}
                    <th>{branch ? 'Branch' : 'Period'}</th>
                    <th>Orders</th>
                    <th>Revenue</th>
                    <th>Share</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => {
                    const pct = revenue ? (r.revenue * 100) / revenue : 0;
                    return (
                      <tr key={r.store_id || r.date}>
                        {branch && <td>{i + 1}</td>}
                        <td>
                          {branch
                            ? r.store_name
                            : period === 'weekly'
                              ? r.start + ' – ' + r.end
                              : r.date}
                        </td>
                        <td>{r.order_count}</td>
                        <td>{money(r.revenue)}</td>
                        <td>
                          <progress value={pct} max="100" /> {pct.toFixed(1)}%
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          </>
        )}
      </main>
    </div>
  );
}
