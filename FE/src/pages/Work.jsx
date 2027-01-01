import { useState, useEffect, useRef } from 'react';
import { useParams } from 'react-router-dom';
import Papa from 'papaparse';
import Sidebar from '../components/Sidebar';
import ProductImage from '../components/ProductImage';
import { apiFetch, getRole } from '../utils/api';
import { normalizeText } from '../utils/search';
import './work.css';

async function request(path, body) {
  const r = await apiFetch(
    '/work/' + path,
    body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) },
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.message || 'Request failed');
  return data;
}
function title(key) {
  return key
    .replaceAll('_', ' ')
    .replace(/ id$/, '')
    .replace(/^./, (c) => c.toUpperCase());
}
function exportCsv(name, rows) {
  const url = URL.createObjectURL(
    new Blob(['\ufeff', Papa.unparse(rows, { escapeFormulae: true })], { type: 'text/csv;charset=utf-8' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = name + '.csv';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function render(val, key) {
  if (val == null) return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (typeof val === 'object')
    return (
      <details>
        <summary>Details</summary>
        <pre>{JSON.stringify(val, null, 2)}</pre>
      </details>
    );
  if (typeof val === 'string' && /^\d{4}-\d\d-\d\dT/.test(val))
    return new Date(val).toLocaleString('en-GB');
  if (
    /price|amount|cost|cash|balance|spend|total|paid|refund_value|revenue|difference/.test(key) &&
    Number.isFinite(Number(val))
  )
    return Number(val).toLocaleString('vi-VN') + ' ₫';
  return String(val);
}
function Editor({ config, close, save }) {
  const ref = useRef(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    ref.current.showModal();
  }, []);
  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget,
      values = { ...config.fixed };
    setBusy(true);
    try {
      for (const [key, spec] of Object.entries(config.fields)) {
        const input = form.elements.namedItem(key);
        if (spec === 'image') {
          const f = input.files[0];
          if (form.elements.namedItem('remove_' + key).checked) values[key] = '';
          else if (f) {
            if (f.size > 2600000) throw Error('Choose an image up to 2.6 MB');
            values[key] = await new Promise((resolve, reject) => {
              const r = new FileReader();
              r.onload = () => resolve(r.result);
              r.onerror = reject;
              r.readAsDataURL(f);
            });
          }
        } else values[key] = spec === 'checkbox' ? input.checked : input.value;
      }
      await save(config, values);
      close();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <dialog
      ref={ref}
      className="work-dialog"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <h2>{config.label}</h2>
        {config.note && <p>{config.note}</p>}
        {Object.entries(config.fields).map(([key, spec]) => {
          const optional = typeof spec === 'string' && spec.endsWith('?'),
            type = optional ? spec.slice(0, -1) : spec;
          const value = config.initial?.[key] ?? '';
          return (
            <div key={key}>
              <label>
                {title(key)}
                {Array.isArray(type) ? (
                  <select
                    className="form-select"
                    defaultValue={value}
                    name={key}
                    required={!type.some((x) => x.id === '')}
                  >
                    <option value="" disabled>
                      Choose…
                    </option>
                    {type.map((x) => (
                      <option key={x.id ?? x} value={x.id ?? x}>
                        {x.name ?? x}
                      </option>
                    ))}
                  </select>
                ) : type === 'checkbox' ? (
                  <input type="checkbox" defaultChecked={!!value} name={key} />
                ) : type === 'image' ? (
                  <input
                    className="form-control"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    name={key}
                  />
                ) : (
                  <input
                    className="form-control"
                    type={type}
                    name={key}
                    defaultValue={value}
                    min={type === 'number' ? 0 : undefined}
                    required={!optional}
                    autoComplete={type === 'password' ? 'new-password' : 'off'}
                  />
                )}
              </label>
              {type === 'image' && value && (
                <label>
                  <input name={'remove_' + key} type="checkbox" /> Remove image
                </label>
              )}
            </div>
          );
        })}
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="button" disabled={busy} onClick={close} className="btn-ghost-cs">
            Cancel
          </button>
          <button className="btn-primary-cs" disabled={busy}>
            {busy ? 'Saving…' : 'Confirm'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
export default function Work() {
  const { page } = useParams();
  const [data, setData] = useState(null),
    [error, setError] = useState(''),
    [status, setStatus] = useState(''),
    [revision, setRevision] = useState(0);
  const [editor, setEditor] = useState(null),
    [query, setQuery] = useState(''),
    [filters, setFilters] = useState('');
  const [printRow, setPrintRow] = useState(null);
  const role = getRole(),
    admin = role === 'admin';
  const [options, setOptions] = useState({ stores: [], products: [] });
  const reload = () => setRevision((n) => n + 1);
  useEffect(() => {
    let live = true;
    Promise.all([request(page + filters), request('options')])
      .then(([d, o]) => {
        if (live) {
          setOptions(o);
          setData(d);
          setError('');
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [page, revision, filters]);
  useEffect(() => {
    if (page !== 'notifications') return;
    const timer = setInterval(() => setRevision((n) => n + 1), 10000);
    return () => clearInterval(timer);
  }, [page]);
  async function excel(heading, keys, rows) {
    try {
      const { default: write } = await import('write-excel-file/browser');
      await write([
        keys,
        ...rows.map((r) =>
          keys.map((k) => (typeof r[k] === 'object' ? JSON.stringify(r[k]) : (r[k] ?? ''))),
        ),
      ]).toFile(heading + '.xlsx');
    } catch (e) {
      setError(e.message);
    }
  }
  function action(label, path, fields = {}, fixed = {}, initial = {}, note) {
    return (
      <button
        key={label}
        type="button"
        className="btn-ghost-cs"
        onClick={() => setEditor({ label, path, fields, fixed, initial, note })}
      >
        {label}
      </button>
    );
  }
  async function save(config, values) {
    const result = await request(config.path, values);
    setStatus(result.message || 'Saved successfully');
    reload();
  }
  function table(heading, list, columns, actions, buttons) {
    const keys = columns.split(' ');
    const rows = (list || []).filter(
      (r) => !query || normalizeText(JSON.stringify(r)).includes(normalizeText(query)),
    );
    return (
      <section className="work-section" key={heading}>
        <div className="between">
          <h2>
            {heading} <small>{rows.length}</small>
          </h2>
          <div className="work-actions">
            {buttons}
            {rows.length > 0 && (
              <button className="text-action" onClick={() => excel(heading, keys, rows)}>
                Excel
              </button>
            )}
            {rows.length > 0 && (
              <button
                className="text-action"
                onClick={() =>
                  exportCsv(
                    heading,
                    rows.map((r) =>
                      Object.fromEntries(
                        keys.map((k) => [k, typeof r[k] === 'object' ? JSON.stringify(r[k]) : r[k]]),
                      ),
                    ),
                  )
                }
              >
                Export CSV
              </button>
            )}
          </div>
        </div>
        <div className="cs-card">
          <table className="cs-table">
            <thead>
              <tr>
                {keys.map((k) => (
                  <th key={k}>{title(k)}</th>
                ))}
                {actions && <th className="action-heading">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={keys.length + 1}>No records yet.</td>
                </tr>
              )}
              {rows.map((r, i) => (
                <tr key={r.id ?? i}>
                  {keys.map((k) => (
                    <td key={k} data-heading={title(k)}>
                      {k === 'name' && r.sku ? (
                        <div className="product-cell">
                          <ProductImage product={r} />
                          {r.name}
                        </div>
                      ) : (
                        render(r[k], k)
                      )}
                    </td>
                  ))}
                  {actions && (
                    <td>
                      <div className="work-actions">{actions(r)}</div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    );
  }
  async function upload(e) {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 4 * 1024 * 1024) throw Error('Choose a file up to 4 MB');
      let items;
      if (file.name.toLowerCase().endsWith('.xlsx')) {
        const { readSheet } = await import('read-excel-file/browser');
        const [headers, ...records] = await readSheet(file);
        items = records.map((row) =>
          Object.fromEntries(headers.map((key, i) => [key, String(row[i] ?? '')])),
        );
      } else {
        const parsed = Papa.parse(await file.text(), { header: true, skipEmptyLines: 'greedy' });
        if (parsed.errors.length) throw Error(parsed.errors[0].message);
        items = parsed.data;
      }
      await request('catalog/import', { items, preview: true });
      setEditor({
        label: 'Import ' + items.length + ' products',
        fields: {},
        fixed: { items },
        path: 'catalog/import',
        note: items
          .slice(0, 5)
          .map((x) => x.sku + ' · ' + x.name)
          .join(', '),
      });
    } catch (err) {
      setError(err.message);
    }
  }
  function content(d) {
    if (page === 'notifications')
      return (
        <>
          <p>{d.unread} unread · Updates every 10 seconds</p>
          {table(
            'Alerts',
            d.messages,
            'kind branch message read_at',
            (r) => !r.read_at && action('Mark read', page, {}, { key: r.key }),
            d.unread > 0 && action('Mark all read', page, {}, { keys: d.messages.map((m) => m.key) }),
          )}
        </>
      );
    if (page === 'activity')
      return (
        <>
          <form
            className="work-filter"
            onSubmit={(e) => {
              e.preventDefault();
              setFilters('?' + new URLSearchParams(new FormData(e.currentTarget)));
            }}
          >
            <input name="employee" placeholder="Employee" />
            <input name="module" placeholder="Action or module" />
            <label>
              From <input type="date" name="from" />
            </label>
            <label>
              To <input type="date" name="to" />
            </label>
            <button className="btn-primary-cs">Apply filters</button>
          </form>
          {table('Recent activity', d.events, 'created_at full_name action branch details')}
        </>
      );

    const stores = options.stores,
      products = options.products;
    if (page === 'orders') {
      const params = new URLSearchParams(filters),
        num = Number(params.get('page') || 1);
      const advance = (n) => {
        params.set('page', n);
        setFilters('?' + params);
      };
      return (
        <>
          <form
            className="work-filter"
            onSubmit={(e) => {
              e.preventDefault();
              setFilters('?' + new URLSearchParams(new FormData(e.currentTarget)));
            }}
          >
            <input type="number" name="id" placeholder="Order number" />
            <input name="cashier" placeholder="Cashier" />
            <select name="store_id" aria-label="Branch">
              <option value="">All branches</option>
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select name="payment" aria-label="Payment">
              <option value="">All payments</option>
              {['paid', 'pending', 'refunded', 'failed', 'void'].map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <label>
              From <input type="date" name="from" />
            </label>
            <label>
              To <input type="date" name="to" />
            </label>
            <button className="btn-primary-cs">Search orders</button>
          </form>
          {table(
            'Refund requests',
            d.requests,
            'id order_id kind item_id quantity reason resell state amount processed_at',
            (r) =>
              role !== 'staff' && r.state === 'pending' ? (
                <>
                  {action(
                    'Approve',
                    'returns/review',
                    { reference: 'text?' },
                    { id: r.id, action: 'approve' },
                    {},
                    'For electronic payments complete the external reversal first and enter its reference.',
                  )}
                  {action('Reject', 'returns/review', {}, { id: r.id, action: 'reject' })}
                </>
              ) : (
                r.state === 'approved' && <button onClick={() => setPrintRow(r)}>Print refund</button>
              ),
          )}
          {table(
            'Orders',
            d.orders,
            'id created_at branch cashier method payment total_amount discount refunded status items notes',
            (r) => (
              <>
                <a target="_blank" rel="noreferrer" href={'/receipt/' + r.token}>
                  Receipt
                </a>
                {r.status === 'completed' && r.payment !== 'refunded' && (
                  <>
                    {!Number(r.refunded) &&
                      action('Cancel', 'returns', { reason: 'text' }, { order_id: r.id, kind: 'cancel' })}
                    {r.payment === 'paid' && (
                      <>
                        {action(
                          'Return item',
                          'returns',
                          {
                            item_id: r.items
                              .filter((i) => i.quantity > i.returned)
                              .map((i) => ({ id: i.id, name: i.name + ' × ' + (i.quantity - i.returned) })),
                            quantity: 'number',
                            reason: 'text',
                            resell: 'checkbox',
                          },
                          { order_id: r.id },
                          { quantity: 1 },
                        )}
                        {action(
                          'Return all',
                          'returns',
                          { reason: 'text', resell: 'checkbox' },
                          { order_id: r.id },
                        )}
                      </>
                    )}
                  </>
                )}
              </>
            ),
            <>
              <button disabled={num <= 1} onClick={() => advance(num - 1)}>
                Previous
              </button>
              Page {num}
              <button disabled={d.orders.length < 50} onClick={() => advance(num + 1)}>
                Next
              </button>
            </>,
          )}
        </>
      );
    }
    if (page === 'customers')
      return (
        <>
          {table(
            'Members',
            d.members,
            'member_code name phone tier visits spend points',
            (r) => (
              <button className="text-action" onClick={() => setFilters('?customer_id=' + r.id)}>
                Purchase history
              </button>
            ),
            <>
              {filters && <button onClick={() => setFilters('')}>All members</button>}
              {action('Register', page, { name: 'text', phone: 'tel' })}
            </>,
          )}
          {filters && (
            <>
              {table('Purchases', d.history, 'id created_at method payment total_amount refunded')}
              {table('Points', d.ledger, 'order_id reason points created_at expires_at')}
            </>
          )}
        </>
      );
    if (page === 'promotions')
      return (
        <>
          <p>
            One voucher per order replaces the tier discount. Expiry discounts apply to items expiring
            within two days. Points can be redeemed afterwards.
          </p>
          {table(
            'Vouchers',
            d.offers,
            'code kind value minimum starts ends start_hour end_hour branch product max_uses per_customer active',
            (r) => action(r.active ? 'Pause' : 'Activate', page, {}, { id: r.id }),
            action(
              'Create voucher',
              page,
              {
                code: 'text',
                kind: ['percent', 'fixed', 'three_for_two', 'combo', 'expiry'],
                value: 'number',
                minimum: 'number',
                starts: 'date',
                ends: 'date',
                start_hour: 'number',
                end_hour: 'number',
                store_id: [{ id: 'all', name: 'All branches' }, ...stores],
                product_id: [{ id: 'all', name: 'All products' }, ...products],
                second_id: [{ id: 'all', name: 'None' }, ...products],
                max_uses: 'number?',
                per_customer: 'number?',
              },
              {},
              {
                store_id: 'all',
                product_id: 'all',
                second_id: 'all',
                start_hour: 0,
                end_hour: 24,
                minimum: 0,
                value: 10,
              },
              'Use a percentage for percent or expiry, VND for fixed or combo. For three-for-two the value is ignored. Hours are local, ending hour excluded.',
            ),
          )}
        </>
      );
    if (page === 'shifts')
      return (
        <>
          {table(
            'Register shifts',
            d.shifts,
            'register cashier branch planned_start planned_end opened_at closed_at opening sales refunds entries expected counted difference notes',
            (r) =>
              r.closed_at ? (
                <button onClick={() => setPrintRow(r)}>Print handover</button>
              ) : (
                d.me === r.user_id &&
                (r.opened_at ? (
                  <>
                    {action(
                      'Cash entry',
                      page,
                      { direction: ['in', 'out'], amount: 'number', reason: 'text' },
                      { id: r.id, action: 'entry' },
                    )}
                    {action(
                      'Close shift',
                      page,
                      { counted: 'number', notes: 'text?' },
                      { id: r.id, action: 'close' },
                      {},
                      'Expected cash: ' + render(r.expected, 'amount'),
                    )}
                  </>
                ) : (
                  action('Check in', page, { opening: 'number' }, { id: r.id })
                ))
              ),
            <>
              {role !== 'staff' &&
                action('Schedule', 'schedule', {
                  store_id: stores,
                  user_id: d.staff,
                  register: 'text',
                  planned_start: 'datetime-local',
                  planned_end: 'datetime-local',
                })}
              {action('Open shift', page, { store_id: stores, register: 'text', opening: 'number' })}
            </>,
          )}
          {table('Cash entries', d.entries, 'shift_id amount reason created_at')}
        </>
      );

    if (page === 'purchasing') {
      const supplierFields = {
        name: 'text',
        contact: 'text',
        tax_code: 'text?',
        address: 'text?',
        lead_days: 'number',
        active: 'checkbox',
      };
      const suppliers = d.suppliers.filter((s) => s.active);
      return (
        <>
          {table(
            'Purchase orders',
            d.purchases,
            'id supplier branch state created_at',
            (r) => {
              const transition = (label, step) => action(label, page, {}, { id: r.id, action: step });
              if (r.state === 'draft')
                return (
                  <>
                    {action(
                      'Add item',
                      page,
                      {
                        offer_id: d.offers
                          .filter((o) => o.supplier_id === r.supplier_id)
                          .map((o) => ({ id: o.id, name: o.product + ' · ' + o.cost + ' VND' })),
                        quantity: 'number',
                        discount: 'number',
                      },
                      { id: r.id, action: 'add' },
                      { discount: 0 },
                      'Discount is a percentage per unit.',
                    )}
                    {transition('Submit', 'pending')}
                  </>
                );
              if (r.state === 'pending' && admin)
                return (
                  <>
                    {transition('Approve', 'approved')}
                    {transition('Reject', 'rejected')}
                  </>
                );
              if (r.state === 'approved') return transition('Mark ordered', 'ordered');
            },
            action('New order', page, { store_id: stores, supplier_id: suppliers }),
          )}
          {table(
            'Order lines',
            d.lines,
            'purchase_id product state quantity received unit_cost discount',
            (r) =>
              ['ordered', 'partial'].includes(r.state) &&
              r.received < r.quantity &&
              action(
                'Receive',
                page,
                {
                  code: 'text',
                  made: 'date',
                  expiry: 'date',
                  accepted: 'number',
                  damaged: 'number',
                  notes: 'text?',
                },
                { action: 'receive', id: r.purchase_id, line_id: r.id },
                { accepted: r.quantity - r.received, damaged: 0 },
                'Only accepted units enter inventory. Damaged goods remain outstanding.',
              ),
          )}
          {table(
            'Goods receipts',
            d.receipts,
            'id purchase_id branch supplier product accepted damaged code expiry notes created_at',
            (r) => (
              <button className="btn-ghost-cs" onClick={() => setPrintRow(r)}>
                Print
              </button>
            ),
          )}
          {table(
            'Suppliers',
            d.suppliers,
            'id name contact address tax_code lead_days active',
            admin ? (r) => action('Edit', 'suppliers', supplierFields, { id: r.id }, r) : null,
            admin &&
              action('Add supplier', 'suppliers', supplierFields, {}, { active: true, lead_days: 2 }),
          )}
          {table(
            'Supplier pricing',
            d.offers,
            'supplier product cost',
            null,
            admin &&
              action('Set price', 'offers', {
                supplier_id: suppliers,
                product_id: products,
                cost: 'number',
              }),
          )}
        </>
      );
    }
    if (page === 'warehouse') {
      const base = { store_id: stores, product_id: products };
      return (
        <>
          {table(
            'Stock exceptions',
            d.levels,
            'product branch available current_stock status suggested' +
              (admin ? ' minimum maximum safety lead_days threshold' : ''),
            null,
            admin &&
              action('Set stock policy', 'policies', {
                ...base,
                minimum: 'number',
                maximum: 'number',
                safety: 'number',
                lead_days: 'number',
              }),
          )}
          {table('Lots & expiry', d.lots, 'code product branch remaining made expiry days_left', (r) =>
            action(
              'Discard',
              'waste',
              { quantity: 'number', reason: 'text' },
              { id: r.id },
              {},
              r.days_left < 0 ? 'Expired' : r.days_left + ' days remaining',
            ),
          )}
          {table(
            'Transfers',
            d.transfers,
            'id source target product quantity state received reason created_at',
            (r) => {
              const step = (label, actionName) =>
                action(label, 'transfers', {}, { id: r.id, action: actionName });
              if (r.state === 'requested' && admin)
                return (
                  <>
                    {step('Approve', 'approve')}
                    {step('Reject', 'reject')}
                  </>
                );
              if (r.state === 'approved' && stores.some((s) => s.id === r.store_id))
                return step('Ship', 'ship');
              if (r.state === 'in transit' && stores.some((s) => s.id === r.destination))
                return action(
                  'Receive',
                  'transfers',
                  { received: 'number', reason: 'text?' },
                  { id: r.id, action: 'receive' },
                  { received: r.quantity },
                );
            },
            action('Request transfer', 'transfers', {
              ...base,
              destination: d.destinations,
              quantity: 'number',
            }),
          )}
          {table(
            'Stock counts',
            d.counts,
            'id branch product expected actual variance variance_value reason state',
            (r) =>
              r.state === 'open'
                ? action('Count', 'counts', { actual: 'number', reason: 'text' }, { id: r.id })
                : admin &&
                  r.state === 'pending' && (
                    <>
                      {action('Approve', 'counts', {}, { id: r.id, action: 'approve' })}
                      {action('Reject', 'counts', {}, { id: r.id, action: 'reject' })}
                    </>
                  ),
            action('Open count', 'counts', base),
          )}
        </>
      );
    }

    if (page === 'profile')
      return (
        <>
          <div className="cs-card work-profile">
            {d.profile.avatar && <img src={d.profile.avatar} alt="Avatar" />}
            <div>
              <h2>{d.profile.full_name}</h2>
              {d.profile.email} · {d.profile.phone} · {role}
            </div>
            {action(
              'Edit profile',
              'profile',
              { full_name: 'text', email: 'email', phone: 'tel?', avatar: 'image', password: 'password?' },
              {},
              d.profile,
              'Enter your password only when changing email.',
            )}
          </div>
          {table(
            'Sessions',
            d.sessions,
            'started_at expires_at current',
            (r) => !r.current && action('Revoke', 'sessions/revoke', {}, { id: r.id }),
          )}
          {table('Recent sign-ins', d.logins, 'created_at')}
        </>
      );
    if (page === 'accounts')
      return table(
        'Login access',
        d.accounts,
        'full_name email role branch is_active must_change sessions',
        (r) =>
          r.role !== 'admin' && (
            <>
              {action(
                r.is_active ? 'Lock' : 'Unlock',
                page,
                {},
                { id: r.id, action: r.is_active ? 'lock' : 'unlock' },
              )}
              {action(
                'Reset password',
                page,
                { password: 'password' },
                { id: r.id, action: 'reset' },
                {},
                'Set a temporary password of at least 12 characters.',
              )}
            </>
          ),
        action(
          'Create account',
          page,
          { employee_id: d.employees, email: 'email', password: 'password' },
          {},
          {},
          'Use a temporary password of at least 12 characters. The employee must change it on first sign-in.',
        ),
      );
    if (page === 'catalog') {
      const fields = {
        name: 'text',
        sku: 'text',
        barcode: 'text?',
        category_id: d.categories,
        brand_id: [{ id: '', name: 'Unbranded' }, ...d.brands],
        unit: 'text',
        cost: 'number',
        price: 'number',
        stock_threshold: 'number',
        description: 'text?',
        photo: 'image',
        active: 'checkbox',
      };
      return (
        <>
          <div className="work-actions">
            {action(
              'New product',
              page,
              fields,
              {},
              { active: true, unit: 'piece', stock_threshold: 5, cost: 0 },
            )}
            <label className="btn-ghost-cs">
              Import Excel / CSV
              <input hidden type="file" accept=".csv,.xlsx" onChange={upload} />
            </label>
            <button
              className="text-action"
              onClick={() =>
                exportCsv('template', [
                  { sku: '', name: '', barcode: '', category: '', price: '', cost: '', unit: '' },
                ])
              }
            >
              CSV template
            </button>
          </div>
          {table(
            'Products',
            d.products,
            'name sku price unit active barcode category brand cost stock_threshold description',
            (r) => (
              <>
                {action('Edit', page, fields, { id: r.id }, r)}
                {!r.base_id &&
                  action(
                    'Link pack',
                    'packs',
                    { base_id: options.products.filter((p) => p.id !== r.id), factor: 'number' },
                    { id: r.id },
                    {},
                    'Permanently convert stock at all branches to loose units. Verify product and quantity first.',
                  )}
              </>
            ),
          )}
          {['categories', 'brands'].map((k) =>
            table(
              title(k),
              d[k],
              'name',
              (r) => action('Rename', k, { name: 'text' }, { id: r.id }, r),
              action('Add', k, { name: 'text' }),
            ),
          )}
          {table('Price history', d.history, 'name before_price after_price full_name changed_at')}
        </>
      );
    }
    return null;
  }
  return (
    <div className="app-shell">
      <Sidebar />
      <main className="main-content work">
        <div className="topbar">
          <h1>{title(page)}</h1>
          <input
            className="search-input"
            type="search"
            aria-label="Filter records"
            placeholder="Filter records…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {error && <p role="alert">{error}</p>}
        {status && <p role="status">{status}</p>}
        {data ? content(data) : !error && <p>Loading…</p>}
        {printRow && (
          <div className="print-sheet">
            <h2>
              CS Chain ·{' '}
              {page === 'shifts' ? 'Shift handover' : page === 'orders' ? 'Refund' : 'Goods receipt'} #
              {printRow.id}
            </h2>
            {Object.entries(printRow).map(([k, v]) => (
              <p key={k}>
                {title(k)} · {render(v, k)}
              </p>
            ))}
            <button className="btn-primary-cs" onClick={() => window.print()}>
              Print / PDF
            </button>
            <button className="btn-ghost-cs" onClick={() => setPrintRow(null)}>
              Close
            </button>
          </div>
        )}
        {editor && <Editor config={editor} close={() => setEditor(null)} save={save} />}
      </main>
    </div>
  );
}
