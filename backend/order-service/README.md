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

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health` | Express + `orders_db` health check |
| `POST` | `/api/orders` | Create a new order (validates items with Product Service) |
| `GET` | `/api/orders?page=1&limit=20` | List paginated orders |
| `GET` | `/api/orders/:id` | Get a single order with its items |
| `PATCH` | `/api/orders/:id/status` | Update order status (`pending`, `confirmed`, `shipped`, `delivered`, `cancelled`) |

---

## 3. Running with Docker Compose

From `Online_shop/`:

```bash
docker compose up -d --build
docker compose ps
```

---

## 4. Running Tests

```bash
cd backend/order-service
npm test
```
