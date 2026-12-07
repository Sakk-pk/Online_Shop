# Order Service

Microservice responsible for creating and managing customer orders in the **Online Shop** e-commerce platform.

---

## 1. Overview & Service Communication

`order-service` owns its own MySQL database (`orders_db`) and communicates with `product-service` over HTTP to verify product existence, stock, and prices before creating an order.

```text
React Frontend (Checkout)
        │
        │ POST /api/orders (port 5002)
        ▼
Order Service (Node.js + Express + Prisma) ──▶ GET /api/products/:id ──▶ Product Service (5001)
        │
        ▼
MySQL 8.4 (orders_db, port 3308 on host)
```

---

## 2. API Endpoints

| Method | Endpoint | Purpose | Auth |
|---|---|---|---|
| `GET` | `/health` | Express + `orders_db` health check | Public |
| `POST` | `/api/orders` | Create a new order (validates items with Product Service) | Bearer JWT |
| `GET` | `/api/orders?page=1&limit=20` | List authenticated user's paginated orders | Bearer JWT |
| `GET` | `/api/orders/me?page=1&limit=20` | List authenticated user's paginated orders | Bearer JWT |
| `GET` | `/api/orders/:id` | Get a single order with its items (owner only) | Bearer JWT |
| `PATCH` | `/api/orders/:id/status` | Update order status (`pending`, `confirmed`, `shipped`, `delivered`, `cancelled`) | Internal Service Secret (`x-internal-service-secret`) |

---

## 3. Environment Variables (CORS)

Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact `http://` or `https://` browser origins:

- Local development example: `CORS_ALLOWED_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"`
- Production placeholder: `CORS_ALLOWED_ORIGINS="https://your-shop-frontend.example.com"`
- Missing or blank `CORS_ALLOWED_ORIGINS` fails closed (no browser origins allowed). Wildcards (`*`) and malformed origins fail startup validation. Requests without an `Origin` header (such as internal calls from `payment-service`) continue working.

---

## 4. Running with Docker Compose

From `Online_shop/`:

```bash
docker compose up -d --build
docker compose ps
```

---

## 5. Running Tests

```bash
cd backend/order-service
npm test
```
