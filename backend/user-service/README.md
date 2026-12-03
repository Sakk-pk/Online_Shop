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
| `GET` | `/api/users/:id` | Get public user info by ID | Public |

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
cd backend/user-service
npm test
```
