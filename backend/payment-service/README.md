# Payment Service

Microservice responsible for processing and recording customer payments in the **Online Shop** e-commerce platform.

---

## 1. Overview & Service Communication

`payment-service` owns its own MySQL database (`payments_db`) and communicates with `order-service` over HTTP to verify order existence, read the real `totalAmount`, and confirm pending orders after payment succeeds (`PATCH /api/orders/:id/status` using `INTERNAL_SERVICE_SECRET`).

```text
Client / Frontend
        │
        │ POST /api/payments (port 5003)
        ▼
Payment Service (Node.js + Express + Prisma) ──▶ GET /api/orders/:id ──▶ Order Service (5002)
        │
        ▼
MySQL 8.4 (payments_db, port 3309 on host)
```

---

## 2. API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/health` | Express + `payments_db` health check |
| `POST` | `/api/payments` | Process/record a payment for an order |
| `GET` | `/api/payments?page=1&limit=20` | List paginated payments |
| `GET` | `/api/payments/:id` | Get a single payment by ID |
| `GET` | `/api/payments/order/:orderId` | Get all payments for a specific order |

---

## 3. Environment Variables (CORS)

Set `CORS_ALLOWED_ORIGINS` to a comma-separated list of exact `http://` or `https://` browser origins:

- Local development example: `CORS_ALLOWED_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"`
- Production placeholder: `CORS_ALLOWED_ORIGINS="https://your-shop-frontend.example.com"`
- Missing or blank `CORS_ALLOWED_ORIGINS` fails closed (no browser origins allowed). Wildcards (`*`) and malformed origins fail startup validation. Requests without an `Origin` header continue working.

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
cd backend/payment-service
npm test
```
