import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import RevenueChart from '../components/RevenueChart';
import ProductImage from '../components/ProductImage';
import { apiFetch } from '../utils/api';

export default function Dashboard() {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function read(path) {
      const response = await apiFetch(path, { signal: controller.signal });
      if (!response.ok) throw new Error(path);
      return response.json();
    }
    Promise.all(['/dashboard', '/inventory/alerts', '/orders'].map(read))
      .then(([summary, { alerts }, orders]) =>
        setData({
          ...summary,
          orders,
          alerts: alerts.sort((a, b) => a.current_stock - b.current_stock),
        }),
      )
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, []);
  const kpis = [
    ["Today's orders", data?.today_orders_count],
    ['Active branches', data?.totalStores],
    ['Products', data?.totalProducts],
    ['Low stock', data?.lowStockCount],
  ];
  const format = (value) => Number(value).toLocaleString('vi-VN') + ' ₫';
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-content">
        <div className="topbar">
          <div>
            <h1>Dashboard</h1>
            <p>
              {new Date().toLocaleDateString('en-GB', {
                dateStyle: 'full',
                timeZone: 'Asia/Ho_Chi_Minh',
              })}
            </p>
          </div>
          <Link className="btn-primary-cs" to="/pos">
            New sale
          </Link>
        </div>
        {failed ? (
          <p role="alert">
            Could not load the dashboard.{' '}
            <button onClick={() => window.location.reload()}>Try again</button>
          </p>
        ) : (
          <>
            <div className="stats-row">
              {kpis.map(([label, value]) => (
                <div className="stat-card" key={label}>
                  <span>{label}</span>
                  <strong className="kpi-value">{value ?? '—'}</strong>
                </div>
              ))}
            </div>
            <div className="dashboard-grid">
              <section className="cs-card">
                <div className="panel-title">
                  <h2>Revenue</h2>
                  <Link to="/reports">View reports</Link>
                </div>
                <div className="total-revenue">
                  {data ? format(data.weekly_sales.reduce((sum, row) => sum + row.revenue, 0)) : '—'}
                </div>
                <small>Last 7 days</small>
                {data && <RevenueChart rows={data.weekly_sales} />}
              </section>
              <section className="cs-card">
                <div className="panel-title">
                  <h2>Stock alerts</h2>
                  <Link to="/inventory?tab=alerts">View all</Link>
                </div>
                {data?.alerts.slice(0, 5).map((p) => (
                  <div className="stock-row" key={p.store_id + '-' + p.id}>
                    <ProductImage product={p} />
                    <div>
                      <b>{p.name}</b>
                      <small>{p.store_name}</small>
                    </div>
                    <span className={p.current_stock ? 'badge-low' : 'badge-critical'}>
                      {p.current_stock ? p.current_stock + ' left' : 'Out of stock'}
                    </span>
                  </div>
                ))}
                {data && !data.alerts.length && <p>All products are above threshold.</p>}
              </section>
            </div>
            <section className="cs-card table-panel">
              <h2>Recent orders</h2>
              <table className="cs-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Branch</th>
                    <th>Time</th>
                    <th>Items</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {data?.orders.slice(0, 8).map((o) => (
                    <tr key={o.id}>
                      <td>#{o.id}</td>
                      <td>{o.stores.name}</td>
                      <td>
                        {new Date(o.created_at).toLocaleString('en-GB', {
                          day: 'numeric',
                          month: 'short',
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: 'Asia/Ho_Chi_Minh',
                        })}
                      </td>
                      <td>{o.order_items.reduce((sum, i) => sum + i.quantity, 0)}</td>
                      <td>
                        <b>{format(o.total_amount)}</b>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {data && !data.orders.length && <p className="empty">No orders yet</p>}
            </section>
          </>
        )}
      </main>
    </div>
  );
}
