import { Payment, Scanner, QR } from '../components/Payment';
import { normalizeText } from '../utils/search';
import { useEffect, useRef, useState } from 'react';
import Sidebar from '../components/Sidebar';
import ProductImage from '../components/ProductImage';
import { apiFetch } from '../utils/api';

const money = (n) => Number(n).toLocaleString('vi-VN') + ' ₫';

function PackCount({ name }) {
  const count = name.match(/(?:lốc|combo) (\d+) [^ ]+ ×/)?.[1];
  return count ? <span className="bundle-count">×{count}</span> : null;
}

function Receipt({ receipt, onClose }) {
  const dialog = useRef(null);
  useEffect(() => {
    dialog.current.showModal();
  }, []);
  const { order, store, items } = receipt;
  return (
    <dialog ref={dialog} className="receipt" onCancel={onClose} aria-label="Sale receipt">
      <h2>CS Chain</h2>
      <p>
        {store} · Order #{order.id}
      </p>
      <small>{new Date(order.created_at).toLocaleString('en-GB')}</small>
      <hr />
      {items.map((p) => (
        <p className="between" key={p.id}>
          <span>
            {p.name} × {p.quantity}
          </span>
          <span>{money(p.price * p.quantity)}</span>
        </p>
      ))}
      <hr />
      <h3 className="between">
        Total <span>{money(order.total_amount)}</span>
      </h3>
      <p>
        {order.method} · {order.payment} · Discount {money(order.discount)}
      </p>
      {order.method === 'cash' && <p>Change {money(Number(order.tendered) - order.total_amount)}</p>}
      {order.url && (
        <a target="_blank" rel="noreferrer" href={order.url}>
          Open VNPay Sandbox
        </a>
      )}
      <QR value={order.url || location.origin + '/receipt/' + order.token} />
      <div className="between mt-4">
        <button className="btn-ghost-cs" onClick={() => window.print()}>
          Print receipt
        </button>
        <button className="btn-primary-cs" onClick={onClose}>
          Close
        </button>
      </div>
    </dialog>
  );
}

