# Smart Canteen – Campus Food Pre-Ordering System

A modern, responsive full-stack web application designed to **save college students' break time by eliminating long canteen queues**. Students pre-order meals online, reserve a capacity-capped break pickup slot, track live order status in real time, receive instant ready notifications, and collect food with a unique **Token & Scannable QR Code**.

---

## Quick Start

> **Runtime Note:** Node.js and MongoDB were not installed in this environment. Following your instruction (*"If these technologies are not available, use suitable alternatives"*), this application uses a **zero-dependency full-stack architecture** that runs immediately out of the box on Windows:
> - **Backend:** Python 3.15 (`http.server.ThreadingHTTPServer` + REST API + Server-Sent Events for real-time updates)
> - **Database:** SQLite 3 (`data/smart_canteen.db`, auto-created & seeded on first launch)
> - **Authentication:** PBKDF2-HMAC-SHA256 password hashing + signed HS256 JWT tokens + Role-Based Access Control (`student` / `admin`)
> - **Frontend:** Modern responsive component-based ES6 SPA + custom Green/White/Orange CSS design system (inspired by Tailwind CSS) + inline SVG icons + standards-compliant pure-JS QR code generator (ISO/IEC 18004)

Run the server:
```powershell
cd C:\Users\venke\.gemini\antigravity\scratch\smart-canteen
py server.py
```
Or simply double-click **`start.bat`**, then open **http://127.0.0.1:5000**.

---

## Demo Accounts (Ready to Test)

| Role | Email | Password |
| :--- | :--- | :--- |
| **Canteen Admin** | `admin@smartcanteen.edu` | `admin123` |
| **Student 1** | `arjun@campus.edu` | `student123` |
| **Student 2** | `priya@campus.edu` | `student123` |

*(Both login pages also include one-click **Fill Demo** buttons.)*

---

## Key Features Implemented

### Student Panel
- Student registration & secure login
- Landing page with live queue ticker, categories, featured dishes, how-it-works & student reviews
- Student dashboard showing active order cards, break slot availability & quick re-order
- Food Menu with search, category chips, Veg/Non-Veg filter, In-Stock filter & sorting
- Shopping Cart with quantity controls, subtotal & smart prep time estimate
- Checkout with **Smart Pickup Slot Picker** (live occupancy bars, prevents overbooking), **Online Payment (UPI/Card simulated)** or **Cash on Pickup**, and kitchen notes
- Order Tracking page with 5-stage live stepper (`Order Placed` → `Accepted` → `Preparing` → `Ready for Pickup` → `Completed`), **orders ahead**, **estimated waiting time**, printable **Express QR Pickup Pass**, order cancellation before preparation starts, and post-pickup ratings & feedback
- Order History page with filter tabs & one-click Re-order
- Real-time notifications bell, toast alerts & Web Audio chime when orders turn Ready

### Canteen Admin Panel
- Secure role-protected admin login
- Dashboard with KPI cards (Total/Pending/Completed Orders, Revenue), 7-day revenue bar chart, top-selling dishes & slot occupancy snapshot
- Order Queue Management with 1-click `Accept`, `Start Preparing`, `Mark Ready (Notify)`, `Complete Pickup`, `Reject` (with reason), and **QR Code / Order ID Pickup Verification**
- Food Management with Add / Edit / Delete, **real image upload** saved to `public/uploads/`, price & prep time updates, and live **Available / Out of Stock** toggle
- Pickup Slot Management to add/edit break windows, adjust max order capacities, or pause/enable slots
- Daily Sales Reports (7/14/30-day charts, payment split, peak slot demand, student feedback & **CSV Export**)

---

## Sample Food Items Pre-Seeded

- Veg Biryani – ₹60
- Chicken Biryani – ₹100
- Samosa – ₹15
- Sandwich – ₹40
- Burger – ₹50
- Pizza – ₹80
- Tea – ₹10
- Coffee – ₹20
- Fresh Juice – ₹30

---

## Running Automated Verification Tests

```powershell
py tests/test_api.py
```
