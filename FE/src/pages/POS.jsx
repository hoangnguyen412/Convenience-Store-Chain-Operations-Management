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
  const search = useRef(null);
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
            if(!product.active)continue;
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
  const total = cart.reduce((sum, p) => sum + p.quantity * p.price, 0);
  const categories = [...new Set(products.map((p) => p.category))];
  const matches = products.filter(
    (p) =>
      (!category || category === p.category) &&
      normalizeText(p.name + ' ' + p.sku).includes(normalizeText(query)),
  );
  function changeQty(product, delta) {
    if (busy) return;
    setError('');
    setCart((previous) => {
      const found = previous.find((p) => p.id === product.id);
      if (!found)
        return delta > 0 && product.current_stock > 0 ? [...previous, { ...product, quantity: 1 }] : previous;
      return previous
        .map((p) =>
          p.id === product.id ? { ...p, quantity: Math.min(p.quantity + delta, p.current_stock) } : p,
        )
        .filter((p) => p.quantity > 0);
    });
  }
  function changeStore(event) {
    if (cart.length && !window.confirm('Switching branches will clear the current order. Continue?')) return;
    setCart([]);
    setProducts([]);
    setError('');
    setShowCart(false);
    setMessage('Loading products…');
    setStore(event.target.value);
    setCategory('');
    setQuery('');
  }
  async function checkout() {
    if (!cart.length || busy) return;
    setBusy(true);
    setError('');
    try {
      const response = await apiFetch('/orders', {
        method: 'POST',
        body: JSON.stringify({
          store_id: Number(store),
          items: cart.map((p) => ({ product_id: p.id, quantity: p.quantity })),
        }),
      });
      const order = await response.json();
      if (!response.ok) {
        setError(order.message || 'Unable to complete sale');
        return;
      }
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
            <input
              className="search-input"
              type="search"
              ref={search}
              placeholder={customer ? 'Search products' : 'Search by product name or SKU'}
              aria-label="Search products"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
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
                  {error && <p role="alert">{error}</p>}
                  <button className="btn-primary-cs" disabled={busy || !cart.length} onClick={checkout}>
                    {busy ? 'Processing…' : 'Checkout'}
                  </button>
                </div>
              </aside>
            </>
          )}
        </div>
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
