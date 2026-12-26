import React, { useState } from 'react';
import { X, Copy, Check } from 'lucide-react';
import { api, ApiError, API_BASE } from '../api';
import type { DietType, Profile } from '../types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];

interface Props {
  token: string;
  profile: Profile;
  onClose: () => void;
  onSaved: (p: Profile) => void;
  mode: 'profile' | 'mcp';
}

export const ProfileModal: React.FC<Props> = ({ token, profile, onClose, onSaved, mode }) => {
  const [diet, setDiet] = useState<DietType>(profile.diet);
  const [allergens, setAllergens] = useState<string[]>(profile.allergens);
  const [city, setCity] = useState(profile.city);
  const [address, setAddress] = useState(profile.address || '');
  const [budget, setBudget] = useState(profile.budget ? String(profile.budget) : '');
  const [lat, setLat] = useState(profile.lat !== null ? String(profile.lat) : '');
  const [lng, setLng] = useState(profile.lng !== null ? String(profile.lng) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const payload: any = {
        diet,
        allergens,
        city,
        address: address.trim(),
      };
      if (budget.trim()) payload.budget = Number(budget);
      else payload.clear_budget = true;

      if (lat.trim() && lng.trim()) {
        payload.lat = Number(lat);
        payload.lng = Number(lng);
      } else {
        payload.clear_coordinates = true;
      }

      const updated = await api.updateProfile(token, payload);
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to save profile.');
    } finally {
      setSaving(false);
    }
  };

  const mcpUrl = `${API_BASE || window.location.origin}/mcp`;
  const mcpConfigSnippet = JSON.stringify(
    {
      mcpServers: {
        'twiggy-genie': {
          url: mcpUrl,
          transport: 'streamable-http',
          headers: {
            Authorization: 'Bearer <YOUR_TOKEN_FROM_POST_/api/eval/token>',
          },
        },
      },
    },
    null,
    2
  );

  const copyConfig = async () => {
    await navigator.clipboard.writeText(mcpConfigSnippet);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3>{mode === 'mcp' ? 'Connect External MCP Client' : 'Profile & Safety Guardrails'}</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {mode === 'mcp' ? (
          <div>
            <p style={{ fontSize: '0.88rem', color: 'var(--ink-muted)', lineHeight: 1.55, marginTop: 0 }}>
              Twiggy Genie exposes an official Streamable HTTP MCP server at <span className="mono">{mcpUrl}</span> with
              bearer authentication and 8 exact tools: <span className="mono">search_restaurants</span>,{' '}
              <span className="mono">get_menu</span>, <span className="mono">add_to_cart</span>,{' '}
              <span className="mono">view_cart</span>, <span className="mono">preview_order</span>,{' '}
              <span className="mono">place_order</span>, <span className="mono">track_order</span>, and{' '}
              <span className="mono">cancel_order</span>.
            </p>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: '0.82rem' }}>Client JSON configuration</strong>
              <button type="button" className="btn btn-secondary btn-sm" onClick={copyConfig}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="code-block">{mcpConfigSnippet}</div>
            <strong style={{ fontSize: '0.82rem' }}>Mint a fresh evaluation token</strong>
            <div className="code-block">{`curl -X POST ${API_BASE || window.location.origin}/api/eval/token \\
  -H "Content-Type: application/json" \\
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'`}</div>
            <div className="alert alert-warn" style={{ marginTop: 12 }}>
              Your active session bearer token is intentionally hidden here. Use your own freshly issued token for external MCP clients.
            </div>
          </div>
        ) : (
          <form onSubmit={handleSave}>
            {error && <div className="alert alert-error">{error}</div>}
            <div className="field-row">
              <div className="field">
                <label htmlFor="prof-diet">Diet</label>
                <select id="prof-diet" value={diet} onChange={(e) => setDiet(e.target.value as DietType)}>
                  <option value="veg">Veg (excludes egg &amp; nonveg)</option>
                  <option value="jain">Jain (veg + jain_friendly)</option>
                  <option value="eggetarian">Eggetarian (veg + egg)</option>
                  <option value="nonveg">Non-Veg (all allowed)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="prof-city">City</label>
                <select id="prof-city" value={city} onChange={(e) => setCity(e.target.value)}>
                  {CITIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
            </div>

            <div className="field">
              <label>Allergens to strictly avoid</label>
              <div className="chip-group">
                {ALLERGENS.map((a) => (
                  <button
                    type="button"
                    key={a}
                    className={`chip ${allergens.includes(a) ? 'selected' : ''}`}
                    onClick={() => toggleAllergen(a)}
                  >
                    {a.replace('_', ' ')}
                  </button>
                ))}
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="prof-budget">Default budget cap (₹)</label>
                <input
                  id="prof-budget"
                  type="number"
                  min={50}
                  max={50000}
                  placeholder="No limit"
                  value={budget}
                  onChange={(e) => setBudget(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="prof-address">Delivery address</label>
                <input
                  id="prof-address"
                  type="text"
                  placeholder="Indiranagar, 100 Feet Rd"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                />
              </div>
            </div>

            <div className="field-row">
              <div className="field">
                <label htmlFor="prof-lat">Latitude (optional)</label>
                <input id="prof-lat" type="number" step="any" placeholder="City fallback if blank" value={lat} onChange={(e) => setLat(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="prof-lng">Longitude (optional)</label>
                <input id="prof-lng" type="number" step="any" placeholder="City fallback if blank" value={lng} onChange={(e) => setLng(e.target.value)} />
              </div>
            </div>

            <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginBottom: 14 }}>
              Changing diet, allergens, city, or coordinates automatically invalidates any active order confirmation ID so you always re-preview safely.
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button>
              <button id="save-profile-btn" type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
