# ── Stage 1: Build stage ─────────────────────────────────────────
# We use node:24-alpine because it is small (alpine = lightweight Linux).
# This stage installs dependencies.
FROM node:24-alpine AS builder

WORKDIR /app

# Copy package files first (Docker caches this layer — faster rebuilds)
COPY package*.json ./

# Install ONLY production dependencies (no dev tools in the final image)
RUN npm ci --omit=dev

# ── Stage 2: Runtime stage ────────────────────────────────────────
# Start fresh from the same base image (keeps the final image clean)
FROM node:24-alpine

WORKDIR /app

# Copy installed node_modules from the builder stage
COPY --from=builder /app/node_modules ./node_modules

# Copy the application source code
COPY . .

# Tell Docker which port this service listens on (documentation only)
EXPOSE 5001

# The command that runs when the container starts
CMD ["npm", "start"]
