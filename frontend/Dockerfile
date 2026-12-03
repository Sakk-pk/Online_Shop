# Stage 1: Build TanStack Start app with Nitro node-server preset
FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm install --no-audit --no-fund

COPY . .

ARG VITE_PRODUCT_API_URL=http://localhost:5001/api
ARG VITE_ORDER_API_URL=http://localhost:5002/api
ARG VITE_PAYMENT_API_URL=http://localhost:5003/api
ARG VITE_USER_API_URL=http://localhost:5004/api/users

ENV VITE_PRODUCT_API_URL=$VITE_PRODUCT_API_URL
ENV VITE_ORDER_API_URL=$VITE_ORDER_API_URL
ENV VITE_PAYMENT_API_URL=$VITE_PAYMENT_API_URL
ENV VITE_USER_API_URL=$VITE_USER_API_URL
ENV NITRO_PRESET=node-server

RUN npm run build

# Stage 2: Minimal Node runtime serving SSR + static assets
FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0

COPY --from=builder /app/.output ./.output

EXPOSE 3000

CMD ["node", ".output/server/index.mjs"]
