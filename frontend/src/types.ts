export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export interface Profile {
  user_id: string;
  email: string;
  full_name: string;
  diet: DietType;
  allergens: string[];
  city: string;
  address: string;
  lat: number | null;
  lng: number | null;
  budget: number | null;
  is_eval?: boolean;
}

export interface AuthResponse {
  token: string;
  token_type: string;
  expires_at: string;
  profile: Profile;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  lat: number;
  lng: number;
  distance_km: number;
  distance_source: string;
  estimated_eta_minutes: number;
  avg_prep_minutes: number;
  matching_dish_count: number;
  min_safe_dish_price: number | null;
  data_safety_flag?: boolean;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  name: string;
  veg_type: 'veg' | 'egg' | 'nonveg';
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  estimated_eta_minutes: number;
  diet_compatible: boolean;
  allergen_safe: boolean;
  safe_for_user: boolean;
  blocked_reasons: string[];
}

export interface MenuResponse {
  ok: boolean;
  restaurant_id: string;
  restaurant_name: string;
  city: string;
  cuisine: string;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km: number;
  distance_source: string;
  effective_diet: string;
  avoid_allergens: string[];
  total_dishes: number;
  returned_dishes: number;
  dishes: Dish[];
  data_safety_flag?: boolean;
}

export interface CartItem {
  dish_id: string;
  dish_name: string;
  restaurant_id: string;
  veg_type: string;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  quantity: number;
  unit_price: number;
  line_total: number;
  prep_minutes: number;
}

export interface Cart {
  ok: boolean;
  empty: boolean;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  total: number;
  distance_km: number;
  distance_source: string;
  eta_minutes: number;
  budget: number | null;
  within_budget: boolean;
  requires_high_value_confirmation: boolean;
  high_value_threshold_inr: number;
  invalidated_previous_confirmation?: boolean;
  message?: string;
}

export interface OrderPreview {
  ok: boolean;
  confirmation_id: string;
  expires_at: string;
  restaurant_id: string;
  restaurant_name: string;
  delivery_city: string;
  delivery_address: string;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  total: number;
  distance_km: number;
  distance_source: string;
  eta_minutes: number;
  budget: number | null;
  requires_high_value_confirmation: boolean;
  high_value_confirmation_code: string | null;
  high_value_threshold_inr: number;
  instructions: string;
}

export interface OrderItem {
  dish_id: string;
  dish_name: string;
  veg_type: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface Order {
  ok: boolean;
  order_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: string;
  stage_index: number;
  cancellable: boolean;
  next_status: string | null;
  seconds_to_next_stage: number | null;
  elapsed_seconds: number;
  timeline: { stage: string; reached: boolean }[];
  items: OrderItem[];
  subtotal: number;
  delivery_fee: number;
  platform_fee: number;
  gst: number;
  total: number;
  eta_minutes: number;
  distance_km: number;
  distance_source: string;
  delivery_city: string;
  delivery_address: string;
  high_value_confirmed: boolean;
  placed_at: string;
  cancelled_at: string | null;
  cancellation_reason: string | null;
}

export interface ToolTrace {
  name: string;
  arguments: Record<string, unknown>;
  is_error?: boolean;
  result?: unknown;
  blocked_by_gate?: boolean;
  pending?: boolean;
}

export interface ChatCard {
  type: 'restaurants' | 'menu' | 'cart' | 'preview' | 'order';
  items?: Restaurant[] | Dish[];
  restaurant_id?: string;
  restaurant_name?: string;
  is_open?: boolean;
  data?: Cart | OrderPreview | Order;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tool_calls: ToolTrace[];
  cards: ChatCard[];
  created_at?: string;
}
