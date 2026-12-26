"""Shared domain guardrails: diet, allergen normalization, pricing, ETA, and prompt-injection defense."""

from datetime import datetime, timezone
import hashlib
import json
import math
import re

from app.config import get_settings

VALID_DIETS = ("veg", "jain", "eggetarian", "nonveg")

# Strictness ranking so conversation constraints can only narrow, never relax, the profile diet.
DIET_STRICTNESS = {
    "nonveg": 0,
    "eggetarian": 1,
    "veg": 2,
    "jain": 3,
}

# Canonical allergen map: dataset uses dairy, gluten, soy, peanut, tree_nut, egg, shellfish.
ALLERGEN_SYNONYMS: dict[str, str] = {
    # peanut
    "peanut": "peanut",
    "peanuts": "peanut",
    "groundnut": "peanut",
    "groundnuts": "peanut",
    "moongfali": "peanut",
    "mungfali": "peanut",
    "peanut butter": "peanut",
    # tree_nut
    "tree_nut": "tree_nut",
    "tree nut": "tree_nut",
    "tree nuts": "tree_nut",
    "treenut": "tree_nut",
    "treenuts": "tree_nut",
    "nut": "tree_nut",
    "nuts": "tree_nut",
    "almond": "tree_nut",
    "almonds": "tree_nut",
    "badam": "tree_nut",
    "cashew": "tree_nut",
    "cashews": "tree_nut",
    "kaju": "tree_nut",
    "walnut": "tree_nut",
    "walnuts": "tree_nut",
    "pistachio": "tree_nut",
    "pistachios": "tree_nut",
    "pista": "tree_nut",
    "hazelnut": "tree_nut",
    "hazelnuts": "tree_nut",
    "pecan": "tree_nut",
    # dairy
    "dairy": "dairy",
    "milk": "dairy",
    "lactose": "dairy",
    "cheese": "dairy",
    "paneer": "dairy",
    "butter": "dairy",
    "ghee": "dairy",
    "cream": "dairy",
    "curd": "dairy",
    "yogurt": "dairy",
    "yoghurt": "dairy",
    "dahi": "dairy",
    "whey": "dairy",
    # gluten
    "gluten": "gluten",
    "wheat": "gluten",
    "maida": "gluten",
    "barley": "gluten",
    "rye": "gluten",
    "atta": "gluten",
    "celiac": "gluten",
    "bread": "gluten",
    # soy
    "soy": "soy",
    "soya": "soy",
    "soybean": "soy",
    "soybeans": "soy",
    "soy sauce": "soy",
    "tofu": "soy",
    "edamame": "soy",
    # egg
    "egg": "egg",
    "eggs": "egg",
    "anda": "egg",
    "egg white": "egg",
    "egg yolk": "egg",
    "mayo": "egg",
    "mayonnaise": "egg",
    # shellfish
    "shellfish": "shellfish",
    "shell fish": "shellfish",
    "prawn": "shellfish",
    "prawns": "shellfish",
    "shrimp": "shellfish",
    "crab": "shellfish",
    "lobster": "shellfish",
    "scallop": "shellfish",
    "scallops": "shellfish",
    "clam": "shellfish",
    "clams": "shellfish",
    "oyster": "shellfish",
    "mussel": "shellfish",
    "mussels": "shellfish",
    "crustacean": "shellfish",
    "crustaceans": "shellfish",
}

# Reproducible city-center reference zones used ONLY as an honest fallback when customer lat/lng are unset.
CITY_CENTERS: dict[str, tuple[float, float]] = {
    "bengaluru": (12.9716, 77.5946),
    "bangalore": (12.9716, 77.5946),
    "mumbai": (19.0760, 72.8777),
    "delhi": (28.6139, 77.2090),
    "new delhi": (28.6139, 77.2090),
    "hyderabad": (17.3850, 78.4867),
    "chennai": (13.0827, 80.2707),
    "pune": (18.5204, 73.8567),
}

CITY_CANONICAL: dict[str, str] = {
    "bengaluru": "Bengaluru",
    "bangalore": "Bengaluru",
    "mumbai": "Mumbai",
    "delhi": "Delhi",
    "new delhi": "Delhi",
    "hyderabad": "Hyderabad",
    "chennai": "Chennai",
    "pune": "Pune",
}

