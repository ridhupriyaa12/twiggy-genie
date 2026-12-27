import React, { useEffect, useRef, useState } from 'react';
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
  const [copyError, setCopyError] = useState(false);
  const modalRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      if (event.key === 'Tab' && modalRef.current) {
        const focusable = Array.from(modalRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        ));
        if (!focusable.length) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    const previousFocus = document.activeElement as HTMLElement | null;
    window.addEventListener('keydown', onKeyDown);
    modalRef.current?.querySelector<HTMLElement>('button')?.focus();
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previousFocus?.focus();
    };
  }, [onClose]);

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
            Authorization: 'Bearer <YOUR_PRIVATE_TOKEN>',
          },
        },
      },
    },
    null,
    2
  );

  const copyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(mcpUrl);
      setCopied(true);
      setCopyError(false);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopyError(true);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div ref={modalRef} className={`modal ${mode === 'mcp' ? 'mcp-modal' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h3 id="modal-title">{mode === 'mcp' ? 'Connect to Twiggy Genie MCP' : 'Profile & Safety Guardrails'}</h3>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {mode === 'mcp' ? (
          <div className="mcp-content">
            <p className="mcp-intro">Connect a compatible assistant to search restaurants, view menus, manage a cart, preview orders, and track confirmed simulated orders.</p>
            <ol className="mcp-steps">
              <li>Copy the endpoint below into your MCP client.</li>
              <li>For a temporary demo token, send a <code>POST</code> request to <code>{API_BASE || window.location.origin}/api/eval/token</code>. Leave allergens empty when none were specified.</li>
              <li>Review each order preview and explicitly confirm before placement.</li>
            </ol>
            <div className="mcp-endpoint-label">Streamable HTTP endpoint</div>
            <div className="mcp-endpoint-row">
              <code className="mcp-endpoint">{mcpUrl}</code>
              <button type="button" className="btn btn-secondary" onClick={copyEndpoint} aria-label="Copy MCP endpoint">
                {copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy endpoint'}
              </button>
            </div>
            {copyError && <p className="mcp-copy-error" role="status">Clipboard access failed. Select and copy the endpoint above.</p>}
            <div className="alert alert-warn mcp-warning" role="note">Keep bearer tokens private. This panel never displays your active session credential. Catalog and allergen verification are simulated demo data and do not establish real-world allergy safety.</div>
            <div className="mcp-tools"><strong>Available tools</strong><p>Restaurant search · Menus · Cart · Order preview · Confirmed placement · Tracking · Cancellation</p></div>
            <div className="code-block">{mcpConfigSnippet}</div>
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
              <label>Allergens to avoid (optional)</label>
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
