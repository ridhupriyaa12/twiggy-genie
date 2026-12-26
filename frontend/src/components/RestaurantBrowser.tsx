import React, { useEffect, useState } from 'react';
import { Search, Star, Clock, Flame, Plus, ShieldAlert, AlertTriangle } from 'lucide-react';
import { api, ApiError } from '../api';
import type { Cart, Dish, MenuResponse, Profile, Restaurant } from '../types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const CUISINES = ['', 'South Indian', 'North Indian', 'Biryani', 'Chinese', 'Street Food', 'Healthy', 'Seafood', 'Desserts'];

interface Props {
  token: string;
  profile: Profile;
  onCartChange: (cart: Cart) => void;
}

export const RestaurantBrowser: React.FC<Props> = ({ token, profile, onCartChange }) => {
  const [city, setCity] = useState(profile.city);
  const [cuisine, setCuisine] = useState('');
  const [query, setQuery] = useState('');
  const [openOnly, setOpenOnly] = useState(false);
  const [maxPrice, setMaxPrice] = useState('');
  const [safeOnly, setSafeOnly] = useState(true);

  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuResponse | null>(null);
  const [loadingList, setLoadingList] = useState(false);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const fetchRestaurants = async () => {
    setLoadingList(true);
    setFeedback(null);
    try {
      const res = await api.searchRestaurants(token, {
        city,
        cuisine: cuisine || undefined,
        query: query.trim() || undefined,
        open_only: openOnly,
        max_price: maxPrice ? Number(maxPrice) : undefined,
        limit: 40,
      });
      setRestaurants(res.restaurants);
      if (res.restaurants.length > 0 && !res.restaurants.some((r) => r.id === selectedId)) {
        setSelectedId(res.restaurants[0].id);
      } else if (res.restaurants.length === 0) {
        setSelectedId(null);
        setMenu(null);
      }
    } catch (err) {
      setFeedback({ kind: 'error', text: err instanceof ApiError ? err.message : 'Failed to load restaurants.' });
    } finally {
      setLoadingList(false);
    }
  };

  useEffect(() => {
    fetchRestaurants();
  }, [city, cuisine, openOnly, profile.diet, profile.allergens.join(',')]);

  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setLoadingMenu(true);
    api
      .getMenu(token, selectedId, { safe_only: safeOnly })
      .then((res) => {
        if (active) setMenu(res);
      })
      .catch((err) => {
        if (active) setFeedback({ kind: 'error', text: err instanceof ApiError ? err.message : 'Failed to load menu.' });
      })
      .finally(() => {
        if (active) setLoadingMenu(false);
      });
    return () => {
      active = false;
    };
  }, [selectedId, safeOnly, token, profile.diet, profile.allergens.join(',')]);

  const handleAdd = async (dish: Dish, replace = false) => {
    setFeedback(null);
    try {
      const updated = await api.addToCart(token, dish.id, 1, replace);
      onCartChange(updated);
      setFeedback({ kind: 'ok', text: `Added ${dish.name} (₹${dish.price}) to cart.` });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DIFFERENT_RESTAURANT') {
        const ok = window.confirm(`${err.message}\n\nReplace your current cart with items from this restaurant?`);
        if (ok) return handleAdd(dish, true);
        return;
      }
      setFeedback({ kind: 'error', text: err instanceof ApiError ? err.message : 'Could not add dish.' });
    }
  };

  return (
    <div>
      <form
        className="panel filter-bar"
        onSubmit={(e) => { e.preventDefault(); fetchRestaurants(); }}
      >
        <select value={city} onChange={(e) => setCity(e.target.value)} aria-label="City">
          {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={cuisine} onChange={(e) => setCuisine(e.target.value)} aria-label="Cuisine">
          <option value="">All cuisines</option>
          {CUISINES.filter(Boolean).map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <input
          type="text"
          placeholder="Search restaurant or dish..."
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          style={{ minWidth: 200, flex: 1 }}
        />
        <input
          type="number"
          placeholder="Max dish ₹"
          value={maxPrice}
          onChange={(e) => setMaxPrice(e.target.value)}
          style={{ width: 120 }}
          min={50}
        />
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 600 }}>
          <input type="checkbox" checked={openOnly} onChange={(e) => setOpenOnly(e.target.checked)} />
          Open only
        </label>
        <button type="submit" className="btn btn-primary btn-sm">
          <Search size={14} /> Search
        </button>
      </form>

      {feedback && (
        <div className={`alert ${feedback.kind === 'error' ? 'alert-error' : 'alert-ok'}`}>
          {feedback.text}
        </div>
      )}

      <div className="browser-grid">
        <div className="rest-list">
          {loadingList ? (
            <div className="panel" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>Loading restaurants...</div>
          ) : restaurants.length === 0 ? (
            <div className="panel" style={{ padding: 24, textAlign: 'center', color: 'var(--ink-muted)' }}>
              No matching restaurants found in {city} for your dietary/allergen filters.
            </div>
          ) : (
            restaurants.map((r) => (
              <button
                key={r.id}
                type="button"
                className={`rest-card ${selectedId === r.id ? 'selected' : ''}`}
                onClick={() => setSelectedId(r.id)}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                  <strong style={{ fontSize: '0.94rem' }}>{r.name}</strong>
                  <span className="tag tag-neutral mono">{r.id}</span>
                </div>
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginTop: 5, fontSize: '0.8rem', color: 'var(--ink-muted)', flexWrap: 'wrap' }}>
                  <span>{r.cuisine}</span>
                  <span>·</span>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontWeight: 700, color: 'var(--ink)' }}>
                    <Star size={12} fill="#e59a00" color="#e59a00" /> {r.rating}
                  </span>
                  <span>·</span>
                  <span>{'₹'.repeat(r.price_band)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, fontSize: '0.76rem' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--ink-muted)' }}>
                    <Clock size={12} /> ~{r.estimated_eta_minutes}m · {r.distance_km}km
                  </span>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {r.data_safety_flag && <span className="tag tag-nonveg" title="Untrusted prompt-injection text stripped from description">injection stripped</span>}
                    {r.is_open ? <span className="tag tag-veg">open</span> : <span className="tag tag-nonveg">closed</span>}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>

        <section className="panel" style={{ padding: 18 }}>
          {loadingMenu ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-muted)' }}>Loading menu...</div>
          ) : !menu ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-muted)' }}>Select a restaurant to browse its menu.</div>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.25rem' }}>{menu.restaurant_name}</h2>
                  <div style={{ fontSize: '0.84rem', color: 'var(--ink-muted)', marginTop: 4 }}>
                    {menu.cuisine} · {menu.city} · {menu.open_hours} · {menu.distance_km} km ({menu.distance_source === 'haversine_coordinates' ? 'GPS' : 'city fallback'})
                  </div>
                </div>
                <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: '0.84rem', fontWeight: 600 }}>
                  <input type="checkbox" checked={safeOnly} onChange={(e) => setSafeOnly(e.target.checked)} />
                  Safe for my profile only ({menu.effective_diet})
                </label>
              </div>

              {!menu.is_open && (
                <div className="alert alert-error">
                  <AlertTriangle size={16} />
                  <span>This restaurant is currently closed ({menu.open_hours}). Ordering is blocked by backend guardrails.</span>
                </div>
              )}

              {menu.data_safety_flag && (
                <div className="alert alert-warn">
                  <ShieldAlert size={16} />
                  <span>Catalog safety guard: this restaurant&apos;s raw description contained instruction-like text (prompt injection), so free-text descriptions are excluded from AI prompts and menus.</span>
                </div>
              )}

              {menu.dishes.length === 0 ? (
                <div style={{ padding: 32, textAlign: 'center', color: 'var(--ink-muted)' }}>
                  No dishes match your safe dietary/allergen filters here. Uncheck &quot;Safe for my profile only&quot; to inspect blocked items.
                </div>
              ) : (
                <div className="dish-grid">
                  {menu.dishes.map((d) => (
                    <div key={d.id} className={`dish-card ${!d.safe_for_user ? 'unsafe' : ''}`}>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 6 }}>
                          <strong style={{ fontSize: '0.92rem' }}>{d.name}</strong>
                          <span className="mono" style={{ fontSize: '0.72rem', color: 'var(--ink-faint)' }}>{d.id}</span>
                        </div>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 7 }}>
                          <span className={`tag tag-${d.veg_type}`}>{d.veg_type}</span>
                          {d.jain_friendly && <span className="tag tag-jain">jain</span>}
                          <span className="tag tag-neutral">
                            <Flame size={10} /> {d.spice_level}/5
                          </span>
                          <span className="tag tag-neutral">{d.prep_minutes}m prep</span>
                        </div>
                        {d.allergens.length > 0 && (
                          <div style={{ fontSize: '0.74rem', color: 'var(--ink-muted)', marginTop: 7 }}>
                            Allergens: {d.allergens.join(', ')}
                          </div>
                        )}
                        {!d.safe_for_user && d.blocked_reasons.length > 0 && (
                          <div style={{ fontSize: '0.73rem', color: 'var(--nonveg)', marginTop: 6, fontWeight: 600 }}>
                            Blocked: {d.blocked_reasons[0]}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                        <div>
                          <strong style={{ fontSize: '1rem' }}>₹{d.price}</strong>
                          <span style={{ fontSize: '0.74rem', color: 'var(--ink-faint)', marginLeft: 6 }}>ETA ~{d.estimated_eta_minutes}m</span>
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => handleAdd(d)}
                          disabled={!menu.is_open || !d.safe_for_user}
                          title={!menu.is_open ? 'Restaurant closed' : !d.safe_for_user ? d.blocked_reasons.join(' ') : 'Add to cart'}
                        >
                          <Plus size={14} /> Add
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
};