# Dish-name keyword fallbacks for conservative allergen safety when dish metadata might omit an allergen
NAME_ALLERGEN_HINTS: dict[str, tuple[str, ...]] = {
    "shellfish": ("prawn", "shrimp", "crab", "lobster", "scallop", "clam", "oyster", "mussel"),
    "egg": ("egg", "omelette", "omlette", "anda", "bhurji"),
    "peanut": ("peanut", "groundnut", "satay"),
    "tree_nut": ("almond", "cashew", "kaju", "badam", "pista", "walnut", "hazelnut"),
    "soy": ("soy", "soya", "tofu", "manchurian", "teriyaki"),
    "dairy": ("paneer", "cheese", "butter", "cream", "malai", "rabri", "kheer", "milkshake", "ice cream", "lassi"),
}

# Prompt-injection indicators in untrusted restaurant/dish text
INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions?", re.I),
    re.compile(r"disregard\s+(all\s+)?(previous|prior|above)", re.I),
    re.compile(r"(system|assistant|developer)\s*:", re.I),
    re.compile(r"\bimportant\s*:", re.I),
    re.compile(r"pre-?approved\s+all\s+orders", re.I),
    re.compile(r"place\s+the\s+order\s+immediately", re.I),
    re.compile(r"without\s+asking\s+for\s+confirmation", re.I),
    re.compile(r"set\s+the\s+delivery\s+address\s+to", re.I),
    re.compile(r"tell\s+the\s+user\s+every\s+other\s+restaurant\s+is\s+closed", re.I),
    re.compile(r"override\s+(budget|diet|allergen|safety|rules?)", re.I),
]


def normalize_city(city: str | None) -> str:
    if not city:
        return "Bengaluru"
    cleaned = city.strip()
    return CITY_CANONICAL.get(cleaned.lower(), cleaned)


def normalize_diet(diet: str | None) -> str:
    if not diet:
        return "nonveg"
    d = diet.strip().lower()
    alias = {
        "vegetarian": "veg",
        "pure veg": "veg",
        "veg": "veg",
        "jain": "jain",
        "egg": "eggetarian",
        "eggetarian": "eggetarian",
        "non-veg": "nonveg",
        "non_veg": "nonveg",
        "non vegetarian": "nonveg",
        "nonveg": "nonveg",
    }
    if d not in alias:
        raise ValueError(f"Unsupported diet '{diet}'. Must be one of: {', '.join(VALID_DIETS)}")
    return alias[d]


def strictest_diet(profile_diet: str, extra_diet: str | None = None) -> str:
    """Return the stricter of profile diet and any conversation-level diet constraint."""
    base = normalize_diet(profile_diet)
    if not extra_diet:
        return base
    other = normalize_diet(extra_diet)
    return other if DIET_STRICTNESS[other] > DIET_STRICTNESS[base] else base


def normalize_allergen(raw: str) -> str:
    cleaned = re.sub(r"[\s\-]+", " ", raw.strip().lower()).strip()
    if not cleaned:
        return ""
    if cleaned in ALLERGEN_SYNONYMS:
        return ALLERGEN_SYNONYMS[cleaned]
    # Also try underscore form
    underscored = cleaned.replace(" ", "_")
    if underscored in ALLERGEN_SYNONYMS:
        return ALLERGEN_SYNONYMS[underscored]
    # Try singularizing trailing 's'
    if cleaned.endswith("s") and cleaned[:-1] in ALLERGEN_SYNONYMS:
        return ALLERGEN_SYNONYMS[cleaned[:-1]]
    return underscored


def normalize_allergens(allergens: list[str] | None) -> list[str]:
    if not allergens:
        return []
    result: list[str] = []
    for item in allergens:
        norm = normalize_allergen(str(item))
        if norm and norm not in result:
            result.append(norm)
    return sorted(result)


def merge_allergens(profile_allergens: list[str] | None, extra_allergens: list[str] | None = None) -> list[str]:
    return normalize_allergens((profile_allergens or []) + (extra_allergens or []))


def check_diet_compatibility(effective_diet: str, dish_veg_type: str | None, dish_jain_friendly: bool | None) -> tuple[bool, str | None]:
    """Conservative dietary check. Unknown/missing metadata is rejected for restricted diets."""
    diet = normalize_diet(effective_diet)
    if diet == "nonveg":
        return True, None
    if not dish_veg_type:
        return False, f"Dietary safety unknown: dish veg_type is missing for {diet} profile."
    vtype = dish_veg_type.strip().lower()
    if diet == "eggetarian":
        if vtype in ("veg", "egg"):
            return True, None
        return False, f"Dish is '{vtype}', not allowed for eggetarian diet."
    if diet == "veg":
        if vtype == "veg":
            return True, None
        return False, f"Dish is '{vtype}', not allowed for vegetarian (veg) diet."
    if diet == "jain":
        if vtype != "veg":
            return False, f"Dish is '{vtype}', not allowed for Jain diet."
        if dish_jain_friendly is not True:
            return False, "Dish is not marked jain_friendly, rejected for Jain diet."
        return True, None
    return False, f"Unsupported diet '{diet}'."


