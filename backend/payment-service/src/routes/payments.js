const crypto = require('node:crypto');
const express = require('express');
const prisma = require('../prisma');
const { getOrderById, updateOrderStatus } = require('../clients/orderClient');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

const ALLOWED_METHODS = ['card', 'cash', 'bank_transfer'];
const DUPLICATE_PAYMENT_ERROR =
  'Payment has already been completed for this order.';
const PAYMENT_IN_PROGRESS_ERROR =
  'A payment is already being processed for this order.';

function generateTransactionRef() {
  return `TXN-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

async function claimOrReconcilePayment({
  order,
  userId,
  orderId,
  amount,
  currency,
  method,
}) {
  const existingPayment = await prisma.payment.findUnique({
    where: { orderId },
  });

  if (existingPayment) {
    if (existingPayment.status === 'paid') {
      return { status: 409, error: DUPLICATE_PAYMENT_ERROR };
    }

    if (existingPayment.status === 'pending') {
      if (order.status === 'confirmed') {
        const reconciled = await prisma.payment.updateMany({
          where: { id: existingPayment.id, status: 'pending' },
          data: { status: 'paid' },
        });
        if (reconciled.count === 0) {
          return { status: 409, error: DUPLICATE_PAYMENT_ERROR };
        }
        const paidPayment = await prisma.payment.findUnique({
          where: { id: existingPayment.id },
        });
        return { reconciledPayment: paidPayment };
      }

      if (order.status === 'cancelled') {
        await prisma.payment.updateMany({
          where: { id: existingPayment.id, status: 'pending' },
          data: { status: 'failed' },
        });
        return {
          status: 409,
          error: `Cannot pay for an order with status "${order.status}".`,
        };
      }

      return { status: 409, error: PAYMENT_IN_PROGRESS_ERROR };
    }

    if (existingPayment.status === 'failed') {
      if (order.status !== 'pending') {
        return {
          status: 409,
          error: `Cannot pay for an order with status "${order.status}".`,
        };
      }

      const claimed = await prisma.payment.updateMany({
        where: { id: existingPayment.id, status: 'failed' },
        data: {
          amount,
          currency,
          method,
          status: 'pending',
          transactionRef: generateTransactionRef(),
        },
      });
      if (claimed.count === 0) {
        return { status: 409, error: PAYMENT_IN_PROGRESS_ERROR };
      }

      const payment = await prisma.payment.findUnique({
        where: { id: existingPayment.id },
      });
      return { claimedPayment: payment };
    }

    return { status: 409, error: DUPLICATE_PAYMENT_ERROR };
  }

  if (order.status !== 'pending') {
    return {
      status: 409,
      error: `Cannot pay for an order with status "${order.status}".`,
    };
  }

  try {
    const payment = await prisma.payment.create({
      data: {
        userId,
        orderId,
        amount,
        currency,
        method,
        status: 'pending',
        transactionRef: generateTransactionRef(),
      },
    });
    return { claimedPayment: payment };
  } catch (createErr) {
    if (createErr.code === 'P2002') {
      return { status: 409, error: PAYMENT_IN_PROGRESS_ERROR };
    }
    throw createErr;
  }
}

async function confirmOrderWithReconciliation({
  orderId,
  authHeader,
  claimedPayment,
}) {
  try {
    const confirmedOrder = await updateOrderStatus(orderId, 'confirmed');
    return { confirmedOrder };
  } catch (confirmErr) {
    let latestOrder = null;
    try {
      latestOrder = await getOrderById(orderId, authHeader);
    } catch {
      latestOrder = null;
    }

    if (latestOrder && latestOrder.status === 'confirmed') {
      return { confirmedOrder: latestOrder };
    }

    if (latestOrder && latestOrder.status === 'pending') {
      await prisma.payment.updateMany({
        where: { id: claimedPayment.id, status: 'pending' },
        data: { status: 'failed' },
      });
      return {
        errorStatus: confirmErr.statusCode || 503,
        errorMessage: confirmErr.message,
      };
    }

    if (latestOrder) {
      await prisma.payment.updateMany({
        where: { id: claimedPayment.id, status: 'pending' },
        data: { status: 'failed' },
      });
      return {
        errorStatus: 409,
        errorMessage: `Cannot pay for an order with status "${latestOrder.status}".`,
      };
    }

    return {
      errorStatus: 503,
      errorMessage:
        'Unable to verify order confirmation status. Please retry shortly.',
    };
  }
}

function formatPayment(payment) {
  return {
    id: payment.id,
    userId: payment.userId,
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

// GET /api/payments/me?page=1&limit=20
// Returns only the authenticated user's payments.
router.get('/me', authenticateToken, async (req, res, next) => {
  try {
    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 20);

    if (page === null || limit === null || limit > 100) {
      return res.status(400).json({
        error:
          'Invalid pagination parameters. "page" must be >= 1 and "limit" must be between 1 and 100.',
      });
    }

    const userId = Number(req.user.userId);
    const skip = (page - 1) * limit;

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where: { userId },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.payment.count({ where: { userId } }),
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

function parsePositiveInt(value, defaultValue) {
  if (value === undefined) return defaultValue;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) {
    return null;
  }
  return parsed;
}

// GET /api/payments?page=1&limit=20
router.get('/', authenticateToken, async (req, res, next) => {
  try {
    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 20);

    if (page === null || limit === null || limit > 100) {
      return res.status(400).json({
        error:
          'Invalid pagination parameters. "page" must be >= 1 and "limit" must be between 1 and 100.',
      });
    }

    const userId = Number(req.user.userId);
    const skip = (page - 1) * limit;

    const [payments, total] = await Promise.all([
      prisma.payment.findMany({
        where: { userId },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.payment.count({ where: { userId } }),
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
router.get('/order/:orderId', authenticateToken, async (req, res, next) => {
  try {
    const orderId = Number(req.params.orderId);
    if (!Number.isInteger(orderId) || orderId < 1) {
      return res
        .status(400)
        .json({ error: 'Order ID must be a positive integer.' });
    }

    const userId = Number(req.user.userId);
    const payments = await prisma.payment.findMany({
      where: { orderId, userId },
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
router.get('/:id', authenticateToken, async (req, res, next) => {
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

    if (Number(payment.userId) !== Number(req.user.userId)) {
      return res
        .status(403)
        .json({ error: 'You are not authorized to access this payment.' });
    }

    res.json({ payment: formatPayment(payment) });
  } catch (err) {
    next(err);
  }
});

// POST /api/payments
// Verifies the order against Order Service before recording payment.
router.post('/', authenticateToken, async (req, res, next) => {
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

    const order = await getOrderById(orderId, req.headers.authorization);
    const userId = Number(req.user.userId);

    if (Number(order.userId) !== userId) {
      return res.status(403).json({
        error: 'You are not allowed to pay for an order that belongs to another account.',
      });
    }

    const amount = Number(order.totalAmount);

    if (!Number.isFinite(amount) || amount <= 0) {
      return res
        .status(400)
        .json({ error: 'Order total amount must be greater than zero.' });
    }

    const claimResult = await claimOrReconcilePayment({
      order,
      userId,
      orderId,
      amount,
      currency,
      method,
    });

    if (claimResult.error) {
      return res.status(claimResult.status).json({ error: claimResult.error });
    }

    if (claimResult.reconciledPayment) {
      return res.status(200).json({
        message: 'Payment processed successfully.',
        payment: formatPayment(claimResult.reconciledPayment),
        orderStatus: 'confirmed',
      });
    }

    const confirmResult = await confirmOrderWithReconciliation({
      orderId,
      authHeader: req.headers.authorization,
      claimedPayment: claimResult.claimedPayment,
    });

    if (confirmResult.errorStatus) {
      return res
        .status(confirmResult.errorStatus)
        .json({ error: confirmResult.errorMessage });
    }

    const paidPayment = await prisma.payment.update({
      where: { id: claimResult.claimedPayment.id },
      data: { status: 'paid' },
    });

    res.status(201).json({
      message: 'Payment processed successfully.',
      payment: formatPayment(paidPayment),
      orderStatus: confirmResult.confirmedOrder.status || 'confirmed',
    });
  } catch (err) {
    if (err.code === 'P2002') {
      return res.status(409).json({ error: DUPLICATE_PAYMENT_ERROR });
    }
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    next(err);
  }
});

module.exports = router;
