import { useEffect, useState, useRef } from 'react';
import QRCode from 'qrcode';
import { apiFetch, API_BASE_URL } from '../utils/api';
import { useParams } from 'react-router-dom';

const money = (n) => Number(n).toLocaleString('vi-VN') + ' ₫';
export function QR({ value }) {
  const [src, setSrc] = useState('');
  useEffect(() => {
    let live = true;
    if (value)
      QRCode.toDataURL(value, { width: 300, margin: 2 }).then((url) => {
        if (live) setSrc(url);
      });
    return () => {
      live = false;
    };
  }, [value]);
  return src && value ? <img width="180" height="180" src={src} alt="QR code" /> : null;
}
function bankQR(bank, due) {
  if (!bank || !due) return '';
  const field = (tag, value) => tag + String(value.length).padStart(2, '0') + value;
  const account = field('00', bank.bin) + field('01', bank.account);
  const merchant = field('00', 'A000000727') + field('01', account) + field('02', 'QRIBFTTA');
  const body = '000201010212' + field('38', merchant) + '5303704' + field('54', String(due)) + '5802VN6304';
  let crc = 65535;
  for (const char of body) {
    crc ^= char.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) crc = ((crc << 1) ^ (crc & 32768 ? 4129 : 0)) & 65535;
  }
  return body + crc.toString(16).padStart(4, '0').toUpperCase();
}
export function ReceiptPage() {
  const { token } = useParams();
  const [order, setOrder] = useState(null);
  useEffect(() => {
    fetch(API_BASE_URL + '/receipt/' + token)
      .then((r) => (r.ok ? r.json() : null))
      .then(setOrder)
      .catch(() => setOrder(null));
  }, [token]);
  return order ? (
    <main className="ticket">
      <h2>CS Chain</h2>
      <p>
        {order.branch} · CS-{order.id}
      </p>
      <small>{new Date(order.created_at).toLocaleString('en-GB')}</small>
      {order.items.map((i, k) => (
        <p key={k}>
          {i.name}
          <br />
          {i.quantity} × {money(i.price)}
        </p>
      ))}
      Discount {money(order.discount)}
      <h3>{money(order.total_amount)}</h3>
      <p>
        {order.method} · {order.payment} · {order.status}
      </p>
      Refunded {money(order.refunded)}
      <div>
        <QR value={location.href} />
      </div>
      <button onClick={() => window.print()}>Print / PDF</button>
    </main>
  ) : (
    <p>Looking up receipt…</p>
  );
}
export function Display() {
  const { channel } = useParams();
  const [sale, setSale] = useState({});
  useEffect(() => {
    const bc = new BroadcastChannel(channel);
    let timer;
    bc.onmessage = (e) => {
      setSale(e.data);
      clearTimeout(timer);
      timer = setTimeout(() => setSale({}), 6000);
    };
    return () => {
      bc.close();
      clearTimeout(timer);
    };
  }, [channel]);
  return (
    <main className="main-content">
      <h1>CS Chain</h1>
      <div className="cs-card p-4">
        {sale.items?.map((i, k) => (
          <h3 key={k} className="between">
            {i.name} × {i.quantity}
            <span>{money(i.price * i.quantity)}</span>
          </h3>
        ))}
        {sale.discount > 0 && <p>Discount {money(sale.discount)}</p>}
        <h2>{sale.message || (sale.items?.length ? 'Total ' + money(sale.due) : 'Welcome')}</h2>
        <QR value={sale.qr} />
      </div>
    </main>
  );
}
export function Scanner({ close, scan }) {
  const video = useRef();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true,
      controls;
    import('@zxing/browser')
      .then(async ({ BrowserMultiFormatReader }) => {
        if (!live) return;
        controls = await new BrowserMultiFormatReader().decodeFromVideoDevice(
          undefined,
          video.current,
          (result, err, ctrl) => {
            if (result && live) {
              live = false;
              ctrl.stop();
              scan(result.getText());
              close();
            }
          },
        );
        if (!live) controls.stop();
      })
      .catch(() => setError('Camera unavailable. Use USB scanner or enter barcode.'));
    return () => {
      live = false;
      controls?.stop();
    };
  }, [scan, close]);
  return (
    <section className="print-sheet">
      <video style={{ width: '100%' }} ref={video} />
      {error}
      <button onClick={close}>Close camera</button>
    </section>
  );
}
export function Payment({ items, store, busy, checkout, close, bank, displayRef, error }) {
  const dialog = useRef(null);
  const [method, setMethod] = useState('cash'),
    [cash, setCash] = useState(''),
    [reference, setReference] = useState(''),
    [notes, setNotes] = useState(''),
    [phone, setPhone] = useState(''),
    [code, setCode] = useState(''),
    [points, setPoints] = useState('');
  const [quote, setQuote] = useState(null),
    [message, setMessage] = useState('');
  const quoteKey = JSON.stringify({ phone, code, points });
  const current = quote?.key === quoteKey ? quote : null;
  useEffect(() => {
    dialog.current.showModal();
    return () => {
      displayRef.current = null;
    };
  }, [displayRef]);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(async () => {
      try {
        let member;
        if (phone) {
          const lookup = await apiFetch('/work/customers?phone=' + encodeURIComponent(phone));
          member = (await lookup.json()).members?.[0];
          if (!member) throw Error('Member not found');
        }
        const body = {
          store_id: store,
          items: items.map((p) => ({ product_id: p.id, quantity: p.quantity })),
          customer_id: member?.id,
          code,
          points,
        };
        const r = await apiFetch('/orders/quote', { method: 'POST', body: JSON.stringify(body) });
        const data = await r.json();
        if (!r.ok) throw Error(data.message);
        if (active) {
          setQuote({ ...data, key: quoteKey, body, member });
          setMessage('');
        }
      } catch (err) {
        if (active) {
          setMessage(err.message);
          setQuote(null);
        }
      }
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [items, store, code, phone, points, quoteKey]);
  const qr = method === 'transfer' ? bankQR(bank, current?.due) : '';
  useEffect(() => {
    displayRef.current = current ? { discount: current.discount, due: current.due, qr } : null;
  }, [current, qr, displayRef]);
  return (
    <dialog
      className="work-dialog"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (current) checkout({ ...current.body, method, cash, reference, notes, expected: current.due });
        }}
      >
        <h2>Take payment</h2>
        <label>
          Member phone
          <input
            type="tel"
            className="form-control"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        {current?.member && (
          <small>
            {current.member.name} · {current.member.tier} · {current.member.points} points
          </small>
        )}
        <div className="between">
          <label>
            Voucher
            <input className="form-control" value={code} onChange={(e) => setCode(e.target.value)} />
          </label>
          <label>
            Redeem points
            <input
              className="form-control"
              type="number"
              min="0"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
            />
          </label>
        </div>
        <label>
          Note
          <input className="form-control" value={notes} onChange={(e) => setNotes(e.target.value)} />
        </label>
        <label>
          Method
          <select className="form-select" value={method} onChange={(e) => setMethod(e.target.value)}>
            <option value="cash">Cash</option>
            <option value="transfer">Bank transfer</option>
            <option value="vnpay">VNPay Sandbox</option>
          </select>
        </label>
        {method === 'cash' && (
          <label>
            Cash received
            <input
              type="number"
              min={current?.due}
              className="form-control"
              value={cash}
              placeholder="Exact amount"
              onChange={(e) => setCash(e.target.value)}
            />
          </label>
        )}
        {method === 'transfer' && (
          <>
            <QR value={qr} />
            <label>
              Verified bank transaction reference
              <input
                className="form-control"
                required
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </label>
          </>
        )}
        {method === 'vnpay' && (
          <small>Creates a pending order. Payment requires confirmation from VNPay.</small>
        )}
        {current && (
          <div>
            Subtotal {money(current.total)} · Discount {money(current.discount)}
            <h3>Total {money(current.due)}</h3>
            {method === 'cash' && cash && <span>Change {money(cash - current.due)}</span>}
          </div>
        )}
        {(message || error) && <p role="alert">{message || error}</p>}
        <footer>
          <button type="button" className="btn-ghost-cs" disabled={busy} onClick={close}>
            Back
          </button>
          <button disabled={!current || busy} className="btn-primary-cs">
            Confirm payment
          </button>
        </footer>
      </form>
    </dialog>
  );
}
