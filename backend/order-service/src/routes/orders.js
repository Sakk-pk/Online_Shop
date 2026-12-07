const express = require('express');
const prisma = require('../prisma');
const { getProductById } = require('../clients/productClient');
const { authenticateToken } = require('../middleware/auth');

const router = express.Router();

const ALLOWED_STATUSES = [
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
];

function formatOrder(order) {
  return {
    id: order.id,
    order_id: order.id,
    userId: order.userId,
    status: order.status,
    totalAmount: Number(order.totalAmount),
    items: (order.items || []).map((item) => ({
      id: item.id,
      productId: item.productId,
      productName: item.productName,
      quantity: item.quantity,
      unitPrice: Number(item.unitPrice),
    })),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

// GET /api/orders/me?page=1&limit=20
// Returns only the authenticated user's orders.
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

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where: { userId },
        skip,
        take: limit,
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.order.count({ where: { userId } }),
    ]);

    res.json({
      orders: orders.map(formatOrder),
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

// GET /api/orders?page=1&limit=20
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

    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where: { userId },
        skip,
        take: limit,
        include: { items: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.order.count({ where: { userId } }),
    ]);

    res.json({
      orders: orders.map(formatOrder),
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

// GET /api/orders/:id
router.get('/:id', authenticateToken, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res
        .status(400)
        .json({ error: 'Order ID must be a positive integer.' });
    }

    const order = await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    if (Number(order.userId) !== Number(req.user.userId)) {
      return res
        .status(403)
        .json({ error: 'You are not authorized to access this order.' });
    }

    res.json({ order: formatOrder(order) });
  } catch (err) {
    next(err);
  }
});

// POST /api/orders
// Validates items against Product Service before saving the order.
router.post('/', authenticateToken, async (req, res, next) => {
  try {
    const { items } = req.body;
    const userId = Number(req.user.userId);

    if (!Array.isArray(items) || items.length === 0) {
      return res
        .status(400)
        .json({ error: 'Order must contain at least one item.' });
    }

    const resolvedItems = [];
    let totalAmount = 0;

    for (const rawItem of items) {
      const productId = Number(rawItem.product_id ?? rawItem.productId);
      const quantity = Number(rawItem.quantity);

      if (
        !Number.isInteger(productId) ||
        productId < 1 ||
        !Number.isInteger(quantity) ||
        quantity < 1
      ) {
        return res.status(400).json({
          error:
            'Each item must have a valid positive integer product_id and quantity.',
        });
      }

      const product = await getProductById(productId);

      if (
        typeof product.stockQuantity === 'number' &&
        product.stockQuantity < quantity
      ) {
        return res.status(400).json({
          error: `Insufficient stock for ${product.name}. Available: ${product.stockQuantity}.`,
        });
      }

      const unitPrice = Number(product.price);
      totalAmount += unitPrice * quantity;

      resolvedItems.push({
        productId,
        productName: product.name,
        quantity,
        unitPrice,
      });
    }

    totalAmount = Math.round(totalAmount * 100) / 100;

    const order = await prisma.order.create({
      data: {
        userId,
        status: 'confirmed',
        totalAmount,
        items: {
          create: resolvedItems,
        },
      },
      include: { items: true },
    });

    res.status(201).json({
      message: 'Order placed successfully.',
      order: formatOrder(order),
    });
  } catch (err) {
    if (err.statusCode) {
      return res.status(err.statusCode).json({ error: err.message });
    }
    next(err);
  }
});

// PATCH /api/orders/:id/status
router.patch('/:id/status', authenticateToken, async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res
        .status(400)
        .json({ error: 'Order ID must be a positive integer.' });
    }

    const { status } = req.body;
    if (typeof status !== 'string' || !ALLOWED_STATUSES.includes(status)) {
      return res.status(400).json({
        error: `Invalid status. Allowed values: ${ALLOWED_STATUSES.join(', ')}.`,
      });
    }

    const existing = await prisma.order.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Order not found.' });
    }

    if (Number(existing.userId) !== Number(req.user.userId)) {
      return res
        .status(403)
        .json({ error: 'You are not authorized to update this order.' });
    }

    const updated = await prisma.order.update({
      where: { id },
      data: { status },
      include: { items: true },
    });

    res.json({ order: formatOrder(updated) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
