import React, { useState } from 'react';
import { ShieldCheck, Sparkles, Plug, Utensils } from 'lucide-react';
import { api, ApiError } from '../api';
import type { AuthResponse, DietType } from '../types';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Chennai', 'Pune'];
const ALLERGENS = ['peanut', 'tree_nut', 'dairy', 'gluten', 'soy', 'egg', 'shellfish'];
const DIETS: { value: DietType; label: string }[] = [
  { value: 'veg', label: 'Veg' },
  { value: 'jain', label: 'Jain' },
  { value: 'eggetarian', label: 'Eggetarian' },
  { value: 'nonveg', label: 'Non-Veg' },
];

interface Props {
  onAuthenticated: (res: AuthResponse) => void;
}

export const AuthScreen: React.FC<Props> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'signup'>('signup');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [diet, setDiet] = useState<DietType>('veg');
  const [allergens, setAllergens] = useState<string[]>(['peanut']);
  const [city, setCity] = useState('Bengaluru');
  const [address, setAddress] = useState('');
  const [budget, setBudget] = useState('500');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggleAllergen = (a: string) => {
    setAllergens((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        const res = await api.login(email.trim(), password);
        onAuthenticated(res);
      } else {
        const parsedBudget = budget.trim() ? Number(budget) : null;
        const res = await api.signup({
          email: email.trim(),
          password,
          full_name: fullName.trim() || 'Twiggy Diner',
          diet,
          allergens,
          city,
          address: address.trim(),
          budget: parsedBudget && Number.isFinite(parsedBudget) ? parsedBudget : null,
        });
        onAuthenticated(res);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to authenticate. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleInstantDemo = async () => {
    setError(null);
    setLoading(true);
    try {
      const parsedBudget = budget.trim() ? Number(budget) : 500;
      const res = await api.evalToken({
        diet,
        allergens,
        city,
        address: address.trim() || `${city} City Center`,
        budget: parsedBudget && Number.isFinite(parsedBudget) ? parsedBudget : 500,
      });
      onAuthenticated(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create demo session.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <aside className="auth-hero">
        <div className="brand-mark">
          <div className="brand-dot">
            <Utensils size={18} />
          </div>
          <span>Twiggy Genie</span>
        </div>

        <div style={{ margin: '48px 0' }}>
          <h1>Order food from any AI assistant, over MCP.</h1>
          <p>
            A commerce backend, remote Streamable HTTP MCP server, and streaming AI concierge
            with deterministic dietary, allergen, budget, and confirmation guardrails enforced in code.
          </p>
          <div className="hero-points">
            <div className="hero-point">
              <ShieldCheck size={18} className="hero-point-icon" />
              <span>Strict server-side enforcement for Veg, Jain, Eggetarian, Non-Veg, and 7 allergen groups.</span>
            </div>
            <div className="hero-point">
              <Plug size={18} className="hero-point-icon" />
              <span>Real official MCP SDK server at <span className="mono">/mcp</span> with bearer auth and 8 typed tools.</span>
            </div>
            <div className="hero-point">
              <Sparkles size={18} className="hero-point-icon" />
              <span>Single-use confirmation IDs plus extra confirmation above ₹2,000.</span>
            </div>
          </div>
        </div>

        <div style={{ fontSize: '0.8rem', color: '#a89c92' }}>
          120 restaurants · 3,000 dishes · 6 Indian cities · Built for IndiaAI Open Challenge
        </div>
      </aside>

      <main className="auth-panel">
        <div className="auth-card">
          <div className="tab-switch">
            <button
              id="tab-signup"
              type="button"
              className={mode === 'signup' ? 'active' : ''}
              onClick={() => { setMode('signup'); setError(null); }}
            >
              Create Account
            </button>
            <button
              id="tab-login"
              type="button"
              className={mode === 'login' ? 'active' : ''}
              onClick={() => { setMode('login'); setError(null); }}
            >
              Sign In
            </button>
          </div>

          {error && <div className="alert alert-error">{error}</div>}

          <form onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <div className="field">
                <label htmlFor="auth-name">Full name</label>
                <input
                  id="auth-name"
                  type="text"
                  placeholder="Aarav Sharma"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                />
              </div>
            )}

            <div className="field">
              <label htmlFor="auth-email">Email</label>
              <input
                id="auth-email"
                type="email"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="field">
              <label htmlFor="auth-password">Password</label>
              <input
                id="auth-password"
                type="password"
                placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={mode === 'signup' ? 6 : 1}
                required
              />
            </div>

            {mode === 'signup' && (
              <>
                <div className="field-row">
                  <div className="field">
                    <label htmlFor="auth-diet">Dietary preference</label>
                    <select id="auth-diet" value={diet} onChange={(e) => setDiet(e.target.value as DietType)}>
                      {DIETS.map((d) => (
                        <option key={d.value} value={d.value}>{d.label}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="auth-city">City</label>
                    <select id="auth-city" value={city} onChange={(e) => setCity(e.target.value)}>
                      {CITIES.map((c) => (
                        <option key={c} value={c}>{c}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="field-row">
                  <div className="field">
                    <label htmlFor="auth-budget">Default budget (₹, optional)</label>
                    <input
                      id="auth-budget"
                      type="number"
                      min={50}
                      max={50000}
                      placeholder="500"
                      value={budget}
                      onChange={(e) => setBudget(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="auth-address">Delivery area (optional)</label>
                    <input
                      id="auth-address"
                      type="text"
                      placeholder="Indiranagar"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                    />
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
              </>
            )}

            <button id="auth-submit-btn" type="submit" className="btn btn-primary btn-full" disabled={loading}>
              {loading ? 'Please wait...' : mode === 'signup' ? 'Create Account & Start' : 'Sign In'}
            </button>
          </form>

          <div style={{ textAlign: 'center', margin: '14px 0', color: 'var(--ink-faint)', fontSize: '0.8rem' }}>
            or test immediately with an isolated eval profile
          </div>

          <button
            id="demo-eval-btn"
            type="button"
            className="btn btn-secondary btn-full"
            onClick={handleInstantDemo}
            disabled={loading}
          >
            <Sparkles size={15} />
            Launch Instant Sandbox Profile ({diet}, {city})
          </button>
        </div>
      </main>
    </div>
  );
};
