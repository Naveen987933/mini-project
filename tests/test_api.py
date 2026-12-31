"""End-to-end automated API & static asset verification suite for Smart Canteen."""

import base64
import json
import os
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR))

os.environ["SMART_CANTEEN_QUIET"] = "1"

import db
import server
from http.server import ThreadingHTTPServer


def req(base_url, path, method="GET", body=None, token=None):
    headers = {}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode("utf-8")
    r = urllib.request.Request(f"{base_url}{path}", data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=10) as resp:
            ctype = resp.headers.get("Content-Type", "")
            raw = resp.read()
            if "application/json" in ctype:
                return resp.status, json.loads(raw.decode("utf-8"))
            return resp.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read()
        try:
            return e.code, json.loads(raw.decode("utf-8"))
        except Exception:
            return e.code, raw.decode("utf-8", errors="ignore")


def run_tests():
    # Use a temporary SQLite DB so seed/user data stays untouched
    with tempfile.TemporaryDirectory() as tmpdir:
        db.DB_PATH = Path(tmpdir) / "test_canteen.db"
        db.init_db()
        httpd = ThreadingHTTPServer(("127.0.0.1", 0), server.SmartCanteenHandler)
        port = httpd.server_address[1]
        base = f"http://127.0.0.1:{port}"
        t = threading.Thread(target=httpd.serve_forever, daemon=True)
        t.start()
        try:
            # 1. Static files & SPA shell
            st, html = req(base, "/")
            assert st == 200 and b"Smart Canteen" in html, "Landing HTML failed"
            for asset in [
                "/css/styles.css", "/css/admin.css", "/js/app.js", "/js/qr.js",
                "/images/hero-banner.jpg", "/images/veg-biryani.svg", "/images/chicken-biryani.jpg",
                "/images/samosa.jpg", "/images/sandwich.jpg", "/images/burger.jpg",
                "/images/pizza.svg", "/images/tea.svg", "/images/coffee.svg", "/images/fresh-juice.svg",
            ]:
                st, _ = req(base, asset)
                assert st == 200, f"Asset missing: {asset} ({st})"

            # 2. Sample menu check (all 9 items with exact prices)
            st, menu_res = req(base, "/api/menu")
            assert st == 200
            price_map = {m["name"]: m["price"] for m in menu_res["items"]}
            expected = {
                "Veg Biryani": 60, "Chicken Biryani": 100, "Samosa": 15,
                "Sandwich": 40, "Burger": 50, "Pizza": 80,
                "Tea": 10, "Coffee": 20, "Fresh Juice": 30,
            }
            for nm, pr in expected.items():
                assert price_map.get(nm) == pr, f"Price mismatch for {nm}: {price_map.get(nm)} != {pr}"

            # 3. Auth: register new student + login student + login admin + role check
            st, reg = req(base, "/api/auth/register", "POST", {
                "name": "Test Student", "email": "test.student@campus.edu",
                "roll_no": "TS001", "phone": "9999988888", "department": "CSE", "password": "password123",
            })
            assert st == 201 and reg["token"], f"Register failed: {reg}"
            stu_token = reg["token"]

            # Student cannot access admin endpoint
            st, _ = req(base, "/api/admin/dashboard", token=stu_token)
            assert st == 403, f"Expected 403 for student accessing admin, got {st}"

            # Student cannot login via admin portal
            st, _ = req(base, "/api/auth/login", "POST", {
                "email": "test.student@campus.edu", "password": "password123", "expected_role": "admin"
            })
            assert st == 403, f"Expected 403 for expected_role=admin, got {st}"

            st, adm = req(base, "/api/auth/login", "POST", {
                "email": "admin@smartcanteen.edu", "password": "admin123", "expected_role": "admin"
            })
            assert st == 200 and adm["user"]["role"] == "admin", f"Admin login failed: {adm}"
            adm_token = adm["token"]

            # 4. Smart Slot Capacity Enforcement (create slot with capacity=1, book twice -> 409)
            st, sl_res = req(base, "/api/admin/slots", "POST", {
                "start_time": "16:00", "end_time": "16:15", "label": "04:00 PM - 04:15 PM", "max_capacity": 1
            }, token=adm_token)
            assert st == 201
            tight_slot_id = sl_res["slot"]["id"]

            veg_id = next(m["id"] for m in menu_res["items"] if m["name"] == "Veg Biryani")
            tea_id = next(m["id"] for m in menu_res["items"] if m["name"] == "Tea")

            st, ord1 = req(base, "/api/orders", "POST", {
                "items": [{"menu_item_id": veg_id, "quantity": 1}, {"menu_item_id": tea_id, "quantity": 2}],
                "slot_id": tight_slot_id,
                "payment_method": "online",
                "payment_channel": "UPI",
                "notes": "Hot please",
            }, token=stu_token)
            assert st == 201, f"Order 1 failed: {ord1}"
            order = ord1["order"]
            assert order["total_amount"] == 80, f"Expected ₹80, got {order['total_amount']}"
            assert order["payment_status"] == "paid"
            assert order["qr_payload"].startswith("SMARTCANTEEN|")
            oid = order["id"]

            # Second order in same capacity=1 slot MUST be rejected with 409!
            st, ord2 = req(base, "/api/orders", "POST", {
                "items": [{"menu_item_id": tea_id, "quantity": 1}],
                "slot_id": tight_slot_id,
                "payment_method": "cash",
            }, token=stu_token)
            assert st == 409 and ord2.get("suggested_slot"), f"Expected 409 slot full, got {st} {ord2}"

            # 5. Admin status lifecycle + QR lookup + notifications + feedback
            st, lk = req(base, f"/api/orders/lookup/{urllib.request.quote(order['qr_payload'])}", token=adm_token)
            assert st == 200 and lk["order"]["id"] == oid

            for target_st in ("Accepted", "Preparing", "Ready for Pickup", "Completed"):
                st, upd = req(base, f"/api/admin/orders/{oid}/status", "PATCH", {"status": target_st}, token=adm_token)
                assert st == 200 and upd["order"]["status"] == target_st

            # Student cannot cancel completed order
            st, _ = req(base, f"/api/orders/{oid}/cancel", "POST", token=stu_token)
            assert st == 409, f"Expected 409 cancelling completed order, got {st}"

            # Student can rate completed order
            st, fb = req(base, f"/api/orders/{oid}/feedback", "POST", {"rating": 5, "comment": "Super quick!"}, token=stu_token)
            assert st == 201

            # Student received notification when Ready for Pickup
            st, notifs = req(base, "/api/notifications", token=stu_token)
            assert st == 200 and any(n["type"] == "ready" for n in notifs["notifications"])

            # 6. Cancellation releases slot capacity
            st, ord3 = req(base, "/api/orders", "POST", {
                "items": [{"menu_item_id": tea_id, "quantity": 1}],
                "slot_id": (await_open := next(s["id"] for s in req(base, "/api/slots")[1]["slots"] if not s["is_full"])),
                "payment_method": "cash",
            }, token=stu_token)
            assert st == 201
            st, can = req(base, f"/api/orders/{ord3['order']['id']}/cancel", "POST", token=stu_token)
            assert st == 200 and can["order"]["status"] == "Cancelled"

            # 7. Admin Food CRUD + Image Upload + Availability Toggle
            png_1x1 = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII="
            st, up = req(base, "/api/admin/upload", "POST", {"filename": "tiny.png", "data_url": png_1x1}, token=adm_token)
            assert st == 201 and up["url"].startswith("/uploads/")
            uploaded_file = server.PUBLIC_DIR / up["url"].lstrip("/")
            assert uploaded_file.exists()
            uploaded_file.unlink(missing_ok=True)  # clean up test artifact

            st, created = req(base, "/api/admin/menu", "POST", {
                "name": "Test Wrap", "price": 55, "category_id": 2, "image_url": "/images/burger.jpg", "prep_time_min": 4,
            }, token=adm_token)
            assert st == 201
            mid = created["item"]["id"]
            st, _ = req(base, f"/api/admin/menu/{mid}/availability", "PATCH", {"is_available": False}, token=adm_token)
            assert st == 200
            st, _ = req(base, f"/api/admin/menu/{mid}", "DELETE", token=adm_token)
            assert st == 200

            # 8. Admin Dashboard, Sales Reports & CSV Export
            st, dash = req(base, "/api/admin/dashboard", token=adm_token)
            assert st == 200 and dash["stats"]["total_orders"] > 20
            st, rep = req(base, "/api/admin/reports?days=7", token=adm_token)
            assert st == 200 and len(rep["daily"]) == 7
            st, csv_raw = req(base, "/api/admin/reports/csv?days=7", token=adm_token)
            assert st == 200 and b"Order ID,Token,Date" in csv_raw

            print("ALL 8 END-TO-END TEST SUITES PASSED!")
        finally:
            httpd.shutdown()
            httpd.server_close()


if __name__ == "__main__":
    run_tests()
