"""Idempotent seeder for the official dataset and simulated demo verification."""

import json
from pathlib import Path

from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import SessionLocal, init_db
from app.guardrails import get_dish_effective_allergens
from app.models import Dish, Restaurant


def seed_demo_allergen_records(db: Session) -> int:
    """Create fictional peanut verification records for demo searches.

    Prioritize open restaurants in Bengaluru with vegetarian dishes
    priced below INR 300. Never overwrite existing verification.
    """
    candidates = (
        db.query(Dish)
        .join(Restaurant, Dish.restaurant_id == Restaurant.id)
        .filter(
            Restaurant.city == "Bengaluru",
            Restaurant.is_open.is_(True),
            Dish.veg_type == "veg",
            Dish.price < 300,
        )
        .order_by(Dish.price, Dish.id)
        .all()
    )

    updated = 0
    eligible = 0

    for dish in candidates:
        effective, metadata_known = get_dish_effective_allergens(
            dish.allergens,
            dish.name,
            dish.veg_type,
        )

        # Never verify dishes with unknown allergen metadata.
        if not metadata_known:
            continue

        # Never mark a dish containing peanuts as peanut-free.
        if "peanut" in effective:
            continue

        # Preserve existing verification records.
        if dish.allergen_verification is not None:
            continue

        dish.allergen_verification = {
            "source": "simulated_demo",
            "verified_absent_allergens": ["peanut"],
            "cross_contact_checked_allergens": ["peanut"],
        }

        updated += 1
        eligible += 1

        if eligible >= 20:
            break

    return updated


def seed_database(
    db: Session,
    dataset_dir: str | Path | None = None,
) -> dict:
    """Seed the official dataset without replacing existing records."""
    settings = get_settings()
    base = Path(dataset_dir or settings.dataset_dir)
    rest_file = base / "restaurants.json"
    dish_file = base / "dishes.json"

    if not rest_file.exists() or not dish_file.exists():
        raise FileNotFoundError(
            f"Official dataset files not found in {base}"
        )

    with rest_file.open("r", encoding="utf-8") as f:
        rest_data = json.load(f)

    with dish_file.open("r", encoding="utf-8") as f:
        dish_data = json.load(f)

    existing_rest_ids = {
        row[0] for row in db.query(Restaurant.id).all()
    }
    existing_dish_ids = {
        row[0] for row in db.query(Dish.id).all()
    }

    added_rest = 0

    for r in rest_data:
        if str(r["id"]) in existing_rest_ids:
            continue

        db.add(
            Restaurant(
                id=str(r["id"]),
                name=str(r["name"]),
                city=str(r["city"]),
                cuisine=str(r["cuisine"]),
                description=str(r.get("description", "")),
                lat=float(r["lat"]),
                lng=float(r["lng"]),
                rating=float(r["rating"]),
                open_hours=str(
                    r.get("open_hours", "10:00-23:00")
                ),
                is_open=bool(r.get("is_open", True)),
                price_band=int(r.get("price_band", 2)),
            )
        )

        existing_rest_ids.add(str(r["id"]))
        added_rest += 1

    db.flush()

    added_dish = 0

    for d in dish_data:
        if str(d["id"]) in existing_dish_ids:
            continue

        db.add(
            Dish(
                id=str(d["id"]),
                restaurant_id=str(d["restaurant_id"]),
                name=str(d["name"]),
                veg_type=str(d["veg_type"]),
                jain_friendly=bool(
                    d.get("jain_friendly", False)
                ),
                spice_level=int(d.get("spice_level", 0)),
                allergens=list(d.get("allergens") or []),
                price=int(d["price"]),
                prep_minutes=int(d.get("prep_minutes", 15)),
                rating=float(d.get("rating", 4.0)),
            )
        )

        existing_dish_ids.add(str(d["id"]))
        added_dish += 1

    # Make newly inserted dishes visible to the seeder.
    db.flush()

    demo_records_added = seed_demo_allergen_records(db)

    db.commit()

    return {
        "restaurants_added": added_rest,
        "dishes_added": added_dish,
        "demo_verification_records_added": demo_records_added,
        "restaurants_total": db.query(Restaurant).count(),
        "dishes_total": db.query(Dish).count(),
    }


if __name__ == "__main__":
    init_db()

    with SessionLocal() as session:
        summary = seed_database(session)
        print("Seed complete:", json.dumps(summary, indent=2))
