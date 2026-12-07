# User Service

Microservice responsible for user registration, login, and JWT authentication in the **Online Shop** e-commerce platform.

---

## 1. Overview

`user-service` owns its own MySQL database (`users_db`, host port `3310`) and issues JWT tokens using `bcryptjs` and `jsonwebtoken`.

---

## 2. API Endpoints

| Method | Endpoint | Purpose | Auth |
|---|---|---|---|
| `GET` | `/health` | Express + `users_db` health check | Public |
| `POST` | `/api/users/register` | Register a new user & return JWT token | Public |
| `POST` | `/api/users/login` | Log in with email & password & return JWT | Public |
| `GET` | `/api/users/profile` | Get logged-in user's profile | Bearer JWT |
| `GET` | `/api/users/:id` | Get user info by ID (own account only) | Bearer JWT |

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
cd backend/user-service
npm test
```
