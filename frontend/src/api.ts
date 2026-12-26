import type {
  AuthResponse,
  Cart,
  ChatCard,
  DietType,
  MenuResponse,
  Order,
  OrderPreview,
  Profile,
  Restaurant,
  ToolTrace,
} from './types';

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

export function getApiUrl(path: string): string {
  return `${API_BASE}${path}`;
}

export class ApiError extends Error {
  code: string;
  status: number;
  details?: Record<string, unknown>;

  constructor(message: string, status: number, code = 'ERROR', details?: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(getApiUrl(path), { ...options, headers });
  const text = await res.text();
  let payload: any = null;
  try {
    payload = text ? JSON.parse(text) : null;
  } catch {
    payload = null;
  }
  if (!res.ok) {
    const errObj = payload?.detail?.error || payload?.error || {};
    const msg = errObj.message || payload?.detail || `Request failed (${res.status})`;
    throw new ApiError(typeof msg === 'string' ? msg : JSON.stringify(msg), res.status, errObj.code || 'HTTP_ERROR', errObj.details);
  }
  return payload as T;
}

export const api = {
  health: () => request<{ status: string; restaurants: number; dishes: number; llm_configured: boolean; groq_model: string }>('/health'),

  signup: (body: {
    email: string;
    password: string;
    full_name: string;
    diet: DietType;
    allergens: string[];
    city: string;
    address: string;
    budget: number | null;
  }) => request<AuthResponse>('/api/auth/signup', { method: 'POST', body: JSON.stringify(body) }),

  login: (email: string, password: string) =>
    request<AuthResponse>('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) }),

  evalToken: (body: { diet: DietType; allergens: string[]; city: string; budget: number | null; address?: string }) =>
    request<AuthResponse & { user_id: string }>('/api/eval/token', { method: 'POST', body: JSON.stringify(body) }),

  logout: (token: string) => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),

  getProfile: (token: string) => request<Profile>('/api/profile', {}, token),

  updateProfile: (token: string, updates: Partial<Profile> & { clear_budget?: boolean; clear_coordinates?: boolean }) =>
    request<Profile>('/api/profile', { method: 'PUT', body: JSON.stringify(updates) }, token),

  searchRestaurants: (
    token: string,
    params: Record<string, string | number | boolean | undefined>
  ) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    return request<{ restaurants: Restaurant[]; total_matching: number; effective_diet: string; avoid_allergens: string[] }>(
      `/api/restaurants?${qs.toString()}`,
      {},
      token
    );
  },

  getMenu: (token: string, restaurantId: string, params: Record<string, string | number | boolean | undefined> = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== '') qs.set(k, String(v));
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<MenuResponse>(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu${suffix}`, {}, token);
  },

  getCart: (token: string) => request<Cart>('/api/cart', {}, token),

  addToCart: (token: string, dishId: string, quantity = 1, replaceCart = false) =>
    request<Cart>(
      '/api/cart/items',
      { method: 'POST', body: JSON.stringify({ dish_id: dishId, quantity, replace_cart_if_different_restaurant: replaceCart }) },
      token
    ),

  updateCartItem: (token: string, dishId: string, quantity: number) =>
    request<Cart>(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: 'PATCH', body: JSON.stringify({ quantity }) }, token),

  removeCartItem: (token: string, dishId: string) =>
    request<Cart>(`/api/cart/items/${encodeURIComponent(dishId)}`, { method: 'DELETE' }, token),

  clearCart: (token: string) => request<Cart>('/api/cart', { method: 'DELETE' }, token),

  previewOrder: (token: string, maxBudget?: number | null) =>
    request<OrderPreview>(
      '/api/orders/preview',
      { method: 'POST', body: JSON.stringify({ max_budget: maxBudget ?? null }) },
      token
    ),

  placeOrder: (token: string, confirmationId: string, highValueConfirmed = false, highValueCode?: string | null) =>
    request<Order>(
      '/api/orders',
      {
        method: 'POST',
        body: JSON.stringify({
          confirmation_id: confirmationId,
          high_value_confirmed: highValueConfirmed,
          high_value_confirmation_code: highValueCode ?? null,
        }),
      },
      token
    ),

  listOrders: (token: string) => request<{ orders: Order[] }>('/api/orders', {}, token),

  trackOrder: (token: string, orderId: string) => request<Order>(`/api/orders/${encodeURIComponent(orderId)}`, {}, token),

  cancelOrder: (token: string, orderId: string, reason = 'Cancelled by user') =>
    request<{ ok: boolean; status: string; message: string }>(
      `/api/orders/${encodeURIComponent(orderId)}/cancel`,
      { method: 'POST', body: JSON.stringify({ reason }) },
      token
    ),

  listChatSessions: (token: string) =>
    request<{ sessions: { id: string; title: string; updated_at: string }[] }>('/api/chat/sessions', {}, token),

  getChatMessages: (token: string, sessionId: string) =>
    request<{ session_id: string; messages: any[] }>(`/api/chat/sessions/${encodeURIComponent(sessionId)}/messages`, {}, token),
};

export interface StreamHandlers {
  onSession?: (sessionId: string) => void;
  onToolStart?: (trace: ToolTrace) => void;
  onToolEnd?: (trace: ToolTrace) => void;
  onCard?: (card: ChatCard) => void;
  onDelta?: (text: string) => void;
  onDone?: (payload: any) => void;
  onError?: (err: { code?: string; message: string }) => void;
}

export async function streamChatMessage(
  token: string,
  message: string,
  sessionId: string | null,
  handlers: StreamHandlers
): Promise<void> {
  const res = await fetch(getApiUrl('/api/chat/stream'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ message, session_id: sessionId }),
  });

  if (!res.ok || !res.body) {
    const errText = await res.text().catch(() => '');
    handlers.onError?.({ code: 'HTTP_ERROR', message: errText || `Chat request failed (${res.status})` });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const blocks = buffer.split('\n\n');
    buffer = blocks.pop() || '';

    for (const block of blocks) {
      const lines = block.split('\n');
      let eventName = 'message';
      let dataStr = '';
      for (const line of lines) {
        if (line.startsWith('event:')) eventName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) continue;
      let data: any;
      try {
        data = JSON.parse(dataStr);
      } catch {
        continue;
      }

      if (eventName === 'session') handlers.onSession?.(data.session_id);
      else if (eventName === 'tool_start') handlers.onToolStart?.({ ...data, pending: true });
      else if (eventName === 'tool_end') handlers.onToolEnd?.({ ...data, pending: false });
      else if (eventName === 'card') handlers.onCard?.(data);
      else if (eventName === 'delta') handlers.onDelta?.(data.text || '');
      else if (eventName === 'done') handlers.onDone?.(data);
      else if (eventName === 'error') handlers.onError?.(data);
    }
  }
}
