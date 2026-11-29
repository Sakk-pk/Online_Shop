const crypto = require('node:crypto');
const express = require('express');
const prisma = require('../prisma');
const { getOrderById } = require('../clients/orderClient');

const router = express.Router();

const ALLOWED_METHODS = ['card', 'cash', 'bank_transfer'];

function formatPayment(payment) {
  return {
    id: payment.id,
    orderId: payment.orderId,
    amount: Number(payment.amount),
    currency: payment.currency,
    method: payment.method,
    status: payment.status,
    transactionRef: payment.transactionRef,
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

function parsePositiveInt(value, defaultValue) {
  if (value === undefined) return defaultValue;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return null;
  }
  return parsed;
}

// GET /api/payments?page=1&limit=20
router.get('/', async (req, res, next) => {
  try {
    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 20);

    if (page === null || limit === null || limit > 100) {
      return res.status(400).json({
        error:
          'Invalid pagination parameters. "page" must be >= 1 and "limit" must be between 1 and 100.',
      });
    }

    const skip = (page - 1) * limit;

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.payment.count(),
    ]);

    res.json({
      payments: payments.map(formatPayment),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/payments/order/:orderId
// Registered before /:id so "order" is not treated as a payment ID.
router.get('/order/:orderId', async (req, res, next) => {
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId < 1) {
      return res
        .status(400)
        .json({ error: 'Order ID must be a positive integer.' });
    }

    const payments = await prisma.payment.findMany({
      where: { orderId },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      payments: payments.map(formatPayment),
      orderId,
      count: payments.length,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/payments/:id
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res
        .status(400)
        .json({ error: 'Payment ID must be a positive integer.' });
    }

    const payment = await prisma.payment.findUnique({
      where: { id },
    });

    if (!payment) {
      return res.status(404).json({ error: 'Payment not found.' });
    }

    res.json({ payment: formatPayment(payment) });
  } catch (err) {
    next(err);
  }
});

// POST /api/payments
// Verifies the order against Order Service before recording payment.
router.post('/', async (req, res, next) => {
  try {
    const rawOrderId = req.body.order_id ?? req.body.orderId;
    const orderId = Number(rawOrderId);
    const method = (req.body.method || 'card').toString().toLowerCase();
    const currency = (req.body.currency || 'USD').toString().toUpperCase();

    if (!Number.isInteger(orderId) || orderId < 1) {
      return res
        .status(400)
        .json({ error: 'A valid positive integer order_id is required.' });
    }

    if (!ALLOWED_METHODS.includes(method)) {
      return res.status(400).json({
        error: `Invalid payment method. Allowed values: ${ALLOWED_METHODS.join(', ')}.`,
      });
    }

    const order = await getOrderById(orderId);
    const amount = Number(order.totalAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      return res
        .status(400)
        .json({ error: 'Order total amount must be greater than zero.' });
    }

    const transactionRef = `TXN-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

    const payment = await prisma.payment.create({
      data: {
        orderId,
        amount,
        currency,
        method,
        status: 'paid',
        transactionRef,
      },
    });

    res.status(201).json({
      message: 'Payment processed successfully.',
      payment: formatPayment(payment),
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    next(err);
  }
});

module.exports = router;