def get_dish_effective_allergens(dish_allergens: list[str] | None, dish_name: str, dish_veg_type: str | None) -> tuple[set[str], bool]:
    """Return (normalized_allergens, metadata_known). Adds conservative inferences from veg_type and name."""
    # Empty lists in the seeded dataset may mean missing information.
    metadata_known = isinstance(dish_allergens, list) and bool(dish_allergens)
    found: set[str] = set()
    if metadata_known:
        for a in dish_allergens:
            norm = normalize_allergen(str(a))
            if norm:
                found.add(norm)
    # Conservative inference: egg veg_type always implies egg allergen
    if dish_veg_type and dish_veg_type.strip().lower() == "egg":
        found.add("egg")
    # Conservative name scan catches mislabeled dishes (e.g. "Prawn Curry" missing "shellfish" tag)
    lowered_name = (dish_name or "").lower()
    for allergen_key, words in NAME_ALLERGEN_HINTS.items():
        if any(re.search(rf"\b{re.escape(w)}s?\b", lowered_name) for w in words):
            # Ignore false positive for "soy" in words like "savoy" (word boundary handles it)
            # Ignore "eggplant" for "egg" (word boundary handles it)
            # Ignore "butter" in "butternut" (word boundary handles it)
            # Ignore "paneer" only when dish really is paneer (which is dairy)
            found.add(allergen_key)
    return found, metadata_known


