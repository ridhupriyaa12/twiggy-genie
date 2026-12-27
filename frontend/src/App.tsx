import React, { useEffect, useState } from 'react';
import { MessageSquare, UtensilsCrossed, Package, Plug, User as UserIcon, LogOut, Utensils } from 'lucide-react';
import { api } from './api';
import type { AuthResponse, Cart, Order, OrderPreview, Profile } from './types';
import { AuthScreen } from './components/AuthScreen';
import { ChatPane } from './components/ChatPane';
import { CartPanel } from './components/CartPanel';
import { RestaurantBrowser } from './components/RestaurantBrowser';
import { OrdersPanel } from './components/OrdersPanel';
import { ProfileModal } from './components/ProfileModal';

const TOKEN_KEY = 'twiggy_genie_token';

type Tab = 'chat' | 'browse' | 'orders';

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [profile, setProfile] = useState<Profile | null>(null);
  const [cart, setCart] = useState<Cart | null>(null);
  const [preview, setPreview] = useState<OrderPreview | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [tab, setTab] = useState<Tab>('chat');
  const [modal, setModal] = useState<'profile' | 'mcp' | null>(null);
  const [llmConfigured, setLlmConfigured] = useState(true);
  const [booting, setBooting] = useState(Boolean(localStorage.getItem(TOKEN_KEY)));

  const hydrate = async (tok: string) => {
    try {
      const [p, c, o, h] = await Promise.all([
        api.getProfile(tok),
        api.getCart(tok),
        api.listOrders(tok),
        api.health().catch(() => ({ llm_configured: false })),
      ]);
      setProfile(p);
      setCart(c);
      setOrders(o.orders);
      setLlmConfigured(Boolean(h.llm_configured));
    } catch {
      localStorage.removeItem(TOKEN_KEY);
      setToken(null);
      setProfile(null);
    } finally {
      setBooting(false);
    }
  };

  useEffect(() => {
    if (token) {
      hydrate(token);
    } else {
      api.health().then((h) => setLlmConfigured(Boolean(h.llm_configured))).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!token) return;
    const timer = window.setInterval(() => {
      api.listOrders(token).then((res) => setOrders(res.orders)).catch(() => {});
    }, 5000);
    return () => window.clearInterval(timer);
  }, [token]);

  const handleAuthenticated = (res: AuthResponse) => {
    localStorage.setItem(TOKEN_KEY, res.token);
    setToken(res.token);
    setProfile(res.profile);
    setBooting(false);
    hydrate(res.token);
  };

  const handleLogout = async () => {
    if (token) {
      await api.logout(token).catch(() => {});
    }
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setProfile(null);
    setCart(null);
    setPreview(null);
    setOrders([]);
  };

  const handleOrderPlaced = (order: Order) => {
    setOrders((prev) => [order, ...prev.filter((o) => o.order_id !== order.order_id)]);
    if (token) api.getCart(token).then(setCart).catch(() => {});
    setTab('orders');
  };

  if (booting) {
    return (
      <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', color: 'var(--ink-muted)' }}>
        Loading Twiggy Genie...
      </div>
    );
  }

  if (!token || !profile) {
    return <AuthScreen onAuthenticated={handleAuthenticated} />;
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-mark">
          <div className="brand-dot"><Utensils size={16} /></div>
          <span>Twiggy Genie</span>
        </div>

        <nav className="nav-tabs" aria-label="Main navigation">
          <button
            id="nav-chat"
            type="button"
            className={`nav-tab ${tab === 'chat' ? 'active' : ''}`}
            onClick={() => setTab('chat')}
          >
            <MessageSquare size={15} /> Genie Chat
          </button>
          <button
            id="nav-browse"
            type="button"
            className={`nav-tab ${tab === 'browse' ? 'active' : ''}`}
            onClick={() => setTab('browse')}
          >
            <UtensilsCrossed size={15} /> Browse Menu
          </button>
          <button
            id="nav-orders"
            type="button"
            className={`nav-tab ${tab === 'orders' ? 'active' : ''}`}
            onClick={() => setTab('orders')}
          >
            <Package size={15} /> Orders
            {orders.length > 0 && <span className="badge-count">{orders.length}</span>}
          </button>
        </nav>

        <div className="topbar-right">
          <button
            id="open-mcp-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setModal('mcp')}
          >
            <Plug size={14} /> MCP
          </button>
          <button
            id="open-profile-btn"
            type="button"
            className="profile-pill"
            onClick={() => setModal('profile')}
          >
            <UserIcon size={14} color="var(--accent)" />
            <span>{profile.city}</span>
            <span className={`tag tag-${profile.diet}`}>{profile.diet}</span>
            {profile.budget && <span style={{ color: 'var(--ink-muted)' }}>₹{profile.budget}</span>}
          </button>
          <button
            id="logout-btn"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={handleLogout}
            title="Sign out"
          >
            <LogOut size={15} />
          </button>
        </div>
      </header>

      <main className="workspace">
        <div className="demo-notice" role="note">
          Demo experience: catalog, order placement, and delivery progress are simulated. Allergen details are demo data and cannot establish allergy safety; confirm ingredients and cross-contact with the restaurant.
        </div>
        {tab === 'chat' && (
          <div className="chat-layout">
            <ChatPane
              token={token}
              profile={profile}
              orders={orders}
              llmConfigured={llmConfigured}
              onCartUpdated={setCart}
              onPreviewUpdated={setPreview}
              onOrderUpdated={(ord) =>
                setOrders((prev) => [ord, ...prev.filter((o) => o.order_id !== ord.order_id)])
              }
            />
            <CartPanel
              token={token}
              cart={cart}
              preview={preview}
              onCartChange={setCart}
              onPreviewChange={setPreview}
              onOrderPlaced={handleOrderPlaced}
            />
          </div>
        )}

        {tab === 'browse' && (
          <div className="chat-layout">
            <RestaurantBrowser token={token} profile={profile} onCartChange={setCart} />
            <CartPanel
              token={token}
              cart={cart}
              preview={preview}
              onCartChange={setCart}
              onPreviewChange={setPreview}
              onOrderPlaced={handleOrderPlaced}
            />
          </div>
        )}

        {tab === 'orders' && (
          <OrdersPanel token={token} orders={orders} onOrdersUpdate={setOrders} />
        )}
      </main>

      {modal && (
        <ProfileModal
          token={token}
          profile={profile}
          mode={modal}
          onClose={() => setModal(null)}
          onSaved={(updated) => {
            setProfile(updated);
            setPreview(null);
            api.getCart(token).then(setCart).catch(() => {});
          }}
        />
      )}
    </div>
  );
}
