// app.js — the main entry point of the Product Service
// This file: loads config, sets up Express, registers routes, and starts the server.

require('dotenv').config(); // reads variables from the .env file

const express  = require('express');
const cors     = require('cors');
const products = require('./routes/products');

const app  = express();
const PORT = process.env.PORT || 5001;

// ── Middleware ────────────────────────────────────────────────────
// cors()       → allows the React frontend (different port) to call this API
// express.json → lets Express read JSON from request bodies (POST, PUT)
app.use(cors());
app.use(express.json());

// ── Health check ──────────────────────────────────────────────────
// A simple endpoint that returns "ok". Docker and monitoring tools use this
// to know the service is alive and ready to accept traffic.
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'product-service' });
});

// ── Routes ────────────────────────────────────────────────────────
// Everything that starts with /api/products goes to routes/products.js
app.use('/api/products', products);

// ── 404 handler ───────────────────────────────────────────────────
// If no route matched, send a clear error instead of an empty response.
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found.` });
});

// ── Start the server ──────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅ Product Service running on http://localhost:${PORT}`);
  console.log(`   Health: http://localhost:${PORT}/health`);
  console.log(`   Products: http://localhost:${PORT}/api/products`);
});

module.exports = app;
