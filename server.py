"""Smart Canteen Backend Server: Multi-threaded REST API, SSE Real-Time Events, Image Uploads & SPA Hosting."""

import base64
import csv
import io
import json
import mimetypes
import os
import queue
import re
import secrets
import sqlite3
import threading
import time
import urllib.parse
from datetime import datetime, timedelta
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from auth import create_token, hash_password, verify_password, verify_token
from db import (
    CANCELLABLE_STATUSES,
    SLOT_OCCUPYING_STATUSES,
    get_conn,
    get_live_queue_summary,
    get_slots_with_occupancy,
    init_db,
    now_iso,
    serialize_order,
    today_str,
)

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
UPLOAD_DIR = PUBLIC_DIR / "uploads"
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/svg+xml", ".svg")


class EventBroker:
    """Thread-safe Server-Sent Events pub/sub broker for real-time order updates."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._clients: list[dict] = []

    def subscribe(self, user_id: int | None, role: str | None) -> dict:
        client = {
            "id": secrets.token_hex(8),
            "user_id": user_id,
            "role": role,
            "queue": queue.Queue(maxsize=64),
        }
        with self._lock:
            self._clients.append(client)
        return client

    def unsubscribe(self, client: dict) -> None:
        with self._lock:
            self._clients = [c for c in self._clients if c["id"] != client["id"]]

    def publish(
        self,
        event: str,
        data: dict,
        target_user_id: int | None = None,
        admins_only: bool = False,
        public: bool = False,
    ) -> None:
        payload = f"event: {event}\ndata: {json.dumps(data)}\n\n".encode("utf-8")
        with self._lock:
            targets = list(self._clients)
        for c in targets:
            deliver = False
            if public:
                deliver = True
            elif admins_only and c["role"] == "admin":
                deliver = True
            elif target_user_id is not None and (
                c["user_id"] == target_user_id or c["role"] == "admin"
            ):
                deliver = True
            if deliver:
                try:
                    c["queue"].put_nowait(payload)
                except queue.Full:
                    pass


BROKER = EventBroker()


def safe_str(val, max_len: int = 300) -> str:
    return str(val or "").strip()[:max_len]


def slugify(text: str) -> str:
    s = re.sub(r"[^a-zA-Z0-9]+", "-", text.lower()).strip("-")
    return s or f"cat-{secrets.token_hex(3)}"


def sanitize_user(row: sqlite3.Row | dict) -> dict:
    d = dict(row)
    d.pop("password_hash", None)
    return d


def parse_multipart_file(content_type: str, body: bytes) -> tuple[str, bytes] | None:
    """Minimal multipart/form-data file extractor (avoids deprecated cgi module)."""
    m = re.search(r'boundary=(?:"([^"]+)"|([^;\s]+))', content_type)
    if not m:
        return None
    boundary = (m.group(1) or m.group(2)).encode("latin-1")
    delimiter = b"--" + boundary
    parts = body.split(delimiter)
    for part in parts[1:]:
        if part.startswith(b"--"):
            break
        part = part.lstrip(b"\r\n")
        if b"\r\n\r\n" not in part:
            continue
        raw_headers, content = part.split(b"\r\n\r\n", 1)
        content = content.rstrip(b"\r\n")
        header_text = raw_headers.decode("utf-8", errors="ignore")
        fn_match = re.search(r'filename="([^"]+)"', header_text)
        if fn_match:
            return fn_match.group(1), content
    return None


def get_allowed_ext(filename: str, mime: str = "") -> str | None:
    ext = Path(filename).suffix.lower()
    if ext in (".png", ".jpg", ".jpeg", ".webp", ".gif"):
        return ".jpg" if ext == ".jpeg" else ext
    mime_map = {
        "image/png": ".png",
        "image/jpeg": ".jpg",
        "image/jpg": ".jpg",
        "image/webp": ".webp",
        "image/gif": ".gif",
    }
    return mime_map.get(mime.lower())


def notify_admins(conn: sqlite3.Connection, order_id: int | None, title: str, message: str, ntype: str = "info") -> None:
    admins = conn.execute("SELECT id FROM users WHERE role = 'admin'").fetchall()
    now = now_iso()
    for a in admins:
        cur = conn.execute(
            """
            INSERT INTO notifications (user_id, order_id, title, message, type, is_read, created_at)
            VALUES (?, ?, ?, ?, ?, 0, ?)
            """,
            (a["id"], order_id, title, message, ntype, now),
        )
        BROKER.publish(
            "notification",
            {
                "id": cur.lastrowid,
                "user_id": a["id"],
                "order_id": order_id,
                "title": title,
                "message": message,
                "type": ntype,
                "is_read": 0,
                "created_at": now,
            },
            admins_only=True,
        )


def notify_user(conn: sqlite3.Connection, user_id: int, order_id: int | None, title: str, message: str, ntype: str = "info") -> dict:
    now = now_iso()
    cur = conn.execute(
        """
        INSERT INTO notifications (user_id, order_id, title, message, type, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
        """,
        (user_id, order_id, title, message, ntype, now),
    )
    notif = {
        "id": cur.lastrowid,
        "user_id": user_id,
        "order_id": order_id,
        "title": title,
        "message": message,
        "type": ntype,
        "is_read": 0,
        "created_at": now,
    }
    BROKER.publish("notification", notif, target_user_id=user_id)
    return notif


def get_live_ticker(conn: sqlite3.Connection) -> dict:
    today = today_str()
    ready = [
        {"id": r["id"], "order_number": r["order_number"], "token_number": r["token_number"], "slot_label": r["slot_label"]}
        for r in conn.execute(
            "SELECT id, order_number, token_number, slot_label FROM orders WHERE status = 'Ready for Pickup' ORDER BY ready_at DESC, id DESC LIMIT 12"
        ).fetchall()
    ]
    preparing = [
        {"id": r["id"], "order_number": r["order_number"], "token_number": r["token_number"], "slot_label": r["slot_label"]}
        for r in conn.execute(
            "SELECT id, order_number, token_number, slot_label FROM orders WHERE status = 'Preparing' ORDER BY preparing_at ASC, id ASC LIMIT 12"
        ).fetchall()
    ]
    return {
        "date": today,
        "summary": get_live_queue_summary(conn),
        "ready": ready,
        "preparing": preparing,
    }


def broadcast_queue_state(conn: sqlite3.Connection) -> None:
    BROKER.publish("queue_updated", get_live_ticker(conn), public=True)
    BROKER.publish("slots_updated", {"date": today_str(), "slots": get_slots_with_occupancy(conn)}, public=True)


class SmartCanteenHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args) -> None:
        if os.environ.get("SMART_CANTEEN_QUIET") == "1":
            return
        print(f"[{datetime.now().strftime('%H:%M:%S')}] {self.address_string()} {format % args}")

    # ── Helpers ────────────────────────────────────────────────────────────
    def _send_json(self, data, status: int = 200) -> None:
        raw = json.dumps(data).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.end_headers()
        self.wfile.write(raw)

    def _send_error(self, message: str, status: int = 400, extra: dict | None = None) -> None:
        payload = {"error": message}
        if extra:
            payload.update(extra)
        self._send_json(payload, status=status)

    def _read_body_bytes(self, max_bytes: int = MAX_UPLOAD_BYTES + 1024 * 1024) -> bytes:
        length = int(self.headers.get("Content-Length", 0) or 0)
        if length <= 0:
            return b""
        if length > max_bytes:
            raise ValueError("Payload too large")
        return self.rfile.read(length)

    def _read_json(self) -> dict:
        raw = self._read_body_bytes(2 * 1024 * 1024)
        if not raw:
            return {}
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("JSON object expected")
        return data

    def _get_auth_user(self, query: dict | None = None) -> dict | None:
        auth_header = self.headers.get("Authorization", "")
        token = ""
        if auth_header.startswith("Bearer "):
            token = auth_header[7:].strip()
        elif query and query.get("token"):
            token = query["token"][0]
        if not token:
            return None
        payload = verify_token(token)
        if not payload:
            return None
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM users WHERE id = ?", (payload["sub"],)).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def _require_auth(self, role: str | None = None) -> dict | None:
        user = self._get_auth_user()
        if not user:
            self._send_error("Authentication required. Please log in.", 401)
            return None
        if role and user["role"] != role:
            self._send_error("Forbidden: insufficient permissions.", 403)
            return None
        return user

    # ── HTTP Verbs ─────────────────────────────────────────────────────────
    def do_OPTIONS(self) -> None:
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS")
        self.end_headers()

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/events":
            return self._handle_sse(query)
        if path.startswith("/api/"):
            return self._route_api_get(path, query)
        return self._serve_static(path)

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/"):
            return self._route_api_post(path)
        self._send_error("Not found", 404)

    def do_PUT(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/"):
            return self._route_api_put(path)
        self._send_error("Not found", 404)

    def do_PATCH(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/"):
            return self._route_api_patch(path)
        self._send_error("Not found", 404)

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path.startswith("/api/"):
            return self._route_api_delete(path)
        self._send_error("Not found", 404)

    # ── SSE Real-Time Stream ───────────────────────────────────────────────
    def _handle_sse(self, query: dict) -> None:
        user = self._get_auth_user(query)
        client = BROKER.subscribe(user["id"] if user else None, user["role"] if user else None)
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        try:
            conn = get_conn()
            try:
                welcome = get_live_ticker(conn)
            finally:
                conn.close()
            self.wfile.write(f"event: connected\ndata: {json.dumps(welcome)}\n\n".encode("utf-8"))
            self.wfile.flush()
            while True:
                try:
                    msg = client["queue"].get(timeout=20)
                    self.wfile.write(msg)
                    self.wfile.flush()
                except queue.Empty:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError, OSError):
            pass
        finally:
            BROKER.unsubscribe(client)

    # ── GET Routes ─────────────────────────────────────────────────────────
    def _route_api_get(self, path: str, query: dict) -> None:
        try:
            if path == "/api/health":
                return self._send_json({"status": "ok", "time": now_iso()})

            if path == "/api/meta":
                conn = get_conn()
                try:
                    settings = {r["key"]: r["value"] for r in conn.execute("SELECT key, value FROM settings").fetchall()}
                    categories = [dict(r) for r in conn.execute("SELECT * FROM categories ORDER BY sort_order, name").fetchall()]
                    return self._send_json({
                        "settings": settings,
                        "categories": categories,
                        "queue": get_live_queue_summary(conn),
                    })
                finally:
                    conn.close()

            if path == "/api/auth/me":
                user = self._require_auth()
                if not user:
                    return
                conn = get_conn()
                try:
                    unread = conn.execute(
                        "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0",
                        (user["id"],),
                    ).fetchone()[0]
                    return self._send_json({"user": sanitize_user(user), "unread_notifications": int(unread)})
                finally:
                    conn.close()

            if path == "/api/menu":
                return self._get_menu(query)

            if path == "/api/slots":
                slot_date = query.get("date", [today_str()])[0]
                conn = get_conn()
                try:
                    return self._send_json({"date": slot_date, "slots": get_slots_with_occupancy(conn, slot_date)})
                finally:
                    conn.close()

            if path == "/api/queue/live":
                conn = get_conn()
                try:
                    return self._send_json(get_live_ticker(conn))
                finally:
                    conn.close()

            if path == "/api/feedback/recent":
                conn = get_conn()
                try:
                    rows = conn.execute(
                        """
                        SELECT f.id, f.rating, f.food_quality, f.speed_rating, f.comment, f.created_at,
                               u.name AS student_name, u.department, o.order_number
                        FROM feedback f
                        JOIN users u ON u.id = f.user_id
                        JOIN orders o ON o.id = f.order_id
                        WHERE f.comment != ''
                        ORDER BY f.id DESC LIMIT 8
                        """
                    ).fetchall()
                    stats = conn.execute(
                        "SELECT ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS total_reviews FROM feedback"
                    ).fetchone()
                    return self._send_json({
                        "reviews": [dict(r) for r in rows],
                        "avg_rating": stats["avg_rating"] or 4.8,
                        "total_reviews": int(stats["total_reviews"] or 0),
                    })
                finally:
                    conn.close()

            if path == "/api/notifications":
                user = self._require_auth()
                if not user:
                    return
                conn = get_conn()
                try:
                    rows = conn.execute(
                        "SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 40",
                        (user["id"],),
                    ).fetchall()
                    unread = conn.execute(
                        "SELECT COUNT(*) FROM notifications WHERE user_id = ? AND is_read = 0",
                        (user["id"],),
                    ).fetchone()[0]
                    return self._send_json({"notifications": [dict(r) for r in rows], "unread_count": int(unread)})
                finally:
                    conn.close()

            if path == "/api/orders/my":
                user = self._require_auth()
                if not user:
                    return
                conn = get_conn()
                try:
                    status_filter = query.get("status", [""])[0]
                    active_only = query.get("active", ["0"])[0] == "1"
                    sql = "SELECT * FROM orders WHERE user_id = ?"
                    params: list = [user["id"]]
                    if active_only:
                        sql += " AND status IN ('Order Placed', 'Accepted', 'Preparing', 'Ready for Pickup')"
                    elif status_filter and status_filter != "all":
                        sql += " AND status = ?"
                        params.append(status_filter)
                    sql += " ORDER BY id DESC"
                    rows = conn.execute(sql, params).fetchall()
                    return self._send_json({"orders": [serialize_order(conn, r) for r in rows]})
                finally:
                    conn.close()

            m_lookup = re.fullmatch(r"/api/orders/lookup/(.+)", path)
            if m_lookup:
                user = self._require_auth()
                if not user:
                    return
                raw_code = urllib.parse.unquote(m_lookup.group(1)).strip()
                # Support either full QR payload or order number
                order_no = raw_code
                if raw_code.startswith("SMARTCANTEEN|"):
                    parts = raw_code.split("|")
                    if len(parts) >= 2:
                        order_no = parts[1]
                conn = get_conn()
                try:
                    row = conn.execute(
                        "SELECT * FROM orders WHERE UPPER(order_number) = UPPER(?) OR qr_payload = ?",
                        (order_no, raw_code),
                    ).fetchone()
                    if not row:
                        return self._send_error("Order not found for that code.", 404)
                    if user["role"] != "admin" and row["user_id"] != user["id"]:
                        return self._send_error("You do not have access to this order.", 403)
                    return self._send_json({"order": serialize_order(conn, row, include_user=(user["role"] == "admin"))})
                finally:
                    conn.close()

            m_order = re.fullmatch(r"/api/orders/(\d+)", path)
            if m_order:
                user = self._require_auth()
                if not user:
                    return
                oid = int(m_order.group(1))
                conn = get_conn()
                try:
                    row = conn.execute("SELECT * FROM orders WHERE id = ?", (oid,)).fetchone()
                    if not row:
                        return self._send_error("Order not found.", 404)
                    if user["role"] != "admin" and row["user_id"] != user["id"]:
                        return self._send_error("Forbidden.", 403)
                    return self._send_json({"order": serialize_order(conn, row, include_user=(user["role"] == "admin"))})
                finally:
                    conn.close()

            # Admin GET endpoints
            if path == "/api/admin/dashboard":
                if not self._require_auth("admin"):
                    return
                return self._get_admin_dashboard()

            if path == "/api/admin/reports":
                if not self._require_auth("admin"):
                    return
                return self._get_admin_reports(query)

            if path == "/api/admin/reports/csv":
                if not self._require_auth("admin"):
                    return
                return self._get_admin_reports_csv(query)

            if path == "/api/admin/orders":
                if not self._require_auth("admin"):
                    return
                return self._get_admin_orders(query)

            if path == "/api/admin/menu":
                if not self._require_auth("admin"):
                    return
                conn = get_conn()
                try:
                    rows = conn.execute(
                        """
                        SELECT m.*, c.name AS category_name, c.slug AS category_slug
                        FROM menu_items m
                        LEFT JOIN categories c ON c.id = m.category_id
                        ORDER BY m.id DESC
                        """
                    ).fetchall()
                    cats = [dict(r) for r in conn.execute("SELECT * FROM categories ORDER BY sort_order").fetchall()]
                    return self._send_json({"items": [dict(r) for r in rows], "categories": cats})
                finally:
                    conn.close()

            if path == "/api/admin/slots":
                if not self._require_auth("admin"):
                    return
                slot_date = query.get("date", [today_str()])[0]
                conn = get_conn()
                try:
                    return self._send_json({"date": slot_date, "slots": get_slots_with_occupancy(conn, slot_date, include_inactive=True)})
                finally:
                    conn.close()

            if path == "/api/admin/feedback":
                if not self._require_auth("admin"):
                    return
                conn = get_conn()
                try:
                    rows = conn.execute(
                        """
                        SELECT f.*, u.name AS student_name, u.roll_no, u.department, o.order_number
                        FROM feedback f
                        JOIN users u ON u.id = f.user_id
                        JOIN orders o ON o.id = f.order_id
                        ORDER BY f.id DESC LIMIT 100
                        """
                    ).fetchall()
                    return self._send_json({"feedback": [dict(r) for r in rows]})
                finally:
                    conn.close()

            self._send_error("API endpoint not found.", 404)
        except Exception as exc:
            print(f"GET {path} error: {exc}")
            self._send_error("Internal server error.", 500)

    def _get_menu(self, query: dict) -> None:
        search = safe_str(query.get("search", [""])[0], 100).lower()
        cat = safe_str(query.get("category", [""])[0], 60).lower()
        veg = safe_str(query.get("veg", [""])[0], 10).lower()
        avail = safe_str(query.get("available", [""])[0], 10).lower()
        featured = query.get("featured", [""])[0]
        sort = query.get("sort", ["popular"])[0]

        sql = """
            SELECT m.*, c.name AS category_name, c.slug AS category_slug
            FROM menu_items m
            LEFT JOIN categories c ON c.id = m.category_id
            WHERE 1=1
        """
        params: list = []
        if search:
            sql += " AND (LOWER(m.name) LIKE ? OR LOWER(m.description) LIKE ? OR LOWER(c.name) LIKE ?)"
            like = f"%{search}%"
            params.extend([like, like, like])
        if cat and cat != "all":
            sql += " AND LOWER(c.slug) = ?"
            params.append(cat)
        if veg in ("1", "true", "veg"):
            sql += " AND m.is_veg = 1"
        elif veg in ("0", "false", "nonveg"):
            sql += " AND m.is_veg = 0"
        if avail in ("1", "true"):
            sql += " AND m.is_available = 1"
        elif avail in ("0", "false"):
            sql += " AND m.is_available = 0"
        if featured == "1":
            sql += " AND m.is_featured = 1"

        order_map = {
            "price_asc": "m.price ASC, m.id ASC",
            "price_desc": "m.price DESC, m.id ASC",
            "prep_time": "m.prep_time_min ASC, m.price ASC",
            "rating": "m.rating_avg DESC, m.rating_count DESC",
            "name": "m.name ASC",
            "popular": "m.is_available DESC, m.is_featured DESC, m.rating_avg DESC, m.id ASC",
        }
        sql += f" ORDER BY {order_map.get(sort, order_map['popular'])}"

        conn = get_conn()
        try:
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
            cats = [dict(r) for r in conn.execute("SELECT * FROM categories ORDER BY sort_order, name").fetchall()]
            # Attach live popularity count (units ordered)
            pop_rows = conn.execute(
                """
                SELECT oi.menu_item_id, SUM(oi.quantity) AS sold
                FROM order_items oi
                JOIN orders o ON o.id = oi.order_id
                WHERE o.status NOT IN ('Rejected', 'Cancelled')
                GROUP BY oi.menu_item_id
                """
            ).fetchall()
            pop_map = {r["menu_item_id"]: int(r["sold"]) for r in pop_rows}
            for item in rows:
                item["total_sold"] = pop_map.get(item["id"], 0)
                item["is_veg"] = bool(item["is_veg"])
                item["is_available"] = bool(item["is_available"])
                item["is_featured"] = bool(item["is_featured"])
            return self._send_json({"items": rows, "categories": cats})
        finally:
            conn.close()

    def _get_admin_dashboard(self) -> None:
        conn = get_conn()
        try:
            today = today_str()
            totals = conn.execute(
                """
                SELECT
                    COUNT(*) AS total_orders,
                    SUM(CASE WHEN status IN ('Order Placed','Accepted','Preparing','Ready for Pickup') THEN 1 ELSE 0 END) AS active_orders,
                    SUM(CASE WHEN status = 'Order Placed' THEN 1 ELSE 0 END) AS pending_orders,
                    SUM(CASE WHEN status = 'Accepted' THEN 1 ELSE 0 END) AS accepted_orders,
                    SUM(CASE WHEN status = 'Preparing' THEN 1 ELSE 0 END) AS preparing_orders,
                    SUM(CASE WHEN status = 'Ready for Pickup' THEN 1 ELSE 0 END) AS ready_orders,
                    SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_orders,
                    SUM(CASE WHEN status IN ('Cancelled','Rejected') THEN 1 ELSE 0 END) AS cancelled_orders,
                    COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled','Rejected') THEN total_amount ELSE 0 END), 0) AS total_revenue
                FROM orders
                """
            ).fetchone()
            today_stats = conn.execute(
                """
                SELECT
                    COUNT(*) AS orders_today,
                    COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled','Rejected') THEN total_amount ELSE 0 END), 0) AS revenue_today,
                    SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_today
                FROM orders WHERE slot_date = ?
                """,
                (today,),
            ).fetchone()
            student_count = conn.execute("SELECT COUNT(*) FROM users WHERE role = 'student'").fetchone()[0]
            menu_stats = conn.execute(
                "SELECT COUNT(*) AS total_items, SUM(CASE WHEN is_available = 0 THEN 1 ELSE 0 END) AS out_of_stock FROM menu_items"
            ).fetchone()
            rating_stats = conn.execute(
                "SELECT ROUND(AVG(rating), 1) AS avg_rating, COUNT(*) AS count FROM feedback"
            ).fetchone()

            recent_rows = conn.execute(
                "SELECT * FROM orders ORDER BY id DESC LIMIT 8"
            ).fetchall()
            recent_orders = [serialize_order(conn, r, include_user=True) for r in recent_rows]

            # Last 7 days mini series for dashboard chart
            daily = []
            for d_ago in range(6, -1, -1):
                d = (datetime.now() - timedelta(days=d_ago)).strftime("%Y-%m-%d")
                row = conn.execute(
                    """
                    SELECT COUNT(*) AS orders,
                           COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled','Rejected') THEN total_amount ELSE 0 END), 0) AS revenue
                    FROM orders WHERE slot_date = ?
                    """,
                    (d,),
                ).fetchone()
                daily.append({
                    "date": d,
                    "label": datetime.strptime(d, "%Y-%m-%d").strftime("%a"),
                    "orders": int(row["orders"] or 0),
                    "revenue": round(float(row["revenue"] or 0), 2),
                })

            top_items = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT oi.item_name, oi.item_image, SUM(oi.quantity) AS qty, ROUND(SUM(oi.line_total), 2) AS revenue
                    FROM order_items oi
                    JOIN orders o ON o.id = oi.order_id
                    WHERE o.status NOT IN ('Cancelled','Rejected')
                    GROUP BY oi.item_name
                    ORDER BY qty DESC
                    LIMIT 5
                    """
                ).fetchall()
            ]

            return self._send_json({
                "stats": {
                    "total_orders": int(totals["total_orders"] or 0),
                    "active_orders": int(totals["active_orders"] or 0),
                    "pending_orders": int(totals["pending_orders"] or 0),
                    "accepted_orders": int(totals["accepted_orders"] or 0),
                    "preparing_orders": int(totals["preparing_orders"] or 0),
                    "ready_orders": int(totals["ready_orders"] or 0),
                    "completed_orders": int(totals["completed_orders"] or 0),
                    "cancelled_orders": int(totals["cancelled_orders"] or 0),
                    "total_revenue": round(float(totals["total_revenue"] or 0), 2),
                    "orders_today": int(today_stats["orders_today"] or 0),
                    "revenue_today": round(float(today_stats["revenue_today"] or 0), 2),
                    "completed_today": int(today_stats["completed_today"] or 0),
                    "student_count": int(student_count or 0),
                    "total_menu_items": int(menu_stats["total_items"] or 0),
                    "out_of_stock_items": int(menu_stats["out_of_stock"] or 0),
                    "avg_rating": rating_stats["avg_rating"] or 4.8,
                    "rating_count": int(rating_stats["count"] or 0),
                },
                "queue": get_live_queue_summary(conn),
                "slots": get_slots_with_occupancy(conn, today),
                "daily_sales": daily,
                "top_items": top_items,
                "recent_orders": recent_orders,
            })
        finally:
            conn.close()

    def _get_admin_reports(self, query: dict) -> None:
        days = max(1, min(90, int(query.get("days", ["7"])[0] or 7)))
        start_date = (datetime.now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
        conn = get_conn()
        try:
            daily_rows = conn.execute(
                """
                SELECT slot_date AS date,
                       COUNT(*) AS total_orders,
                       SUM(CASE WHEN status = 'Completed' THEN 1 ELSE 0 END) AS completed_orders,
                       SUM(CASE WHEN status IN ('Cancelled','Rejected') THEN 1 ELSE 0 END) AS cancelled_orders,
                       COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled','Rejected') THEN total_amount ELSE 0 END), 0) AS revenue,
                       COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled','Rejected') AND payment_method = 'online' THEN total_amount ELSE 0 END), 0) AS online_revenue,
                       COALESCE(SUM(CASE WHEN status NOT IN ('Cancelled','Rejected') AND payment_method = 'cash' THEN total_amount ELSE 0 END), 0) AS cash_revenue
                FROM orders
                WHERE slot_date >= ?
                GROUP BY slot_date
                ORDER BY slot_date ASC
                """,
                (start_date,),
            ).fetchall()
            daily_map = {r["date"]: dict(r) for r in daily_rows}
            series = []
            for d_ago in range(days - 1, -1, -1):
                d = (datetime.now() - timedelta(days=d_ago)).strftime("%Y-%m-%d")
                existing = daily_map.get(d, {})
                series.append({
                    "date": d,
                    "label": datetime.strptime(d, "%Y-%m-%d").strftime("%d %b"),
                    "total_orders": int(existing.get("total_orders", 0) or 0),
                    "completed_orders": int(existing.get("completed_orders", 0) or 0),
                    "cancelled_orders": int(existing.get("cancelled_orders", 0) or 0),
                    "revenue": round(float(existing.get("revenue", 0) or 0), 2),
                    "online_revenue": round(float(existing.get("online_revenue", 0) or 0), 2),
                    "cash_revenue": round(float(existing.get("cash_revenue", 0) or 0), 2),
                })

            top_items = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT oi.item_name, oi.item_image, SUM(oi.quantity) AS units_sold,
                           ROUND(SUM(oi.line_total), 2) AS revenue
                    FROM order_items oi
                    JOIN orders o ON o.id = oi.order_id
                    WHERE o.slot_date >= ? AND o.status NOT IN ('Cancelled','Rejected')
                    GROUP BY oi.item_name
                    ORDER BY revenue DESC
                    LIMIT 10
                    """,
                    (start_date,),
                ).fetchall()
            ]

            pay_split = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT payment_method, COUNT(*) AS orders, ROUND(SUM(total_amount), 2) AS revenue
                    FROM orders
                    WHERE slot_date >= ? AND status NOT IN ('Cancelled','Rejected')
                    GROUP BY payment_method
                    """,
                    (start_date,),
                ).fetchall()
            ]

            slot_demand = [
                dict(r)
                for r in conn.execute(
                    """
                    SELECT slot_label, COUNT(*) AS orders
                    FROM orders
                    WHERE slot_date >= ? AND status NOT IN ('Cancelled','Rejected') AND slot_label != ''
                    GROUP BY slot_label
                    ORDER BY orders DESC
                    LIMIT 8
                    """,
                    (start_date,),
                ).fetchall()
            ]

            total_rev = sum(x["revenue"] for x in series)
            total_ord = sum(x["total_orders"] for x in series)
            return self._send_json({
                "days": days,
                "start_date": start_date,
                "summary": {
                    "total_revenue": round(total_rev, 2),
                    "total_orders": total_ord,
                    "avg_order_value": round(total_rev / total_ord, 2) if total_ord else 0,
                    "completed_orders": sum(x["completed_orders"] for x in series),
                },
                "daily": series,
                "top_items": top_items,
                "payment_split": pay_split,
                "slot_demand": slot_demand,
            })
        finally:
            conn.close()

    def _get_admin_reports_csv(self, query: dict) -> None:
        days = max(1, min(90, int(query.get("days", ["30"])[0] or 30)))
        start_date = (datetime.now() - timedelta(days=days - 1)).strftime("%Y-%m-%d")
        conn = get_conn()
        try:
            rows = conn.execute(
                """
                SELECT o.order_number, o.token_number, o.slot_date, o.slot_label,
                       u.name AS student_name, u.roll_no, o.payment_method, o.payment_status,
                       o.status, o.total_amount, o.created_at
                FROM orders o
                JOIN users u ON u.id = o.user_id
                WHERE o.slot_date >= ?
                ORDER BY o.id DESC
                """,
                (start_date,),
            ).fetchall()
        finally:
            conn.close()
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["Order ID", "Token", "Date", "Pickup Slot", "Student", "Roll No", "Payment Method", "Payment Status", "Status", "Total (INR)", "Placed At"])
        for r in rows:
            writer.writerow([r["order_number"], r["token_number"], r["slot_date"], r["slot_label"], r["student_name"], r["roll_no"], r["payment_method"], r["payment_status"], r["status"], r["total_amount"], r["created_at"]])
        raw = buf.getvalue().encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/csv; charset=utf-8")
        self.send_header("Content-Disposition", f'attachment; filename="smart-canteen-sales-{today_str()}.csv"')
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(raw)

    def _get_admin_orders(self, query: dict) -> None:
        status_f = query.get("status", [""])[0]
        date_f = query.get("date", [""])[0]
        search_f = safe_str(query.get("search", [""])[0], 80).lower()
        conn = get_conn()
        try:
            sql = """
                SELECT o.* FROM orders o
                JOIN users u ON u.id = o.user_id
                WHERE 1=1
            """
            params: list = []
            if status_f == "active":
                sql += " AND o.status IN ('Order Placed','Accepted','Preparing','Ready for Pickup')"
            elif status_f and status_f != "all":
                sql += " AND o.status = ?"
                params.append(status_f)
            if date_f:
                sql += " AND o.slot_date = ?"
                params.append(date_f)
            if search_f:
                sql += " AND (LOWER(o.order_number) LIKE ? OR LOWER(u.name) LIKE ? OR LOWER(u.roll_no) LIKE ?)"
                like = f"%{search_f}%"
                params.extend([like, like, like])
            sql += " ORDER BY o.id DESC LIMIT 150"
            rows = conn.execute(sql, params).fetchall()
            return self._send_json({"orders": [serialize_order(conn, r, include_user=True) for r in rows]})
        finally:
            conn.close()

    # ── POST Routes ────────────────────────────────────────────────────────
    def _route_api_post(self, path: str) -> None:
        try:
            if path == "/api/admin/upload":
                if not self._require_auth("admin"):
                    return
                return self._handle_image_upload()

            body = self._read_json()

            if path == "/api/auth/register":
                return self._handle_register(body)
            if path == "/api/auth/login":
                return self._handle_login(body)

            if path == "/api/orders":
                user = self._require_auth()
                if not user:
                    return
                return self._handle_create_order(user, body)

            m_cancel = re.fullmatch(r"/api/orders/(\d+)/cancel", path)
            if m_cancel:
                user = self._require_auth()
                if not user:
                    return
                return self._handle_cancel_order(user, int(m_cancel.group(1)))

            m_fb = re.fullmatch(r"/api/orders/(\d+)/feedback", path)
            if m_fb:
                user = self._require_auth()
                if not user:
                    return
                return self._handle_feedback(user, int(m_fb.group(1)), body)

            if path == "/api/notifications/read-all":
                user = self._require_auth()
                if not user:
                    return
                conn = get_conn()
                try:
                    conn.execute("UPDATE notifications SET is_read = 1 WHERE user_id = ?", (user["id"],))
                    return self._send_json({"ok": True})
                finally:
                    conn.close()

            m_nread = re.fullmatch(r"/api/notifications/(\d+)/read", path)
            if m_nread:
                user = self._require_auth()
                if not user:
                    return
                conn = get_conn()
                try:
                    conn.execute(
                        "UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?",
                        (int(m_nread.group(1)), user["id"]),
                    )
                    return self._send_json({"ok": True})
                finally:
                    conn.close()

            if path == "/api/admin/menu":
                if not self._require_auth("admin"):
                    return
                return self._handle_admin_create_menu(body)

            if path == "/api/admin/slots":
                if not self._require_auth("admin"):
                    return
                return self._handle_admin_create_slot(body)

            self._send_error("API endpoint not found.", 404)
        except json.JSONDecodeError:
            self._send_error("Invalid JSON payload.", 400)
        except ValueError as exc:
            self._send_error(str(exc), 400)
        except Exception as exc:
            print(f"POST {path} error: {exc}")
            self._send_error("Internal server error.", 500)

    def _handle_register(self, body: dict) -> None:
        name = safe_str(body.get("name"), 80)
        email = safe_str(body.get("email"), 120).lower()
        password = str(body.get("password") or "")
        roll_no = safe_str(body.get("roll_no"), 40).upper()
        phone = safe_str(body.get("phone"), 20)
        department = safe_str(body.get("department"), 60) or "General"

        if len(name) < 2:
            return self._send_error("Please enter your full name.", 400)
        if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", email):
            return self._send_error("Please enter a valid email address.", 400)
        if len(password) < 6:
            return self._send_error("Password must be at least 6 characters.", 400)

        conn = get_conn()
        try:
            exists = conn.execute("SELECT id FROM users WHERE email = ?", (email,)).fetchone()
            if exists:
                return self._send_error("An account with this email already exists.", 409)
            now = now_iso()
            cur = conn.execute(
                """
                INSERT INTO users (name, email, roll_no, phone, department, role, password_hash, created_at)
                VALUES (?, ?, ?, ?, ?, 'student', ?, ?)
                """,
                (name, email, roll_no, phone, department, hash_password(password), now),
            )
            user = dict(conn.execute("SELECT * FROM users WHERE id = ?", (cur.lastrowid,)).fetchone())
            token = create_token(user)
            notify_user(
                conn,
                user["id"],
                None,
                "Welcome to Smart Canteen! 🎉",
                "Skip the canteen queues! Browse today's menu, pick a break slot, and collect with your QR pass.",
                "success",
            )
            return self._send_json({"token": token, "user": sanitize_user(user)}, 201)
        finally:
            conn.close()

    def _handle_login(self, body: dict) -> None:
        email = safe_str(body.get("email"), 120).lower()
        password = str(body.get("password") or "")
        expected_role = safe_str(body.get("expected_role"), 20).lower()
        if not email or not password:
            return self._send_error("Email and password are required.", 400)
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM users WHERE email = ?", (email,)).fetchone()
            if not row or not verify_password(password, row["password_hash"]):
                return self._send_error("Invalid email or password.", 401)
            if expected_role and row["role"] != expected_role:
                if expected_role == "admin":
                    return self._send_error("This account does not have canteen admin access.", 403)
                return self._send_error("Please use the Admin Login portal for staff accounts.", 403)
            user = dict(row)
            token = create_token(user)
            return self._send_json({"token": token, "user": sanitize_user(user)})
        finally:
            conn.close()

    def _handle_create_order(self, user: dict, body: dict) -> None:
        items_req = body.get("items") or []
        slot_id = body.get("slot_id")
        slot_date = safe_str(body.get("slot_date") or today_str(), 10)
        payment_method = safe_str(body.get("payment_method") or "online", 20).lower()
        payment_channel = safe_str(body.get("payment_channel") or "UPI", 30)
        notes = safe_str(body.get("notes"), 240)

        if not isinstance(items_req, list) or len(items_req) == 0:
            return self._send_error("Your cart is empty.", 400)
        if payment_method not in ("online", "cash"):
            return self._send_error("Invalid payment method.", 400)
        if not slot_id:
            return self._send_error("Please select a pickup time slot.", 400)
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", slot_date):
            slot_date = today_str()

        conn = get_conn()
        try:
            conn.execute("BEGIN IMMEDIATE")
            slot = conn.execute("SELECT * FROM pickup_slots WHERE id = ? AND is_active = 1", (int(slot_id),)).fetchone()
            if not slot:
                conn.execute("ROLLBACK")
                return self._send_error("Selected pickup slot is not available.", 400)

            occ_placeholders = ",".join("?" for _ in SLOT_OCCUPYING_STATUSES)
            booked = conn.execute(
                f"""
                SELECT COUNT(*) FROM orders
                WHERE slot_id = ? AND slot_date = ? AND status IN ({occ_placeholders})
                """,
                (slot["id"], slot_date, *SLOT_OCCUPYING_STATUSES),
            ).fetchone()[0]

            if booked >= slot["max_capacity"]:
                conn.execute("ROLLBACK")
                all_slots = get_slots_with_occupancy(conn, slot_date)
                next_open = next((s for s in all_slots if not s["is_full"]), None)
                msg = f"Pickup slot '{slot['label']}' is full ({booked}/{slot['max_capacity']} orders)."
                if next_open:
                    msg += f" Please pick '{next_open['label']}' instead."
                return self._send_error(msg, 409, {"suggested_slot": next_open})

            # Validate items & calculate authoritative prices server-side
            order_items = []
            subtotal = 0.0
            total_prep_units = 0
            max_item_prep = 2
            for entry in items_req:
                mid = int(entry.get("menu_item_id") or entry.get("id") or 0)
                qty = int(entry.get("quantity") or 0)
                if qty < 1 or qty > 25:
                    conn.execute("ROLLBACK")
                    return self._send_error("Item quantity must be between 1 and 25.", 400)
                m = conn.execute("SELECT * FROM menu_items WHERE id = ?", (mid,)).fetchone()
                if not m:
                    conn.execute("ROLLBACK")
                    return self._send_error("One of the items in your cart no longer exists.", 400)
                if not m["is_available"]:
                    conn.execute("ROLLBACK")
                    return self._send_error(f"Sorry, '{m['name']}' is currently Out of Stock. Please remove it from cart.", 409)
                line = round(float(m["price"]) * qty, 2)
                subtotal += line
                max_item_prep = max(max_item_prep, int(m["prep_time_min"]))
                total_prep_units += max(1, qty - 1)
                order_items.append({
                    "menu_item_id": m["id"],
                    "item_name": m["name"],
                    "item_image": m["image_url"],
                    "is_veg": m["is_veg"],
                    "unit_price": float(m["price"]),
                    "quantity": qty,
                    "prep_time_min": int(m["prep_time_min"]),
                    "line_total": line,
                })

            # Smart estimated preparation time (parallelized cooking + active queue factor)
            active_ahead = conn.execute(
                "SELECT COUNT(*) FROM orders WHERE status IN ('Order Placed','Accepted','Preparing')"
            ).fetchone()[0]
            est_prep = min(40, max(3, max_item_prep + total_prep_units))

            # Sequential order number & daily token number
            seq_row = conn.execute("SELECT value FROM settings WHERE key = 'order_seq_base'").fetchone()
            next_seq = int(seq_row["value"]) + 1 if seq_row else 101
            conn.execute("UPDATE settings SET value = ? WHERE key = 'order_seq_base'", (str(next_seq),))
            order_number = f"SC-{next_seq}"

            max_token = conn.execute(
                "SELECT COALESCE(MAX(token_number), 0) FROM orders WHERE slot_date = ?", (slot_date,)
            ).fetchone()[0]
            token_number = int(max_token) + 1
            qr_payload = f"SMARTCANTEEN|{order_number}|T{token_number:02d}|{slot_date}|{secrets.token_hex(2).upper()}"

            payment_status = "paid" if payment_method == "online" else "pending"
            payment_ref = (
                f"{payment_channel.upper().replace(' ', '')}-{secrets.token_hex(4).upper()}"
                if payment_method == "online"
                else ""
            )
            now = now_iso()

            cur = conn.execute(
                """
                INSERT INTO orders (
                    order_number, token_number, qr_payload, user_id, slot_id, slot_label, slot_date,
                    payment_method, payment_status, payment_ref, status,
                    subtotal, tax_amount, total_amount, estimated_prep_min, notes,
                    created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Order Placed', ?, 0, ?, ?, ?, ?, ?)
                """,
                (
                    order_number, token_number, qr_payload, user["id"], slot["id"], slot["label"], slot_date,
                    payment_method, payment_status, payment_ref,
                    round(subtotal, 2), round(subtotal, 2), est_prep, notes, now, now,
                ),
            )
            oid = cur.lastrowid
            conn.executemany(
                """
                INSERT INTO order_items (
                    order_id, menu_item_id, item_name, item_image, is_veg, unit_price, quantity, prep_time_min, line_total
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                [
                    (oid, it["menu_item_id"], it["item_name"], it["item_image"], it["is_veg"],
                     it["unit_price"], it["quantity"], it["prep_time_min"], it["line_total"])
                    for it in order_items
                ],
            )
            conn.execute("COMMIT")

            order_row = conn.execute("SELECT * FROM orders WHERE id = ?", (oid,)).fetchone()
            serialized = serialize_order(conn, order_row, include_user=True)

            notify_user(
                conn,
                user["id"],
                oid,
                f"Order {order_number} Placed! (Token #{token_number:02d})",
                f"Slot: {slot['label']}. {serialized['orders_ahead']} order(s) ahead — est. wait ~{serialized['estimated_wait_min']} min.",
                "success",
            )
            notify_admins(
                conn,
                oid,
                f"New Order {order_number} (Token #{token_number:02d})",
                f"{user['name']} ordered {sum(i['quantity'] for i in order_items)} item(s) • ₹{round(subtotal, 2):.0f} • {slot['label']}",
                "info",
            )
            BROKER.publish("order_created", serialized, target_user_id=user["id"])
            broadcast_queue_state(conn)

            return self._send_json({"order": serialized}, 201)
        except sqlite3.Error as exc:
            try:
                conn.execute("ROLLBACK")
            except Exception:
                pass
            print(f"DB error creating order: {exc}")
            return self._send_error("Database busy, please try again.", 500)
        finally:
            conn.close()

    def _handle_cancel_order(self, user: dict, oid: int) -> None:
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM orders WHERE id = ?", (oid,)).fetchone()
            if not row:
                return self._send_error("Order not found.", 404)
            if user["role"] != "admin" and row["user_id"] != user["id"]:
                return self._send_error("Forbidden.", 403)
            if row["status"] not in CANCELLABLE_STATUSES:
                return self._send_error(
                    f"Order cannot be cancelled because it is already '{row['status']}'. Cancellation is only allowed before preparation starts.",
                    409,
                )
            now = now_iso()
            new_pay_status = "refunded" if row["payment_status"] == "paid" else row["payment_status"]
            conn.execute(
                """
                UPDATE orders
                SET status = 'Cancelled', payment_status = ?, cancelled_at = ?, updated_at = ?
                WHERE id = ?
                """,
                (new_pay_status, now, now, oid),
            )
            updated = serialize_order(conn, conn.execute("SELECT * FROM orders WHERE id = ?", (oid,)).fetchone(), include_user=True)
            refund_note = " Your online payment has been marked for instant refund." if new_pay_status == "refunded" else ""
            notify_user(conn, row["user_id"], oid, f"Order {row['order_number']} Cancelled", f"Pickup slot released.{refund_note}", "warning")
            notify_admins(conn, oid, f"Order {row['order_number']} Cancelled", f"Cancelled by {user['name']}. Slot capacity freed.", "warning")
            BROKER.publish("order_updated", updated, target_user_id=row["user_id"])
            broadcast_queue_state(conn)
            return self._send_json({"order": updated})
        finally:
            conn.close()

    def _handle_feedback(self, user: dict, oid: int, body: dict) -> None:
        rating = int(body.get("rating") or 0)
        food_quality = int(body.get("food_quality") or rating)
        speed_rating = int(body.get("speed_rating") or rating)
        comment = safe_str(body.get("comment"), 400)
        if not (1 <= rating <= 5):
            return self._send_error("Rating must be between 1 and 5.", 400)
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM orders WHERE id = ?", (oid,)).fetchone()
            if not row:
                return self._send_error("Order not found.", 404)
            if row["user_id"] != user["id"]:
                return self._send_error("You can only rate your own orders.", 403)
            if row["status"] != "Completed":
                return self._send_error("You can submit feedback once your order is Completed.", 400)
            existing = conn.execute("SELECT id FROM feedback WHERE order_id = ?", (oid,)).fetchone()
            if existing:
                return self._send_error("Feedback already submitted for this order.", 409)
            now = now_iso()
            conn.execute(
                """
                INSERT INTO feedback (order_id, user_id, rating, food_quality, speed_rating, comment, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (oid, user["id"], rating, max(1, min(5, food_quality)), max(1, min(5, speed_rating)), comment, now),
            )
            # Update menu item average ratings
            items = conn.execute("SELECT DISTINCT menu_item_id FROM order_items WHERE order_id = ? AND menu_item_id IS NOT NULL", (oid,)).fetchall()
            for it in items:
                stats = conn.execute(
                    """
                    SELECT ROUND(AVG(f.rating), 1) AS avg_r, COUNT(*) AS cnt
                    FROM feedback f
                    JOIN order_items oi ON oi.order_id = f.order_id
                    WHERE oi.menu_item_id = ?
                    """,
                    (it["menu_item_id"],),
                ).fetchone()
                if stats and stats["cnt"]:
                    conn.execute(
                        "UPDATE menu_items SET rating_avg = ?, rating_count = ? WHERE id = ?",
                        (stats["avg_r"], stats["cnt"], it["menu_item_id"]),
                    )
            return self._send_json({"ok": True, "feedback": {"rating": rating, "food_quality": food_quality, "speed_rating": speed_rating, "comment": comment}}, 201)
        finally:
            conn.close()

    def _handle_image_upload(self) -> None:
        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        ctype = self.headers.get("Content-Type", "")
        raw_bytes = self._read_body_bytes(MAX_UPLOAD_BYTES + 2 * 1024 * 1024)
        file_bytes = b""
        ext = None

        if "multipart/form-data" in ctype:
            parsed = parse_multipart_file(ctype, raw_bytes)
            if not parsed:
                return self._send_error("No file found in upload request.", 400)
            filename, file_bytes = parsed
            ext = get_allowed_ext(filename)
        elif "application/json" in ctype:
            data = json.loads(raw_bytes.decode("utf-8"))
            data_url = str(data.get("data_url") or "")
            filename = str(data.get("filename") or "image.jpg")
            m = re.match(r"^data:(image/[a-zA-Z0-9+.-]+);base64,(.+)$", data_url, re.DOTALL)
            if not m:
                return self._send_error("Invalid image data.", 400)
            ext = get_allowed_ext(filename, m.group(1))
            file_bytes = base64.b64decode(m.group(2))
        else:
            return self._send_error("Unsupported Content-Type for image upload.", 400)

        if not ext:
            return self._send_error("Only PNG, JPG, WEBP, or GIF images are allowed.", 400)
        if len(file_bytes) == 0 or len(file_bytes) > MAX_UPLOAD_BYTES:
            return self._send_error("Image must be smaller than 5 MB.", 400)

        out_name = f"food-{int(time.time())}-{secrets.token_hex(4)}{ext}"
        out_path = UPLOAD_DIR / out_name
        out_path.write_bytes(file_bytes)
        return self._send_json({"url": f"/uploads/{out_name}", "filename": out_name}, 201)

    def _handle_admin_create_menu(self, body: dict) -> None:
        name = safe_str(body.get("name"), 80)
        description = safe_str(body.get("description"), 400)
        price = float(body.get("price") or 0)
        category_id = body.get("category_id")
        image_url = safe_str(body.get("image_url"), 300) or "/images/veg-biryani.jpg"
        is_veg = 1 if body.get("is_veg", True) else 0
        is_available = 1 if body.get("is_available", True) else 0
        is_featured = 1 if body.get("is_featured", False) else 0
        prep_time_min = max(1, min(60, int(body.get("prep_time_min") or 5)))
        calories = max(0, int(body.get("calories") or 0))

        if len(name) < 2:
            return self._send_error("Item name is required.", 400)
        if price < 1:
            return self._send_error("Price must be at least ₹1.", 400)

        conn = get_conn()
        try:
            now = now_iso()
            cur = conn.execute(
                """
                INSERT INTO menu_items (
                    name, description, price, category_id, image_url, is_veg, is_available,
                    prep_time_min, calories, is_featured, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (name, description, round(price, 2), int(category_id) if category_id else None,
                 image_url, is_veg, is_available, prep_time_min, calories, is_featured, now, now),
            )
            row = conn.execute(
                "SELECT m.*, c.name AS category_name, c.slug AS category_slug FROM menu_items m LEFT JOIN categories c ON c.id = m.category_id WHERE m.id = ?",
                (cur.lastrowid,),
            ).fetchone()
            BROKER.publish("menu_updated", {"action": "create", "item_id": cur.lastrowid}, public=True)
            return self._send_json({"item": dict(row)}, 201)
        finally:
            conn.close()

    def _handle_admin_create_slot(self, body: dict) -> None:
        start_time = safe_str(body.get("start_time"), 5)
        end_time = safe_str(body.get("end_time"), 5)
        label = safe_str(body.get("label"), 60)
        max_capacity = max(1, min(100, int(body.get("max_capacity") or 8)))
        is_active = 1 if body.get("is_active", True) else 0
        if not start_time or not end_time:
            return self._send_error("Start time and end time are required.", 400)
        if not label:
            try:
                st = datetime.strptime(start_time, "%H:%M").strftime("%I:%M %p")
                et = datetime.strptime(end_time, "%H:%M").strftime("%I:%M %p")
                label = f"{st} - {et}"
            except ValueError:
                label = f"{start_time} - {end_time}"
        conn = get_conn()
        try:
            max_sort = conn.execute("SELECT COALESCE(MAX(sort_order), 0) FROM pickup_slots").fetchone()[0]
            cur = conn.execute(
                "INSERT INTO pickup_slots (label, start_time, end_time, max_capacity, is_active, sort_order) VALUES (?, ?, ?, ?, ?, ?)",
                (label, start_time, end_time, max_capacity, is_active, max_sort + 1),
            )
            broadcast_queue_state(conn)
            row = conn.execute("SELECT * FROM pickup_slots WHERE id = ?", (cur.lastrowid,)).fetchone()
            return self._send_json({"slot": dict(row)}, 201)
        except sqlite3.IntegrityError:
            return self._send_error("A pickup slot with that label already exists.", 409)
        finally:
            conn.close()

    # ── PUT / PATCH / DELETE Routes ────────────────────────────────────────
    def _route_api_put(self, path: str) -> None:
        try:
            body = self._read_json()
            m_menu = re.fullmatch(r"/api/admin/menu/(\d+)", path)
            if m_menu:
                if not self._require_auth("admin"):
                    return
                return self._handle_admin_update_menu(int(m_menu.group(1)), body)

            m_slot = re.fullmatch(r"/api/admin/slots/(\d+)", path)
            if m_slot:
                if not self._require_auth("admin"):
                    return
                return self._handle_admin_update_slot(int(m_slot.group(1)), body)

            self._send_error("API endpoint not found.", 404)
        except ValueError as exc:
            self._send_error(str(exc), 400)
        except Exception as exc:
            print(f"PUT {path} error: {exc}")
            self._send_error("Internal server error.", 500)

    def _route_api_patch(self, path: str) -> None:
        try:
            body = self._read_json()
            m_status = re.fullmatch(r"/api/admin/orders/(\d+)/status", path)
            if m_status:
                if not self._require_auth("admin"):
                    return
                return self._handle_admin_order_status(int(m_status.group(1)), body)

            m_avail = re.fullmatch(r"/api/admin/menu/(\d+)/availability", path)
            if m_avail:
                if not self._require_auth("admin"):
                    return
                mid = int(m_avail.group(1))
                is_avail = 1 if body.get("is_available", True) else 0
                conn = get_conn()
                try:
                    conn.execute("UPDATE menu_items SET is_available = ?, updated_at = ? WHERE id = ?", (is_avail, now_iso(), mid))
                    row = conn.execute("SELECT * FROM menu_items WHERE id = ?", (mid,)).fetchone()
                    if not row:
                        return self._send_error("Menu item not found.", 404)
                    BROKER.publish("menu_updated", {"action": "availability", "item_id": mid, "is_available": bool(is_avail)}, public=True)
                    return self._send_json({"item": dict(row)})
                finally:
                    conn.close()

            self._send_error("API endpoint not found.", 404)
        except ValueError as exc:
            self._send_error(str(exc), 400)
        except Exception as exc:
            print(f"PATCH {path} error: {exc}")
            self._send_error("Internal server error.", 500)

    def _route_api_delete(self, path: str) -> None:
        try:
            m_menu = re.fullmatch(r"/api/admin/menu/(\d+)", path)
            if m_menu:
                if not self._require_auth("admin"):
                    return
                mid = int(m_menu.group(1))
                conn = get_conn()
                try:
                    cur = conn.execute("DELETE FROM menu_items WHERE id = ?", (mid,))
                    if cur.rowcount == 0:
                        return self._send_error("Menu item not found.", 404)
                    BROKER.publish("menu_updated", {"action": "delete", "item_id": mid}, public=True)
                    return self._send_json({"ok": True})
                finally:
                    conn.close()

            m_slot = re.fullmatch(r"/api/admin/slots/(\d+)", path)
            if m_slot:
                if not self._require_auth("admin"):
                    return
                sid = int(m_slot.group(1))
                conn = get_conn()
                try:
                    has_orders = conn.execute("SELECT COUNT(*) FROM orders WHERE slot_id = ?", (sid,)).fetchone()[0]
                    if has_orders > 0:
                        conn.execute("UPDATE pickup_slots SET is_active = 0 WHERE id = ?", (sid,))
                        broadcast_queue_state(conn)
                        return self._send_json({"ok": True, "deactivated": True, "message": "Slot has past orders, so it was deactivated instead of deleted."})
                    conn.execute("DELETE FROM pickup_slots WHERE id = ?", (sid,))
                    broadcast_queue_state(conn)
                    return self._send_json({"ok": True, "deleted": True})
                finally:
                    conn.close()

            self._send_error("API endpoint not found.", 404)
        except Exception as exc:
            print(f"DELETE {path} error: {exc}")
            self._send_error("Internal server error.", 500)

    def _handle_admin_update_menu(self, mid: int, body: dict) -> None:
        conn = get_conn()
        try:
            existing = conn.execute("SELECT * FROM menu_items WHERE id = ?", (mid,)).fetchone()
            if not existing:
                return self._send_error("Menu item not found.", 404)
            name = safe_str(body.get("name", existing["name"]), 80)
            description = safe_str(body.get("description", existing["description"]), 400)
            price = float(body.get("price", existing["price"]))
            category_id = body.get("category_id", existing["category_id"])
            image_url = safe_str(body.get("image_url", existing["image_url"]), 300)
            is_veg = 1 if body.get("is_veg", bool(existing["is_veg"])) else 0
            is_available = 1 if body.get("is_available", bool(existing["is_available"])) else 0
            is_featured = 1 if body.get("is_featured", bool(existing["is_featured"])) else 0
            prep_time_min = max(1, min(60, int(body.get("prep_time_min", existing["prep_time_min"]))))
            calories = max(0, int(body.get("calories", existing["calories"] or 0)))

            if price < 1:
                return self._send_error("Price must be at least ₹1.", 400)

            conn.execute(
                """
                UPDATE menu_items
                SET name=?, description=?, price=?, category_id=?, image_url=?, is_veg=?,
                    is_available=?, prep_time_min=?, calories=?, is_featured=?, updated_at=?
                WHERE id=?
                """,
                (name, description, round(price, 2), int(category_id) if category_id else None,
                 image_url, is_veg, is_available, prep_time_min, calories, is_featured, now_iso(), mid),
            )
            row = conn.execute(
                "SELECT m.*, c.name AS category_name, c.slug AS category_slug FROM menu_items m LEFT JOIN categories c ON c.id = m.category_id WHERE m.id = ?",
                (mid,),
            ).fetchone()
            BROKER.publish("menu_updated", {"action": "update", "item_id": mid}, public=True)
            return self._send_json({"item": dict(row)})
        finally:
            conn.close()

    def _handle_admin_update_slot(self, sid: int, body: dict) -> None:
        conn = get_conn()
        try:
            existing = conn.execute("SELECT * FROM pickup_slots WHERE id = ?", (sid,)).fetchone()
            if not existing:
                return self._send_error("Pickup slot not found.", 404)
            label = safe_str(body.get("label", existing["label"]), 60)
            start_time = safe_str(body.get("start_time", existing["start_time"]), 5)
            end_time = safe_str(body.get("end_time", existing["end_time"]), 5)
            max_capacity = max(1, min(100, int(body.get("max_capacity", existing["max_capacity"]))))
            is_active = 1 if body.get("is_active", bool(existing["is_active"])) else 0
            conn.execute(
                "UPDATE pickup_slots SET label=?, start_time=?, end_time=?, max_capacity=?, is_active=? WHERE id=?",
                (label, start_time, end_time, max_capacity, is_active, sid),
            )
            broadcast_queue_state(conn)
            row = conn.execute("SELECT * FROM pickup_slots WHERE id = ?", (sid,)).fetchone()
            return self._send_json({"slot": dict(row)})
        finally:
            conn.close()

    def _handle_admin_order_status(self, oid: int, body: dict) -> None:
        new_status = safe_str(body.get("status"), 40)
        reject_reason = safe_str(body.get("reject_reason"), 200)
        valid_targets = ("Order Placed", "Accepted", "Preparing", "Ready for Pickup", "Completed", "Rejected")
        if new_status not in valid_targets:
            return self._send_error("Invalid order status.", 400)

        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM orders WHERE id = ?", (oid,)).fetchone()
            if not row:
                return self._send_error("Order not found.", 404)
            if row["status"] == "Cancelled":
                return self._send_error("Cannot update a cancelled order.", 409)

            now = now_iso()
            updates = ["status = ?", "updated_at = ?"]
            params: list = [new_status, now]

            if new_status == "Accepted" and not row["accepted_at"]:
                updates.append("accepted_at = ?")
                params.append(now)
            elif new_status == "Preparing" and not row["preparing_at"]:
                if not row["accepted_at"]:
                    updates.append("accepted_at = ?")
                    params.append(now)
                updates.append("preparing_at = ?")
                params.append(now)
            elif new_status == "Ready for Pickup":
                if not row["ready_at"]:
                    updates.append("ready_at = ?")
                    params.append(now)
            elif new_status == "Completed":
                if not row["completed_at"]:
                    updates.append("completed_at = ?")
                    params.append(now)
                if row["payment_method"] == "cash":
                    updates.append("payment_status = 'paid'")
            elif new_status == "Rejected":
                updates.append("reject_reason = ?")
                params.append(reject_reason or "Kitchen unable to fulfill right now.")
                if row["payment_status"] == "paid":
                    updates.append("payment_status = 'refunded'")

            params.append(oid)
            conn.execute(f"UPDATE orders SET {', '.join(updates)} WHERE id = ?", params)

            updated = serialize_order(conn, conn.execute("SELECT * FROM orders WHERE id = ?", (oid,)).fetchone(), include_user=True)

            notif_map = {
                "Accepted": ("Order Accepted ✅", f"Your order {row['order_number']} is accepted and queued for {row['slot_label']}.", "info"),
                "Preparing": ("Now Preparing 👨‍🍳", f"Kitchen started preparing {row['order_number']}! Est. ready in ~{updated['estimated_wait_min']} min.", "warning"),
                "Ready for Pickup": (f"Order {row['order_number']} is Ready! 🔔", f"Skip the queue! Collect Token #{row['token_number']:02d} at the Express QR Pickup Counter.", "ready"),
                "Completed": ("Order Collected 🎉", f"Thanks for using Smart Canteen! Rate order {row['order_number']} in Order History.", "success"),
                "Rejected": (f"Order {row['order_number']} Rejected", reject_reason or "Please choose another item or pickup slot.", "error"),
            }
            if new_status in notif_map:
                title, msg, ntype = notif_map[new_status]
                notify_user(conn, row["user_id"], oid, title, msg, ntype)

            BROKER.publish("order_updated", updated, target_user_id=row["user_id"])
            broadcast_queue_state(conn)
            return self._send_json({"order": updated})
        finally:
            conn.close()

    # ── Static File & SPA Serving ──────────────────────────────────────────
    def _serve_static(self, path: str) -> None:
        clean = urllib.parse.unquote(path).split("?", 1)[0]
        if clean == "/" or clean == "":
            target = PUBLIC_DIR / "index.html"
        else:
            rel = clean.lstrip("/")
            candidate = (PUBLIC_DIR / rel).resolve()
            # Prevent directory traversal
            if not str(candidate).startswith(str(PUBLIC_DIR.resolve())):
                return self._send_error("Forbidden", 403)
            if candidate.is_file():
                target = candidate
            elif "." not in Path(clean).name:
                # SPA history fallback
                target = PUBLIC_DIR / "index.html"
            else:
                return self._send_error("File not found", 404)

        ctype, _ = mimetypes.guess_type(str(target))
        ctype = ctype or "application/octet-stream"
        data = target.read_bytes()
        self.send_response(200)
        self.send_header("Content-Type", ctype + ("; charset=utf-8" if ctype.startswith("text/") or ctype == "application/javascript" else ""))
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-cache" if target.suffix in (".html", ".js", ".css") else "public, max-age=3600")
        self.end_headers()
        self.wfile.write(data)


def run_server(port: int | None = None, host: str = "127.0.0.1") -> None:
    init_db()
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    port = port or int(os.environ.get("PORT", "5000"))
    server = ThreadingHTTPServer((host, port), SmartCanteenHandler)
    print(f"Smart Canteen server running at http://{host}:{port}")
    print("Demo Admin   : admin@smartcanteen.edu / admin123")
    print("Demo Student : arjun@campus.edu / student123")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down Smart Canteen server...")
        server.shutdown()


if __name__ == "__main__":
    run_server()
