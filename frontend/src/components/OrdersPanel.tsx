import React, { useEffect, useState } from 'react';
import { RefreshCw, XCircle, PackageCheck, Clock, ShieldCheck } from 'lucide-react';
import { api, ApiError, getApiUrl } from '../api';
import type { Order } from '../types';

const STAGES = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];

interface Props {
  token: string;
  orders: Order[];
  onOrdersUpdate: (orders: Order[]) => void;
}

export const OrdersPanel: React.FC<Props> = ({ token, orders, onOrdersUpdate }) => {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = async () => {
    try {
      const res = await api.listOrders(token);
      onOrdersUpdate(res.orders);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to refresh orders.');
    }
  };

  // Subscribe to SSE live status stream for active (non-final) orders
  useEffect(() => {
    const active = orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
    if (active.length === 0) return;

    const sources = active.map((ord) => {
      const url = getApiUrl(`/api/orders/${encodeURIComponent(ord.order_id)}/stream?token=${encodeURIComponent(token)}`);
      const es = new EventSource(url);
      es.addEventListener('status', (evt) => {
        try {
          const updated: Order = JSON.parse((evt as MessageEvent).data);
          onOrdersUpdate(
            orders.map((existing) => (existing.order_id === updated.order_id ? updated : existing))
          );
        } catch {
          // ignore malformed heartbeat
        }
      });
      return es;
    });

    const interval = setInterval(refresh, 8000);
    return () => {
      sources.forEach((es) => es.close());
      clearInterval(interval);
    };
  }, [orders.map((o) => `${o.order_id}:${o.status}`).join('|'), token]);

  const handleCancel = async (orderId: string) => {
    setBusyId(orderId);
    setError(null);
    try {
      await api.cancelOrder(token, orderId, 'Cancelled via web app');
      await refresh();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not cancel order.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div style={{ maxWidth: 880, margin: '0 auto' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.25rem' }}>Orders &amp; Live Tracking</h2>
          <div style={{ fontSize: '0.82rem', color: 'var(--ink-muted)' }}>
            Timestamp-backed simulator persists status across restarts. Cancellation allowed in PLACED or ACCEPTED stages.
          </div>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={refresh}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {orders.length === 0 ? (
        <div className="panel" style={{ padding: 48, textAlign: 'center', color: 'var(--ink-muted)' }}>
          <PackageCheck size={34} style={{ opacity: 0.3, marginBottom: 10 }} />
          <div style={{ fontWeight: 600 }}>No orders placed yet.</div>
          <div style={{ fontSize: '0.86rem', marginTop: 4 }}>Preview and confirm a cart from Genie Chat or Browse Menu to track it live here.</div>
        </div>
      ) : (
        orders.map((ord) => (
          <div key={ord.order_id} className="panel order-card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: '1.05rem' }}>{ord.restaurant_name}</strong>
                  <span className="tag tag-neutral mono">{ord.order_id}</span>
                  {ord.high_value_confirmed && (
                    <span className="tag tag-jain"><ShieldCheck size={11} /> 2-step confirmed</span>
                  )}
                </div>
                <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginTop: 4, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}><Clock size={12} /> ETA ~{ord.eta_minutes} min</span>
                  <span>{ord.delivery_address}</span>
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span className={`tag ${ord.status === 'CANCELLED' ? 'tag-nonveg' : ord.status === 'DELIVERED' ? 'tag-veg' : 'tag-accent'}`}>
                  {ord.status.replace(/_/g, ' ')}
                </span>
                {ord.cancellable && (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => handleCancel(ord.order_id)}
                    disabled={busyId === ord.order_id}
                  >
                    <XCircle size={13} /> {busyId === ord.order_id ? 'Cancelling...' : 'Cancel'}
                  </button>
                )}
              </div>
            </div>

            {ord.status !== 'CANCELLED' && (
              <div className="timeline">
                {STAGES.map((stage, idx) => {
                  const reached = idx <= ord.stage_index;
                  return (
                    <div key={stage} className={`timeline-step ${reached ? 'reached' : ''}`}>
                      <div className="timeline-bar" />
                      <span>{stage.replace(/_/g, ' ')}</span>
                    </div>
                  );
                })}
              </div>
            )}

            <div style={{ borderTop: '1px solid var(--border)', paddingTop: 10, marginTop: 8, fontSize: '0.84rem' }}>
              {ord.items.map((item) => (
                <div key={`${ord.order_id}-${item.dish_id}`} style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span>{item.quantity}× {item.dish_name} <span className="mono" style={{ color: 'var(--ink-faint)', fontSize: '0.74rem' }}>({item.dish_id})</span></span>
                  <span>₹{item.line_total}</span>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, marginTop: 8, paddingTop: 6, borderTop: '1px dashed var(--border-strong)' }}>
                <span>Total paid (incl. delivery ₹{ord.delivery_fee}, fee ₹{ord.platform_fee}, GST ₹{ord.gst})</span>
                <span>₹{ord.total}</span>
              </div>
            </div>
          </div>
        ))
      )}
    </div>
  );
};
