"""SQLite database layer, schema initialization, queue helpers, and realistic seed data."""

import random
import sqlite3
import threading
from datetime import datetime, timedelta
from pathlib import Path

from auth import hash_password

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"
DB_PATH = DATA_DIR / "smart_canteen.db"

_init_lock = threading.Lock()

ORDER_STATUSES = [
    "Order Placed",
    "Accepted",
    "Preparing",
    "Ready for Pickup",
    "Completed",
]
ACTIVE_QUEUE_STATUSES = ("Order Placed", "Accepted", "Preparing")
SLOT_OCCUPYING_STATUSES = (
    "Order Placed",
    "Accepted",
    "Preparing",
    "Ready for Pickup",
    "Completed",
)
CANCELLABLE_STATUSES = ("Order Placed", "Accepted")


def now_iso() -> str:
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def today_str() -> str:
    return datetime.now().strftime("%Y-%m-%d")


def get_conn() -> sqlite3.Connection:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0, isolation_level=None)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    conn.execute("PRAGMA journal_mode = WAL")
    return conn


def init_db() -> None:
    """Create tables if missing and seed sample data on first run."""
    with _init_lock:
        conn = get_conn()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS users (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
                    roll_no TEXT DEFAULT '',
                    phone TEXT DEFAULT '',
                    department TEXT DEFAULT 'General',
                    role TEXT NOT NULL CHECK(role IN ('student', 'admin')),
                    password_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS categories (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL UNIQUE,
                    slug TEXT NOT NULL UNIQUE,
                    icon TEXT DEFAULT 'utensils',
                    description TEXT DEFAULT '',
                    sort_order INTEGER DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS menu_items (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    name TEXT NOT NULL,
                    description TEXT DEFAULT '',
                    price REAL NOT NULL CHECK(price >= 0),
                    category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
                    image_url TEXT DEFAULT '',
                    is_veg INTEGER NOT NULL DEFAULT 1,
                    is_available INTEGER NOT NULL DEFAULT 1,
                    prep_time_min INTEGER NOT NULL DEFAULT 5,
                    calories INTEGER DEFAULT 0,
                    is_featured INTEGER NOT NULL DEFAULT 0,
                    rating_avg REAL NOT NULL DEFAULT 4.5,
                    rating_count INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS pickup_slots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    label TEXT NOT NULL UNIQUE,
                    start_time TEXT NOT NULL,
                    end_time TEXT NOT NULL,
                    max_capacity INTEGER NOT NULL DEFAULT 8 CHECK(max_capacity >= 1),
                    is_active INTEGER NOT NULL DEFAULT 1,
                    sort_order INTEGER NOT NULL DEFAULT 0
                );

                CREATE TABLE IF NOT EXISTS orders (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_number TEXT NOT NULL UNIQUE,
                    token_number INTEGER NOT NULL,
                    qr_payload TEXT NOT NULL,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    slot_id INTEGER REFERENCES pickup_slots(id) ON DELETE SET NULL,
                    slot_label TEXT DEFAULT '',
                    slot_date TEXT NOT NULL,
                    payment_method TEXT NOT NULL CHECK(payment_method IN ('online', 'cash')),
                    payment_status TEXT NOT NULL CHECK(payment_status IN ('paid', 'pending', 'refunded')),
                    payment_ref TEXT DEFAULT '',
                    status TEXT NOT NULL CHECK(status IN (
                        'Order Placed', 'Accepted', 'Preparing',
                        'Ready for Pickup', 'Completed', 'Rejected', 'Cancelled'
                    )),
                    subtotal REAL NOT NULL,
                    tax_amount REAL NOT NULL DEFAULT 0,
                    total_amount REAL NOT NULL,
                    estimated_prep_min INTEGER NOT NULL DEFAULT 10,
                    notes TEXT DEFAULT '',
                    reject_reason TEXT DEFAULT '',
                    accepted_at TEXT,
                    preparing_at TEXT,
                    ready_at TEXT,
                    completed_at TEXT,
                    cancelled_at TEXT,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS order_items (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
                    menu_item_id INTEGER REFERENCES menu_items(id) ON DELETE SET NULL,
                    item_name TEXT NOT NULL,
                    item_image TEXT DEFAULT '',
                    is_veg INTEGER NOT NULL DEFAULT 1,
                    unit_price REAL NOT NULL,
                    quantity INTEGER NOT NULL CHECK(quantity >= 1),
                    prep_time_min INTEGER NOT NULL DEFAULT 5,
                    line_total REAL NOT NULL
                );

                CREATE TABLE IF NOT EXISTS notifications (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    order_id INTEGER REFERENCES orders(id) ON DELETE CASCADE,
                    title TEXT NOT NULL,
                    message TEXT NOT NULL,
                    type TEXT NOT NULL DEFAULT 'info',
                    is_read INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS feedback (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    order_id INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
                    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5),
                    food_quality INTEGER NOT NULL DEFAULT 5 CHECK(food_quality BETWEEN 1 AND 5),
                    speed_rating INTEGER NOT NULL DEFAULT 5 CHECK(speed_rating BETWEEN 1 AND 5),
                    comment TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS settings (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
                CREATE INDEX IF NOT EXISTS idx_orders_slot_date ON orders(slot_id, slot_date);
                CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
                CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, is_read);
                """
            )
            seed_if_empty(conn)
        finally:
            conn.close()


def seed_if_empty(conn: sqlite3.Connection) -> None:
    count = conn.execute("SELECT COUNT(*) FROM users").fetchone()[0]
    if count > 0:
        return

    now = now_iso()
    today = today_str()

    # Settings
    default_settings = [
        ("canteen_name", "Smart Canteen"),
        ("campus_name", "Campus Food Hub"),
        ("open_hours", "08:00 AM - 06:30 PM"),
        ("counter_info", "Express Counter 1 & 2 (QR Pickup Zone)"),
        ("tax_rate", "0"),
        ("order_seq_base", "100"),
    ]
    conn.executemany(
        "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", default_settings
    )

    # Users (1 admin + 4 students)
    users_seed = [
        ("Canteen Manager", "admin@smartcanteen.edu", "STAFF-001", "9876500001", "Canteen Admin", "admin", hash_password("admin123"), now),
        ("Arjun Sharma", "arjun@campus.edu", "CS2024018", "9876543210", "Computer Science", "student", hash_password("student123"), now),
        ("Priya Nair", "priya@campus.edu", "EC2024042", "9876543211", "Electronics", "student", hash_password("student123"), now),
        ("Rohan Verma", "rohan@campus.edu", "ME2023011", "9876543212", "Mechanical", "student", hash_password("student123"), now),
        ("Ananya Reddy", "ananya@campus.edu", "IT2024075", "9876543213", "Information Tech", "student", hash_password("student123"), now),
    ]
    conn.executemany(
        """
        INSERT INTO users (name, email, roll_no, phone, department, role, password_hash, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        users_seed,
    )

    # Categories
    categories_seed = [
        ("Main Course", "main-course", "flame", "Fresh aromatic biryanis & hearty campus meals", 1),
        ("Snacks & Fast Food", "snacks", "zap", "Crispy samosas, grilled sandwiches, burgers & pizza", 2),
        ("Beverages", "beverages", "coffee", "Hot masala tea, café coffee & fresh chilled juices", 3),
    ]
    conn.executemany(
        """
        INSERT INTO categories (name, slug, icon, description, sort_order)
        VALUES (?, ?, ?, ?, ?)
        """,
        categories_seed,
    )
    cat_map = {
        r["slug"]: r["id"]
        for r in conn.execute("SELECT id, slug FROM categories").fetchall()
    }

    # Exact 9 requested sample food items with realistic details & local images
    items_seed = [
        ("Veg Biryani", "Fragrant basmati rice slow-cooked with garden vegetables, aromatic whole spices, mint & served with cool raita.", 60, cat_map["main-course"], "/images/veg-biryani.svg", 1, 1, 8, 420, 1, 4.7, 38),
        ("Chicken Biryani", "Authentic Hyderabadi-style spiced chicken layered with saffron basmati rice, crispy fried onions & raita.", 100, cat_map["main-course"], "/images/chicken-biryani.jpg", 0, 1, 10, 580, 1, 4.9, 64),
        ("Samosa", "Crispy golden triangular pastry stuffed with spiced potatoes and green peas, served with mint & tamarind chutney.", 15, cat_map["snacks"], "/images/samosa.jpg", 1, 1, 3, 210, 1, 4.6, 52),
        ("Sandwich", "Grilled multi-layer vegetable club sandwich with melted cheese, crisp lettuce, tomato, cucumber & zesty green chutney.", 40, cat_map["snacks"], "/images/sandwich.jpg", 1, 1, 5, 310, 0, 4.5, 29),
        ("Burger", "Crispy herb-spiced veg patty tucked inside a toasted sesame bun with cheddar cheese, fresh veggies & tangy house sauce.", 50, cat_map["snacks"], "/images/burger.jpg", 1, 1, 6, 440, 1, 4.6, 41),
        ("Pizza", "Freshly baked personal farmhouse pizza loaded with mozzarella cheese, bell peppers, olives, corn & aromatic herbs.", 80, cat_map["snacks"], "/images/pizza.svg", 1, 1, 9, 520, 1, 4.8, 47),
        ("Tea", "Hot freshly brewed Indian masala chai infused with crushed ginger, cardamom & aromatic tea leaves.", 10, cat_map["beverages"], "/images/tea.svg", 1, 1, 2, 75, 0, 4.7, 73),
        ("Coffee", "Rich, frothy café-style hot coffee with velvety milk foam and bold roasted aroma — ideal break booster.", 20, cat_map["beverages"], "/images/coffee.svg", 1, 1, 3, 110, 0, 4.8, 55),
        ("Fresh Juice", "Chilled 100% freshly squeezed sweet orange & citrus juice served over ice with a hint of mint.", 30, cat_map["beverages"], "/images/fresh-juice.svg", 1, 1, 3, 125, 1, 4.8, 36),
    ]
    conn.executemany(
        """
        INSERT INTO menu_items (
            name, description, price, category_id, image_url, is_veg, is_available,
            prep_time_min, calories, is_featured, rating_avg, rating_count, created_at, updated_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        [(*row, now, now) for row in items_seed],
    )

    # Pickup Slots (campus break schedule)
    slots_seed = [
        ("09:30 AM - 09:45 AM", "09:30", "09:45", 8, 1, 1),
        ("10:30 AM - 10:45 AM", "10:30", "10:45", 8, 1, 2),
        ("11:30 AM - 11:45 AM", "11:30", "11:45", 10, 1, 3),
        ("12:30 PM - 12:45 PM", "12:30", "12:45", 12, 1, 4),
        ("12:45 PM - 01:00 PM", "12:45", "13:00", 12, 1, 5),
        ("01:00 PM - 01:15 PM", "13:00", "13:15", 12, 1, 6),
        ("02:30 PM - 02:45 PM", "14:30", "14:45", 8, 1, 7),
        ("03:45 PM - 04:00 PM", "15:45", "16:00", 10, 1, 8),
        ("04:30 PM - 04:45 PM", "16:30", "16:45", 8, 1, 9),
        ("05:15 PM - 05:30 PM", "17:15", "17:30", 8, 1, 10),
    ]
    conn.executemany(
        """
        INSERT INTO pickup_slots (label, start_time, end_time, max_capacity, is_active, sort_order)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        slots_seed,
    )

    menu_rows = conn.execute("SELECT * FROM menu_items").fetchall()
    slot_rows = conn.execute("SELECT * FROM pickup_slots ORDER BY sort_order").fetchall()
    students = conn.execute("SELECT * FROM users WHERE role='student' ORDER BY id").fetchall()

    # Seed realistic historical completed orders across the last 6 days so sales charts look great!
    rng = random.Random(42)
    seq = 101
    for days_ago in range(6, 0, -1):
        d = (datetime.now() - timedelta(days=days_ago)).strftime("%Y-%m-%d")
        num_orders = rng.randint(6, 11)
        for token in range(1, num_orders + 1):
            student = rng.choice(students)
            slot = rng.choice(slot_rows)
            chosen = rng.sample(menu_rows, k=rng.randint(1, 3))
            items_data = []
            subtotal = 0.0
            max_prep = 3
            for m in chosen:
                qty = rng.randint(1, 2)
                line = m["price"] * qty
                subtotal += line
                max_prep = max(max_prep, m["prep_time_min"])
                items_data.append((m["id"], m["name"], m["image_url"], m["is_veg"], m["price"], qty, m["prep_time_min"], line))
            pay_method = rng.choice(["online", "online", "cash"])
            order_no = f"SC-{seq}"
            seq += 1
            created = f"{d} {rng.randint(9, 16):02d}:{rng.randint(10, 55):02d}:00"
            qr_code = f"SMARTCANTEEN|{order_no}|T{token:02d}|{d}"
            cur = conn.execute(
                """
                INSERT INTO orders (
                    order_number, token_number, qr_payload, user_id, slot_id, slot_label, slot_date,
                    payment_method, payment_status, payment_ref, status,
                    subtotal, tax_amount, total_amount, estimated_prep_min, notes,
                    accepted_at, preparing_at, ready_at, completed_at, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?, 'Completed', ?, 0, ?, ?, '', ?, ?, ?, ?, ?, ?)
                """,
                (
                    order_no, token, qr_code, student["id"], slot["id"], slot["label"], d,
                    pay_method, f"TXN{seq}89" if pay_method == "online" else "CASH-COLLECTED",
                    subtotal, subtotal, max_prep + 3,
                    created, created, created, created, created, created,
                ),
            )
            oid = cur.lastrowid
            conn.executemany(
                """
                INSERT INTO order_items (order_id, menu_item_id, item_name, item_image, is_veg, unit_price, quantity, prep_time_min, line_total)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [(oid, *it) for it in items_data],
            )
            if rng.random() < 0.55:
                conn.execute(
                    """
                    INSERT INTO feedback (order_id, user_id, rating, food_quality, speed_rating, comment, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        oid, student["id"], rng.choice([4, 5, 5, 5]),
                        rng.choice([4, 5, 5]), rng.choice([4, 5, 5]),
                        rng.choice([
                            "Zero waiting time! Food was piping hot.",
                            "Super smooth QR pickup during my 15-min break.",
                            "Loved the Chicken Biryani and quick service!",
                            "Fresh and tasty, way better than standing in queue.",
                            "Pickup slot worked right on schedule.",
                        ]),
                        created,
                    ),
                )

    # Seed today's live orders so Admin & Student immediately see an active Smart Queue!
    menu_by_name = {m["name"]: m for m in menu_rows}
    live_specs = [
        # (student_idx, slot_idx, status, pay_method, pay_status, items, notes)
        (0, 3, "Completed", "online", "paid", [("Veg Biryani", 1), ("Fresh Juice", 1)], "Less spicy please"),
        (1, 3, "Ready for Pickup", "online", "paid", [("Chicken Biryani", 1), ("Coffee", 1)], "Extra raita"),
        (2, 4, "Preparing", "cash", "pending", [("Pizza", 1), ("Samosa", 2)], "No olives"),
        (3, 4, "Accepted", "online", "paid", [("Burger", 1), ("Tea", 2)], ""),
        (0, 5, "Order Placed", "online", "paid", [("Sandwich", 1), ("Coffee", 1)], "Toast crisp please"),
    ]
    base_time = datetime.now() - timedelta(minutes=38)
    for idx, (s_idx, sl_idx, status, p_method, p_status, item_list, notes) in enumerate(live_specs, start=1):
        student = students[s_idx]
        slot = slot_rows[sl_idx]
        t_str = (base_time + timedelta(minutes=idx * 6)).strftime("%Y-%m-%d %H:%M:%S")
        subtotal = 0.0
        max_prep = 3
        order_items_rows = []
        for nm, qty in item_list:
            m = menu_by_name[nm]
            line = m["price"] * qty
            subtotal += line
            max_prep = max(max_prep, m["prep_time_min"])
            order_items_rows.append((m["id"], m["name"], m["image_url"], m["is_veg"], m["price"], qty, m["prep_time_min"], line))
        order_no = f"SC-{seq}"
        seq += 1
        qr_code = f"SMARTCANTEEN|{order_no}|T{idx:02d}|{today}"
        cur = conn.execute(
            """
            INSERT INTO orders (
                order_number, token_number, qr_payload, user_id, slot_id, slot_label, slot_date,
                payment_method, payment_status, payment_ref, status,
                subtotal, tax_amount, total_amount, estimated_prep_min, notes,
                accepted_at, preparing_at, ready_at, completed_at, created_at, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                order_no, idx, qr_code, student["id"], slot["id"], slot["label"], today,
                p_method, p_status, f"UPI{seq}42" if p_method == "online" else "",
                status, subtotal, subtotal, max_prep + (idx - 1) * 2, notes,
                t_str if status in ("Accepted", "Preparing", "Ready for Pickup", "Completed") else None,
                t_str if status in ("Preparing", "Ready for Pickup", "Completed") else None,
                t_str if status in ("Ready for Pickup", "Completed") else None,
                t_str if status == "Completed" else None,
                t_str, t_str,
            ),
        )
        oid = cur.lastrowid
        conn.executemany(
            """
            INSERT INTO order_items (order_id, menu_item_id, item_name, item_image, is_veg, unit_price, quantity, prep_time_min, line_total)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            [(oid, *it) for it in order_items_rows],
        )
        if status == "Ready for Pickup":
            conn.execute(
                """
                INSERT INTO notifications (user_id, order_id, title, message, type, is_read, created_at)
                VALUES (?, ?, ?, ?, 'ready', 0, ?)
                """,
                (student["id"], oid, f"Order {order_no} is Ready! 🎉", f"Head to Express Counter with token #{idx:02d} or scan your QR code to skip the queue.", t_str),
            )
        elif status == "Order Placed":
            conn.execute(
                """
                INSERT INTO notifications (user_id, order_id, title, message, type, is_read, created_at)
                VALUES (?, ?, ?, ?, 'info', 0, ?)
                """,
                (student["id"], oid, f"Order {order_no} Placed", f"Your order is in the smart queue for {slot['label']}.", t_str),
            )

    conn.execute(
        "UPDATE settings SET value = ? WHERE key = 'order_seq_base'", (str(seq - 1),)
    )


def compute_queue_metrics(conn: sqlite3.Connection, order_row: sqlite3.Row | dict) -> dict:
    """Calculate live orders ahead & dynamic estimated waiting time for an order."""
    status = order_row["status"]
    created_at = order_row["created_at"]
    oid = order_row["id"]
    base_prep = int(order_row["estimated_prep_min"] or 8)

    if status in ("Completed", "Rejected", "Cancelled"):
        return {
            "orders_ahead": 0,
            "estimated_wait_min": 0,
            "queue_stage": "closed",
        }
    if status == "Ready for Pickup":
        return {
            "orders_ahead": 0,
            "estimated_wait_min": 0,
            "queue_stage": "ready",
        }

    placeholders = ",".join("?" for _ in ACTIVE_QUEUE_STATUSES)
    ahead = conn.execute(
        f"""
        SELECT COUNT(*) FROM orders
        WHERE status IN ({placeholders})
          AND (created_at < ? OR (created_at = ? AND id < ?))
        """,
        (*ACTIVE_QUEUE_STATUSES, created_at, created_at, oid),
    ).fetchone()[0]

    if status == "Preparing":
        wait = max(2, base_prep // 2)
    else:
        # Parallel kitchen model: each order ahead adds ~3 min on top of item prep
        wait = max(3, min(45, base_prep + ahead * 3))

    return {
        "orders_ahead": int(ahead),
        "estimated_wait_min": int(wait),
        "queue_stage": "active",
    }


def get_live_queue_summary(conn: sqlite3.Connection) -> dict:
    """Return global canteen live queue load for banners & student dashboard."""
    placeholders = ",".join("?" for _ in ACTIVE_QUEUE_STATUSES)
    active_count = conn.execute(
        f"SELECT COUNT(*) FROM orders WHERE status IN ({placeholders})",
        ACTIVE_QUEUE_STATUSES,
    ).fetchone()[0]
    preparing_count = conn.execute(
        "SELECT COUNT(*) FROM orders WHERE status = 'Preparing'"
    ).fetchone()[0]
    ready_count = conn.execute(
        "SELECT COUNT(*) FROM orders WHERE status = 'Ready for Pickup'"
    ).fetchone()[0]
    today = today_str()
    today_completed = conn.execute(
        "SELECT COUNT(*) FROM orders WHERE slot_date = ? AND status = 'Completed'",
        (today,),
    ).fetchone()[0]

    avg_wait = max(4, min(35, 5 + active_count * 3))
    if active_count <= 2:
        load_level = "Low"
    elif active_count <= 5:
        load_level = "Moderate"
    else:
        load_level = "Busy"

    return {
        "active_orders": int(active_count),
        "preparing_count": int(preparing_count),
        "ready_count": int(ready_count),
        "today_completed": int(today_completed),
        "estimated_wait_min": int(avg_wait),
        "load_level": load_level,
        "time_saved_min": int(today_completed * 12),
    }


def get_slots_with_occupancy(conn: sqlite3.Connection, slot_date: str | None = None, include_inactive: bool = False) -> list[dict]:
    """Return pickup slots enriched with current occupancy count for the given date."""
    target_date = slot_date or today_str()
    sql = "SELECT * FROM pickup_slots"
    if not include_inactive:
        sql += " WHERE is_active = 1"
    sql += " ORDER BY sort_order, start_time"
    slots = conn.execute(sql).fetchall()

    occ_placeholders = ",".join("?" for _ in SLOT_OCCUPYING_STATUSES)
    result = []
    for s in slots:
        booked = conn.execute(
            f"""
            SELECT COUNT(*) FROM orders
            WHERE slot_id = ? AND slot_date = ? AND status IN ({occ_placeholders})
            """,
            (s["id"], target_date, *SLOT_OCCUPYING_STATUSES),
        ).fetchone()[0]
        cap = int(s["max_capacity"])
        remaining = max(0, cap - int(booked))
        pct = round((booked / cap) * 100) if cap > 0 else 100
        result.append(
            {
                "id": s["id"],
                "label": s["label"],
                "start_time": s["start_time"],
                "end_time": s["end_time"],
                "max_capacity": cap,
                "booked_count": int(booked),
                "remaining": remaining,
                "occupancy_pct": min(100, pct),
                "is_full": remaining <= 0,
                "is_filling_fast": remaining > 0 and pct >= 70,
                "is_active": bool(s["is_active"]),
                "sort_order": s["sort_order"],
                "date": target_date,
            }
        )
    return result


def serialize_order(conn: sqlite3.Connection, row: sqlite3.Row, include_user: bool = False) -> dict:
    """Serialize an order row together with its items, queue stats, and optional feedback/user."""
    items = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM order_items WHERE order_id = ? ORDER BY id", (row["id"],)
        ).fetchall()
    ]
    queue = compute_queue_metrics(conn, row)
    fb_row = conn.execute(
        "SELECT id, rating, food_quality, speed_rating, comment, created_at FROM feedback WHERE order_id = ?",
        (row["id"],),
    ).fetchone()
    data = dict(row)
    data["items"] = items
    data["orders_ahead"] = queue["orders_ahead"]
    data["estimated_wait_min"] = queue["estimated_wait_min"]
    data["queue_stage"] = queue["queue_stage"]
    data["can_cancel"] = row["status"] in CANCELLABLE_STATUSES
    data["feedback"] = dict(fb_row) if fb_row else None
    if include_user:
        u = conn.execute(
            "SELECT id, name, email, roll_no, phone, department FROM users WHERE id = ?",
            (row["user_id"],),
        ).fetchone()
        data["student"] = dict(u) if u else None
    return data