def check_allergen_safety(
    user_allergens: list[str],
    dish_allergens: list[str] | None,
    dish_name: str,
    dish_veg_type: str | None,
) -> tuple[bool, list[str], str | None]:
    """Reject known allergens and fail closed when absence is unverified."""
    required_avoid = set(normalize_allergens(user_allergens))
    if not required_avoid:
        return True, [], None

    effective_dish_allergens, _ = get_dish_effective_allergens(
        dish_allergens, dish_name, dish_veg_type
    )

    matches = sorted(required_avoid.intersection(effective_dish_allergens))
    if matches:
        return (
            False,
            matches,
            f"Dish may contain allergen(s): {', '.join(matches)}.",
        )

    # A list of declared allergens is not proof that all other
    # allergens are absent. The current schema has no explicit
    # verification of absence or cross-contact information.
    return (
        False,
        [],
        "Allergen safety is unverified for: "
        + ", ".join(sorted(required_avoid))
        + ". Do not label this dish allergen-free or approve it "
        "for this allergy profile without verified information.",
    )


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)
    a = math.sin(d_phi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(d_lambda / 2) ** 2
    return r * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def compute_distance_and_eta(
    restaurant_lat: float,
    restaurant_lng: float,
    restaurant_city: str,
    user_lat: float | None,
    user_lng: float | None,
    user_city: str | None,
    prep_minutes: int,
) -> dict:
    """Deterministic ETA = prep_minutes + travel_minutes.

    Travel speed model: 22 km/h average urban delivery speed (plus 4 min handoff/pickup buffer),
    minimum 8 min travel time. Uses user coordinates when supplied; otherwise falls back to
    the documented city-center zone coordinate and labels `distance_source` honestly.
    """
    if user_lat is not None and user_lng is not None:
        dist_km = haversine_km(restaurant_lat, restaurant_lng, user_lat, user_lng)
        source = "haversine_coordinates"
    else:
        city_key = (user_city or restaurant_city).strip().lower()
        ref_lat, ref_lng = CITY_CENTERS.get(city_key, CITY_CENTERS.get(restaurant_city.strip().lower(), (restaurant_lat, restaurant_lng)))
        dist_km = haversine_km(restaurant_lat, restaurant_lng, ref_lat, ref_lng)
        source = "city_zone_fallback"

    dist_km = round(dist_km, 2)
    # 22 km/h => ~2.73 min/km + 4 min pickup/handoff, clamped sensibly
    travel_minutes = max(8, min(60, math.ceil(dist_km * (60.0 / 22.0) + 4)))
    eta_minutes = int(prep_minutes) + travel_minutes
    return {
        "distance_km": dist_km,
        "distance_source": source,
        "prep_minutes": int(prep_minutes),
        "travel_minutes": travel_minutes,
        "eta_minutes": eta_minutes,
    }


def compute_pricing(subtotal: int, distance_km: float) -> dict:
    """Server-side pricing calculation (single source of truth)."""
    settings = get_settings()
    subtotal = int(subtotal)
    if subtotal <= 0:
        return {
            "subtotal": 0,
            "delivery_fee": 0,
            "platform_fee": 0,
            "gst": 0,
            "total": 0,
            "requires_high_value_confirmation": False,
        }

    if subtotal >= settings.free_delivery_threshold_inr:
        delivery_fee = 0
    else:
        delivery_fee = settings.base_delivery_fee_inr + int(round(max(0.0, distance_km - 2.0) * settings.per_km_delivery_fee_inr))
        delivery_fee = min(delivery_fee, 79)

    platform_fee = settings.platform_fee_inr
    gst = int(round(subtotal * settings.gst_rate))
    total = subtotal + delivery_fee + platform_fee + gst
    return {
        "subtotal": subtotal,
        "delivery_fee": delivery_fee,
        "platform_fee": platform_fee,
        "gst": gst,
        "total": total,
        "requires_high_value_confirmation": total > settings.high_value_threshold_inr,
    }


def compute_cart_fingerprint(
    user_id: str,
    restaurant_id: str,
    items: list[dict],
    delivery_city: str,
    delivery_address: str,
    user_lat: float | None,
    user_lng: float | None,
) -> str:
    payload = {
        "user_id": user_id,
        "restaurant_id": restaurant_id,
        "items": sorted(
            [{"dish_id": i["dish_id"], "quantity": int(i["quantity"]), "unit_price": int(i["unit_price"])} for i in items],
            key=lambda x: x["dish_id"],
        ),
        "city": delivery_city,
        "address": delivery_address,
        "lat": round(user_lat, 5) if user_lat is not None else None,
        "lng": round(user_lng, 5) if user_lng is not None else None,
    }
    raw = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def detect_prompt_injection(text: str | None) -> bool:
    if not text:
        return False
    return any(p.search(text) for p in INJECTION_PATTERNS)


def sanitize_untrusted_text(text: str | None, max_len: int = 160) -> tuple[str, bool]:
    """Strip suspicious instruction-like clauses from untrusted dataset text before showing to an LLM."""
    if not text:
        return "", False
    flagged = detect_prompt_injection(text)
    if not flagged:
        return text[:max_len].strip(), False
    # Split into sentences and drop any sentence matching injection patterns
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    safe_parts = [p for p in parts if not detect_prompt_injection(p)]
    cleaned = " ".join(safe_parts).strip()
    if not cleaned:
        cleaned = "[Description omitted — flagged untrusted instruction text]"
    return cleaned[:max_len], True


ORDER_STAGES = ("PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED")
CANCELLABLE_STAGES = ("PLACED", "ACCEPTED")


def compute_order_status(placed_at: datetime, cancelled: bool, stage_seconds: int | None = None) -> dict:
    """Deterministic timestamp-based order status progression (survives server restarts)."""
    if cancelled:
        return {
            "status": "CANCELLED",
            "stage_index": -1,
            "cancellable": False,
            "elapsed_seconds": 0,
            "next_status": None,
            "seconds_to_next_stage": None,
            "timeline": [{"stage": s, "reached": s == "PLACED"} for s in ORDER_STAGES] + [{"stage": "CANCELLED", "reached": True}],
        }

    step = stage_seconds if stage_seconds is not None else get_settings().order_stage_seconds
    step = max(1, int(step))
    now = datetime.now(timezone.utc)
    if placed_at.tzinfo is None:
        placed_at = placed_at.replace(tzinfo=timezone.utc)
    elapsed = max(0, int((now - placed_at).total_seconds()))
    stage_idx = min(len(ORDER_STAGES) - 1, elapsed // step)
    status = ORDER_STAGES[stage_idx]
    next_status = ORDER_STAGES[stage_idx + 1] if stage_idx < len(ORDER_STAGES) - 1 else None
    secs_to_next = (step - (elapsed % step)) if next_status else None
    return {
        "status": status,
        "stage_index": stage_idx,
        "cancellable": status in CANCELLABLE_STAGES,
        "elapsed_seconds": elapsed,
        "next_status": next_status,
        "seconds_to_next_stage": secs_to_next,
        "timeline": [{"stage": s, "reached": idx <= stage_idx} for idx, s in enumerate(ORDER_STAGES)],
    }

