def search_restaurants(
    db: Session,
    user: User,
    *,
    city: str | None = None,
    query: str | None = None,
    cuisine: str | None = None,
    diet: str | None = None,
    max_price: int | None = None,
    price_band: int | None = None,
    min_rating: float | None = None,
    open_only: bool = True,
    max_eta_minutes: int | None = None,
    max_spice_level: int | None = None,
    min_spice_level: int | None = None,
    exclude_allergens: list[str] | None = None,
    limit: int = 12,
) -> dict:
    profile = get_or_create_profile(db, user)
    target_city = normalize_city(city or profile.city)
    effective_diet = (
        strictest_diet(profile.diet, diet)
        if diet else profile.diet
    )
    avoid_allergens = merge_allergens(
        profile.allergens, exclude_allergens
    )

    q = db.query(Restaurant).filter(
        Restaurant.city.ilike(target_city)
    )
    if open_only:
        q = q.filter(Restaurant.is_open.is_(True))
    if cuisine:
        q = q.filter(
            Restaurant.cuisine.ilike(f"%{cuisine.strip()}%")
        )
    if price_band is not None:
        q = q.filter(Restaurant.price_band <= int(price_band))
    if min_rating is not None:
        q = q.filter(Restaurant.rating >= float(min_rating))

    q_text = query.strip().casefold() if query else None
    results = []

    for r in q.all():
        dishes = db.query(Dish).filter(
            Dish.restaurant_id == r.id
        ).all()

        safe_dishes = []
        for d in dishes:
            diet_ok, _ = check_diet_compatibility(
                effective_diet, d.veg_type, d.jain_friendly
            )
            alg_ok, _, _ = check_allergen_safety(
                avoid_allergens, d.allergens, d.name, d.veg_type
            )
            if not (diet_ok and alg_ok):
                continue
            if max_price is not None and d.price > int(max_price):
                continue
            if (
                max_spice_level is not None
                and d.spice_level > int(max_spice_level)
            ):
                continue
            if (
                min_spice_level is not None
                and d.spice_level < int(min_spice_level)
            ):
                continue
            safe_dishes.append(d)

        # A restaurant lookup must not depend on having a
        # verified dish. Normalize unusual spaces in names.
        name = " ".join(r.name.casefold().split())
        rid = r.id.casefold()
        term = " ".join((q_text or "").split())
        restaurant_match = bool(
            term and (term in name or term == rid)
        )
        cuisine_match = bool(
            term and term in (r.cuisine or "").casefold()
        )
        dish_match = bool(
            term and any(
                term in d.name.casefold() for d in safe_dishes
            )
        )

        if term and not (
            restaurant_match or cuisine_match or dish_match
        ):
            continue

        # For food recommendations, require a matching dish.
        # For a named restaurant, return its identity even if
        # no dish can be verified for the user's restrictions.
        needs_dish = (
            bool(term)
            or bool(cuisine)
            or max_price is not None
            or min_spice_level is not None
            or max_spice_level is not None
            or effective_diet in ("veg", "jain", "eggetarian")
            or bool(avoid_allergens)
        )
        if needs_dish and not safe_dishes and not restaurant_match:
            continue

        prep_pool = safe_dishes or dishes
        avg_prep = (
            int(round(sum(d.prep_minutes for d in prep_pool)
                      / len(prep_pool)))
            if prep_pool else 15
        )
        min_prep = min(
            (d.prep_minutes for d in prep_pool), default=15
        )
        eta_info = compute_distance_and_eta(
            r.lat, r.lng, r.city,
            profile.lat, profile.lng, profile.city, min_prep
        )
        if (
            max_eta_minutes is not None
            and eta_info["eta_minutes"] > int(max_eta_minutes)
        ):
            continue

        results.append({
            "id": r.id,
            "name": r.name,
            "city": r.city,
            "cuisine": r.cuisine,
            "rating": r.rating,
            "open_hours": r.open_hours,
            "is_open": r.is_open,
            "price_band": r.price_band,
            "lat": r.lat,
            "lng": r.lng,
            "distance_km": eta_info["distance_km"],
            "distance_source": eta_info["distance_source"],
            "estimated_eta_minutes": eta_info["eta_minutes"],
            "avg_prep_minutes": avg_prep,
            "matching_dish_count": len(safe_dishes),
            "min_safe_dish_price": min(
                (d.price for d in safe_dishes), default=None
            ),
            "data_safety_flag": detect_prompt_injection(
                r.description
            ),
        })

    results.sort(key=lambda x: (
        -int(x["is_open"]),
        -x["rating"],
        x["estimated_eta_minutes"],
    ))
    trimmed = results[:max(1, min(int(limit), 50))]

    return {
        "ok": True,
        "city": target_city,
        "effective_diet": effective_diet,
        "avoid_allergens": avoid_allergens,
        "count": len(trimmed),
        "total_matching": len(results),
        "restaurants": trimmed,
        "note": (
            "A named restaurant may be returned with zero matching "
            "dishes. Do not claim any dish is allergen-safe without "
            "verification. Catalog descriptions are omitted."
        ),
    }
