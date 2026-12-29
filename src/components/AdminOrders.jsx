import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { commerceRequest, formatPrice } from '../lib/commerceClient.js';

const date = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' });

export default function AdminOrders({ session }) {
  const [page, setPage] = useState(0);
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState(null);
  const [setup, setSetup] = useState('');
  async function prepareOffer() {
    setSetup('Checking Fireguard…');
    try {
      const offer = await commerceRequest('prepare-offer', { session, body: {} });
      setSetup(`Fireguard is ${offer.active ? 'active' : 'inactive'} at ${formatPrice(offer.unit_amount)} per unit.`);
    } catch (error) {
      setSetup(error.message);
    }
  }
  const current = result?.page === page && result?.reload === reload ? result : null;

  useEffect(() => {
    const control = new AbortController();
    async function load() {
      try {
        const { orders, more } = await commerceRequest('admin-orders', { session, page, signal: control.signal });
        if (!control.signal.aborted) setResult({ page, reload, orders, more });
      } catch (error) {
        if (!control.signal.aborted) setResult({ page, reload, orders: [], more: false, error: error.message });
      }
    }
    void load();
    return () => control.abort();
  }, [page, reload, session]);

  return <section className="admin-records-panel">
    <div className="admin-record-toolbar">
      <div><h2>Orders</h2><span>Customers, payments and delivery details</span></div>
      <button className="admin-secondary-button" type="button" disabled={!current} onClick={() => setReload(value => value + 1)}><RefreshCw size={16} /> Refresh</button>
    </div>
    <div className="admin-record-list">
      {import.meta.env.OTTOCLICK_LIVE_PREVIEW &&
        <div className="admin-record-toolbar">
          <button type="button" className="admin-secondary-button" onClick={prepareOffer}>Check Fireguard offer</button>
          <span role="status">{setup}</span>
        </div>}
      {!current && <p className="admin-empty-state" role="status">Loading orders…</p>}
      {current?.error && <p className="admin-alert admin-alert-error" role="alert">{current.error}</p>}
      {current && !current.error && current.orders.length === 0 && <p className="admin-empty-state">No orders on this page.</p>}
      {current?.orders.map(order => {
        const address = order.shipping_address ?? {};
        return <article className="admin-record-row admin-order-row" key={order.id}>
          <div className="admin-record-copy">
            <h3>{order.product_title} × {order.quantity ?? 1} · {formatPrice(order.amount)}</h3>
            {order.purchase_type === 'individual' && <p>{order.quantity === 1 ? 'Individual unit' : 'Individual units'}</p>}
            {order.pack_size > 1 && <p>{order.pack_count} {order.pack_count === 1 ? 'pack' : 'packs'} of {order.pack_size}</p>}
            <p>{order.receipt_email || order.customer_email || order.customer_phone || address.phone} · {date.format(new Date(order.created_at))}</p>
            <p>Order {order.id}</p>
            <details>
              <summary>Delivery and payment details</summary>
              <p>{[address.name, address.phone].filter(Boolean).join(' · ')}</p>
              <p>{[address.address, address.city, address.state, address.pin, address.country].filter(Boolean).join(', ')}</p>
              {order.razorpay_payment_id && <p>Payment {order.razorpay_payment_id} · {date.format(new Date(order.paid_at))}</p>}
            </details>
          </div>
          <div className="admin-record-meta"><span className={order.paid_at ? 'admin-status-published' : 'admin-status-draft'}>{order.paid_at ? 'Paid' : 'Awaiting payment'}</span></div>
        </article>;
      })}
      {(page > 0 || current?.more) && <div className="admin-record-toolbar">
        <button className="admin-secondary-button" type="button" disabled={page === 0 || !current} onClick={() => setPage(value => value - 1)}>Previous</button>
        <span>Page {page + 1}</span>
        <button className="admin-secondary-button" type="button" disabled={!current?.more} onClick={() => setPage(value => value + 1)}>Next</button>
      </div>}
    </div>
  </section>;
}