export default function POS() {
  const [stores, setStores] = useState([]);
  const [store, setStore] = useState('');
  const [products, setProducts] = useState([]);
  const [query, setQuery] = useState('');
  const [customer, setCustomer] = useState(false);
  const [category, setCategory] = useState('');
  const [cart, setCart] = useState([]);
  const [showCart, setShowCart] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('Loading products…');
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [revision, setRevision] = useState(0);
  const total = cart.reduce((sum, p) => sum + p.quantity * p.price, 0);
  const search = useRef(null);
  const [payment, setPayment] = useState(false),
    [scanning, setScanning] = useState(false);
  const [held, setHeld] = useState([]),
    [bank, setBank] = useState(null),
    [refresh, setRefresh] = useState(0);
  const [channel] = useState(() => crypto.randomUUID());
  const display = useRef(null),
    attempt = useRef(null);
  useEffect(() => {
    if (!store) return;
    let live = true;
    apiFetch('/work/holds?store_id=' + store)
      .then((r) => r.json())
      .then((d) => {
        if (live) {
          setHeld(d.holds || []);
          setBank(d.bank);
        }
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [store, refresh]);
  async function hold(id) {
    if (id && cart.length) return setError('Hold or clear the current cart first.');
    const label = id ? '' : window.prompt('Name this order');
    if (!id && !label) return;
    const rows = id ? held.find((x) => x.id === id).items : [];
    const restored = rows.map((i) => ({ ...products.find((p) => p.id === i.id), quantity: i.quantity }));
    if (restored.some((p) => !p.id || p.quantity > p.current_stock))
      return setError('A held item is unavailable.');
    try {
      const r = await apiFetch('/work/holds', {
        method: 'POST',
        body: JSON.stringify({
          id,
          store_id: store,
          label,
          items: cart.map((p) => ({ id: p.id, quantity: p.quantity })),
        }),
      });
      if (!r.ok) throw Error();
      setCart(restored);
      setError('');
      setRefresh((x) => x + 1);
    } catch {
      setError('Could not update held orders.');
    }
  }
  function scan(code) {
    const item = products.find((p) => p.barcode === code || p.sku === code);
    if (!item) return setMessage('No match. Enter another barcode or SKU.');
    setMessage('');
    setQuery('');
    changeQty(item, 1);
  }
  useEffect(() => {
    const bc = new BroadcastChannel(channel);
    function send() {
      bc.postMessage({
        items: cart.map(({ name, price, quantity }) => ({ name, price, quantity })),
        due: total,
        ...display.current,
        ...(receipt
          ? {
              message: receipt.order.payment === 'paid' ? 'Payment received' : 'Awaiting payment',
              qr: receipt.order.url,
            }
          : {}),
      });
    }
    send();
    const timer = setInterval(send, 800);
    return () => {
      clearInterval(timer);
      bc.close();
    };
  }, [channel, cart, receipt, total]);
  useEffect(() => {
    function shortcuts(e) {
      if (payment || receipt || customer || busy) return;
      if (e.key === 'F2') {
        e.preventDefault();
        search.current?.focus();
      }
      if (e.key === 'F9' && cart.length) {
        e.preventDefault();
        setPayment(true);
      }
    }
    window.addEventListener('keydown', shortcuts);
    return () => window.removeEventListener('keydown', shortcuts);
  }, [payment, receipt, customer, busy, cart.length]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await apiFetch(store ? '/products?store_id=' + store : '/stores', {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!store) {
          setStores(data.stores);
          if (data.stores.length) setStore(String(data.stores[0].id));
          else setMessage('No active branch available.');
        } else {
          // Interleave categories so the first screen offers more than one product family.
          const groups = new Map();
          for (const product of data) {
            if (!product.active) continue;
            if (!groups.has(product.category)) groups.set(product.category, []);
            groups.get(product.category).push(product);
          }
          const ordered = [...groups.values()].flatMap((items) =>
            items.map((product, i) => ({
              product,
              rank: (i % 2) * items.length + Math.floor(i / 2),
            })),
          );
          setProducts(ordered.sort((a, b) => a.rank - b.rank).map((entry) => entry.product));
          setMessage('');
        }
      } catch {
        if (!controller.signal.aborted) setMessage('Could not load the catalog. Reload to try again.');
      }
    }
    load();
    return () => controller.abort();
  }, [store, revision]);
  const items = cart.reduce((sum, p) => sum + p.quantity, 0);

  const categories = [...new Set(products.map((p) => p.category))];
  const matches = products.filter(
    (p) =>
      (!category || category === p.category) &&
      normalizeText(p.name + ' ' + p.sku + ' ' + (p.barcode || '')).includes(normalizeText(query)),
  );
  function changeQty(product, delta) {
    if (busy) return;
    setError('');
    setCart((previous) => {
      const found = previous.find((p) => p.id === product.id);
      if (!found)
        return delta > 0 && product.current_stock > 0
          ? [...previous, { ...product, quantity: 1 }]
          : previous;
      return previous
        .map((p) =>
          p.id === product.id ? { ...p, quantity: Math.min(p.quantity + delta, p.current_stock) } : p,
        )
        .filter((p) => p.quantity > 0);
    });
  }
  function changeStore(event) {
    if (cart.length && !window.confirm('Switching branches will clear the current order. Continue?'))
      return;
    setCart([]);
    setProducts([]);
    setError('');
    setShowCart(false);
    setMessage('Loading products…');
    setStore(event.target.value);
    setCategory('');
    setQuery('');
  }
  async function checkout(body) {
    if (!cart.length || busy) return;
    setBusy(true);
    setError('');
    try {
      const fingerprint = JSON.stringify(body);
      if (attempt.current?.fingerprint !== fingerprint)
        attempt.current = { fingerprint, id: crypto.randomUUID() };
      const response = await apiFetch('/orders', {
        method: 'POST',
        body: JSON.stringify({ ...body, request_id: attempt.current.id }),
      });
      const order = await response.json();
      if (!response.ok) {
        setError(order.message || 'Unable to complete sale');
        return;
      }
      setPayment(false);
      attempt.current = null;
      setReceipt({ order, store: stores.find((s) => String(s.id) === store).name, items: cart });
      setCart([]);
      setShowCart(false);
      setProducts([]);
      setMessage('Updating stock…');
      setRevision((v) => v + 1);
    } catch {
      setError('Sale status unknown. Check orders before retrying.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="app-shell">
      {!customer && <Sidebar />}
      <main className="main-content sale">
        <div className="topbar">
          <h1>{customer ? stores.find((s) => String(s.id) === store)?.name : 'Point of sale'}</h1>
          <button
            className="btn-ghost-cs"
            disabled={busy || !store}
            onClick={() => {
              setCustomer(!customer);
              setCategory('');
              setQuery('');
            }}
          >
            {customer ? 'Back to POS' : 'Customer view'}
          </button>
          {!customer && (
            <select
              className="cs-select"
              aria-label="Sales branch"
              value={store}
              disabled={busy}
              onChange={changeStore}
            >
              {stores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>
        <div className={customer ? 'customer-display' : 'sale-layout'}>
          <section className="catalog">
            {!customer && (
              <div className="work-actions mb-3">
                <button className="btn-ghost-cs" onClick={() => setScanning(true)}>
                  Scan barcode
                </button>
                <a
                  className="text-action"
                  target="_blank"
                  rel="noopener noreferrer"
                  href={'/display/' + channel}
                >
                  Open display
                </a>
                {held.length > 0 && (
                  <select
                    className="cs-select"
                    value=""
                    aria-label="Resume order"
                    onChange={(e) => hold(Number(e.target.value))}
                  >
                    <option value="">Resume order</option>
                    {held.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.label}
                      </option>
                    ))}
                  </select>
                )}
                <small>F2 Search · F9 Pay</small>
              </div>
            )}
            <input
              className="search-input"
              type="search"
              ref={search}
              onKeyDown={(e) => {
                if (!customer && e.key === 'Enter') scan(query.trim());
              }}
              placeholder={customer ? 'Search products' : 'Search by product name or SKU'}
              aria-label="Search products"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (products.length) setMessage('');
              }}
            />
            <div className="filters">
              {['', ...categories].map((c) => (
                <button key={c} aria-pressed={category === c} onClick={() => setCategory(c)}>
                  {c || 'All products'}
                </button>
              ))}
            </div>
            {message ? (
              <p role="status">{message}</p>
            ) : matches.length === 0 ? (
              <div className="empty">
                No matching products.{' '}
                <button
                  onClick={() => {
                    setQuery('');
                    setCategory('');
                    search.current.focus();
                  }}
                >
                  Clear filters
                </button>
              </div>
            ) : (
              <div className="product-grid">
                {matches.map((p) => {
                  if (customer)
                    return (
                      <article key={p.id} className="product">
                        <span className="pack-stage">
                          <PackCount name={p.name} />
                          <ProductImage product={p} />
                        </span>
                        <b>{p.name}</b>
                        <span className="price-row">
                          <strong>{money(p.price)}</strong>
                          {!p.current_stock && <small>Sold out</small>}
                        </span>
                      </article>
                    );
                  const count = cart.find((item) => item.id === p.id)?.quantity || 0;
                  return (
                    <button
                      key={p.id}
                      className="product"
                      disabled={busy || count >= p.current_stock}
                      data-selected={count > 0}
                      onClick={() => changeQty(p, 1)}
                    >
                      <span className="pack-stage">
                        <PackCount name={p.name} />
                        <ProductImage product={p} />
                        {count > 0 && <span className="quantity">{count}</span>}
                      </span>
                      <b>{p.name}</b>
                      <small>{p.sku}</small>
                      <span className="price-row">
                        <strong>{money(p.price)}</strong>
                        <small className={p.status}>
                          {p.current_stock ? p.current_stock + ' left' : 'Sold out'}
                        </small>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
          {!customer && (
            <>
              <button
                className="cart-toggle btn-primary-cs"
                aria-expanded={showCart}
                onClick={() => setShowCart(!showCart)}
              >
                {showCart ? 'Back to products' : 'View order'} ({items}) <span>{money(total)}</span>
              </button>
              <aside className={'cart cs-card' + (showCart ? ' expanded' : '')} aria-label="Current order">
                <div className="panel-title">
                  <h2>Current order</h2>
                  {items > 0 && (
                    <button
                      className="text-action"
                      disabled={busy}
                      onClick={() => {
                        if (window.confirm('Clear this order?')) {
                          setCart([]);
                          setError('');
                        }
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
                <div className="cart-lines">
                  {!cart.length && (
                    <div className="empty">
                      <b>Your order is empty</b>
                      <small>Select a product to add it here.</small>
                    </div>
                  )}
                  {cart.map((p) => (
                    <div key={p.id} className="cart-line">
                      <ProductImage product={p} />
                      <div>
                        <b>{p.name}</b>
                        <small>{money(p.price)} each</small>
                        <div className="stepper">
                          <button
                            disabled={busy}
                            aria-label={'Decrease ' + p.name}
                            onClick={() => changeQty(p, -1)}
                          >
                            −
                          </button>
                          <span>{p.quantity}</span>
                          <button
                            disabled={busy || p.quantity >= p.current_stock}
                            aria-label={'Increase ' + p.name}
                            onClick={() => changeQty(p, 1)}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      <div>
                        <b>{money(p.price * p.quantity)}</b>
                        <button
                          className="text-action"
                          disabled={busy}
                          onClick={() => changeQty(p, -p.quantity)}
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="cart-summary">
                  <div className="between" aria-live="polite">
                    <span>Total ({items})</span>
                    <strong>{money(total)}</strong>
                  </div>
                  <button className="text-action" disabled={busy || !cart.length} onClick={() => hold()}>
                    Hold order
                  </button>
                  {error && <p role="alert">{error}</p>}
                  <button
                    className="btn-primary-cs"
                    disabled={busy || !cart.length}
                    onClick={() => {
                      setError('');
                      setPayment(true);
                    }}
                  >
                    {busy ? 'Processing…' : 'Checkout'}
                  </button>
                </div>
              </aside>
            </>
          )}
        </div>
        {payment && (
          <Payment
            items={cart}
            store={store}
            busy={busy}
            checkout={checkout}
            close={() => setPayment(false)}
            bank={bank}
            displayRef={display}
            error={error}
          />
        )}
        {scanning && <Scanner close={() => setScanning(false)} scan={scan} />}
        {receipt && (
          <Receipt
            receipt={receipt}
            onClose={() => {
              setReceipt(null);
              search.current.focus();
            }}
          />
        )}
      </main>
    </div>
  );
}
