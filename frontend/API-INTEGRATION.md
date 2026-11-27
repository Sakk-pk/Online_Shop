# MiniShop API integration

MiniShop is frontend-only. Existing TanStack routing is retained because this host requires it; React, Tailwind, Axios, and Lucide implement the customer experience. There is no backend, authentication, shipping, or payment system.

## Configuration

Browser-side Axios clients use these public environment variables, with the requested defaults:

```
VITE_PRODUCT_API_URL=http://localhost:5001/api
VITE_ORDER_API_URL=http://localhost:5002/api
```

`localhost` refers to the shopper's computer. For a hosted site, set reachable HTTPS service URLs and allow the site's origin in both services' CORS configurations. The frontend never proxies requests or creates microservices.

## Products

- GET /products accepts an array, `{ products: [...] }`, or `{ data: [...] }`.
- GET /products/:id accepts a product, `{ product: {...} }`, or `{ data: {...} }`.
- Product fields: `id` (or `product_id`), `name` (or `product_name`), `price`, optional `description`, `category`, and `image` (or `image_url` / `imageUrl`). Prices are displayed in USD; change the currency in `src/context/cart-model.ts` if needed. Supply absolute image URLs from the Product Service.

## Orders

POST /orders sends the following proposed contract, isolated in `orderPayload` in `src/services/orderService.ts` so it can be adjusted to the independently developed backend:

```json
{"items":[{"product_id":"1","quantity":2,"price":95}],"total_amount":190}
```

The service must validate products, quantities, and prices itself. HTTP success is treated as confirmation unless `success: false` is returned. A confirmation can be direct, under `order`, or under `data`, with optional `id` / `order_id` and `status` / `order_status`. Failed requests retain the cart. No payment information is collected.

## Development preview

The live catalog always requests the Product Service; sample products never silently replace it. If the service is unavailable, an explicit “Explore preview collection” button enables the separate development collection. Preview products are labelled and cannot be submitted to the Order Service. Live checkout never fabricates an order confirmation.

## Cart

React context holds the cart; `minishop-cart-v1` in localStorage preserves it on the shopper's device. Storage is read only after hydration. Unavailable storage falls back to in-memory cart state.
