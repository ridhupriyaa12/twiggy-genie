import React, { useState } from 'react';
import { ShoppingBag, Trash2, AlertTriangle, CheckCircle2, ShieldCheck, Clock } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Cart, Order, OrderPreview } from '../types';

interface Props {
  token: string;
  cart: Cart | null;
  preview: OrderPreview | null;
  onCartChange: (cart: Cart) => void;
  onPreviewChange: (p: OrderPreview | null) => void;
  onOrderPlaced: (o: Order) => void;
}

export const CartPanel: React.FC<Props> = ({
  token,
  cart,
  preview,
  onCartChange,
  onPreviewChange,
  onOrderPlaced,
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hvStep, setHvStep] = useState(false);
  const [hvChecked, setHvChecked] = useState(false);

  const updateQty = async (dishId: string, quantity: number) => {
    setBusy(true);
    setError(null);
    try {
      const updated = quantity <= 0 ? await api.removeCartItem(token, dishId) : await api.updateCartItem(token, dishId, quantity);
      onCartChange(updated);
      onPreviewChange(null);
      setHvStep(false);
      setHvChecked(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update cart.');
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.clearCart(token);
      onCartChange(updated);
      onPreviewChange(null);
      setHvStep(false);
      setHvChecked(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to clear cart.');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    setBusy(true);
    setError(null);
    setHvStep(false);
    setHvChecked(false);
    try {
      const p = await api.previewOrder(token);
      onPreviewChange(p);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Order preview failed.');
    } finally {
      setBusy(false);
    }
  };

  const handlePlaceOrder = async () => {
    if (!preview) return;
    if (preview.requires_high_value_confirmation && !hvStep) {
      setHvStep(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const order = await api.placeOrder(
        token,
        preview.confirmation_id,
        preview.requires_high_value_confirmation && hvChecked,
        preview.high_value_confirmation_code
      );
      onOrderPlaced(order);
      onPreviewChange(null);
      setHvStep(false);
      setHvChecked(false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Order placement failed.');
    } finally {
      setBusy(false);
    }
  };

  const isEmpty = !cart || cart.empty || cart.items.length === 0;

  return (
    <aside className="panel cart-panel" aria-label="Live cart">
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <ShoppingBag size={18} color="var(--accent)" />
          <h2 style={{ margin: 0, fontSize: '1.02rem' }}>Live Cart</h2>
        </div>
        {!isEmpty && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={handleClear} disabled={busy}>
            <Trash2 size={14} /> Clear
          </button>
        )}
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {isEmpty ? (
        <div style={{ padding: '28px 10px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '0.88rem' }}>
          <ShoppingBag size={28} style={{ opacity: 0.3, marginBottom: 8 }} />
          <div>Your cart is empty.</div>
          <div style={{ fontSize: '0.8rem', color: 'var(--ink-faint)', marginTop: 4 }}>
            Ask Genie for recommendations or browse the menu to add safe dishes.
          </div>
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
            <strong style={{ fontSize: '0.88rem' }}>{cart.restaurant_name}</strong>
            <span className="tag tag-neutral mono">{cart.restaurant_id}</span>
          </div>

          {cart.restaurant_is_open === false && (
            <div className="alert alert-error">
              <AlertTriangle size={15} />
              <span>This restaurant is closed and cannot accept orders.</span>
            </div>
          )}

          <div>
            {cart.items.map((item) => (
              <div key={item.dish_id} className="cart-item">
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: '0.86rem' }}>{item.dish_name}</div>
                  <div style={{ display: 'flex', gap: 5, alignItems: 'center', marginTop: 3, flexWrap: 'wrap' }}>
                    <span className={`tag tag-${item.veg_type}`}>{item.veg_type}</span>
                    {item.jain_friendly && <span className="tag tag-jain">jain</span>}
                    <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>
                      ₹{item.unit_price} each
                    </span>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
                  <div className="qty-control">
                    <button type="button" onClick={() => updateQty(item.dish_id, item.quantity - 1)} disabled={busy} aria-label="Decrease quantity">−</button>
                    <span>{item.quantity}</span>
                    <button type="button" onClick={() => updateQty(item.dish_id, item.quantity + 1)} disabled={busy} aria-label="Increase quantity">+</button>
                  </div>
                  <strong style={{ fontSize: '0.84rem' }}>₹{item.line_total}</strong>
                </div>
              </div>
            ))}
          </div>

          <div className="bill-rows">
            <div className="bill-row"><span>Subtotal</span><span>₹{cart.subtotal}</span></div>
            <div className="bill-row">
              <span>Delivery ({cart.distance_km} km)</span>
              <span>{cart.delivery_fee === 0 ? 'FREE' : `₹${cart.delivery_fee}`}</span>
            </div>
            <div className="bill-row"><span>Platform fee</span><span>₹{cart.platform_fee}</span></div>
            <div className="bill-row"><span>GST (5%)</span><span>₹{cart.gst}</span></div>
            <div className="bill-row total"><span>Payable Total</span><span>₹{cart.total}</span></div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: '0.76rem', color: 'var(--ink-faint)' }}>
              <Clock size={12} />
              <span>ETA ~{cart.eta_minutes} min ({cart.distance_source === 'haversine_coordinates' ? 'GPS distance' : 'city-center fallback'})</span>
            </div>
          </div>

          {!cart.within_budget && cart.budget !== null && (
            <div className="alert alert-warn">
              <AlertTriangle size={15} />
              <span>Payable total ₹{cart.total} exceeds your ₹{cart.budget} budget.</span>
            </div>
          )}

          {cart.requires_high_value_confirmation && (
            <div className="alert alert-warn">
              <ShieldCheck size={15} />
              <span>Total exceeds ₹{cart.high_value_threshold_inr}. Two-step explicit confirmation required.</span>
            </div>
          )}

          {!preview ? (
            <button
              id="preview-order-btn"
              type="button"
              className="btn btn-primary btn-full"
              onClick={handlePreview}
              disabled={busy || cart.restaurant_is_open === false}
            >
              {busy ? 'Validating...' : 'Preview Order & Lock Price'}
            </button>
          ) : (
            <div style={{ background: 'var(--surface-warm)', border: '1px solid var(--border-strong)', borderRadius: 12, padding: 12 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.82rem', fontWeight: 700, color: 'var(--veg)', marginBottom: 6 }}>
                <CheckCircle2 size={15} />
                <span>Confirmation ready</span>
              </div>
              <div className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-muted)', wordBreak: 'break-all', marginBottom: 8 }}>
                ID: {preview.confirmation_id}
              </div>
              <div style={{ fontSize: '0.8rem', color: 'var(--ink-muted)', marginBottom: 10 }}>
                Total: <strong>₹{preview.total}</strong> · ETA: <strong>{preview.eta_minutes} min</strong> · {preview.delivery_city}
              </div>

              {preview.requires_high_value_confirmation && hvStep && (
                <div className="alert alert-warn" style={{ flexDirection: 'column', gap: 8 }}>
                  <strong>High-value confirmation (&gt; ₹{preview.high_value_threshold_inr})</strong>
                  <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start', cursor: 'pointer', fontSize: '0.8rem' }}>
                    <input
                      type="checkbox"
                      checked={hvChecked}
                      onChange={(e) => setHvChecked(e.target.checked)}
                    />
                    <span>I explicitly confirm placing this ₹{preview.total} order above ₹{preview.high_value_threshold_inr}.</span>
                  </label>
                </div>
              )}

              <button
                id="place-order-confirm-btn"
                type="button"
                className="btn btn-primary btn-full"
                onClick={handlePlaceOrder}
                disabled={busy || (preview.requires_high_value_confirmation && hvStep && !hvChecked)}
              >
                {busy
                  ? 'Placing order...'
                  : preview.requires_high_value_confirmation && !hvStep
                    ? `Yes, Continue (₹${preview.total} > ₹2,000)`
                    : `Confirm & Place Order (₹${preview.total})`}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-full"
                style={{ marginTop: 6 }}
                onClick={() => { onPreviewChange(null); setHvStep(false); setHvChecked(false); }}
              >
                Cancel preview
              </button>
            </div>
          )}
        </>
      )}
    </aside>
  );
};
