const express = require('express');
const prisma = require('./prisma');
const paymentRoutes = require('./routes/payments');
const { createMetricsMiddleware, metricsHandler } = require('./metrics');
const { createCorsMiddleware } = require('./config/cors');

const app = express();

app.use(createCorsMiddleware());
app.use(express.json());
app.use(createMetricsMiddleware('payment-service'));

app.get('/metrics', metricsHandler);

// Health check verifies both Express and MySQL connectivity
app.get('/health', async (req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    res.json({
      status: 'ok',
      service: 'payment-service',
      database: 'connected',
    });
  } catch (err) {
    console.error('Health check database error:', err.message);
    res.status(503).json({
      status: 'error',
      service: 'payment-service',
      database: 'disconnected',
    });
  }
});

app.use('/api/payments', paymentRoutes);

// 404 handler
app.use((req, res) => {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found.` });
});

// Central error handler
app.use((err, req, res, next) => {
  console.error('Unhandled error:', err.message);
  res.status(500).json({ error: 'Internal server error.' });
});

module.exports = app;
