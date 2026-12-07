const express = require('express');
const prisma = require('../prisma');
const {
  getProductById,
  decrementStock,
  restoreStock,
} = require('../clients/productClient');
const {
  authenticateToken,
  authenticateInternalService,
} = require('../middleware/auth');

const router = express.Router();

const ALLOWED_STATUSES = [
  'pending',
  'confirmed',
  'shipped',
  'delivered',
  'cancelled',
];

const ALLOWED_STATUS_TRANSITIONS = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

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

    const parsedItems = [];
    const totalsByProduct = new Map();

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

      parsedItems.push({ productId, quantity });
      totalsByProduct.set(
        productId,
        (totalsByProduct.get(productId) || 0) + quantity
      );
    }

    const productCache = new Map();
    for (const [productId, totalQuantity] of totalsByProduct.entries()) {
      const product = await getProductById(productId);

      if (
        typeof product.stockQuantity === 'number' &&
        product.stockQuantity < totalQuantity
      ) {
        return res.status(400).json({
          error: `Insufficient stock for ${product.name}. Available: ${product.stockQuantity}.`,
        });
      }

      productCache.set(productId, product);
    }

    const resolvedItems = [];
    let totalAmount = 0;

    for (const { productId, quantity } of parsedItems) {
      const product = productCache.get(productId);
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
        status: 'pending',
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

async function safelyReadOrder(id) {
  try {
    return await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
  } catch {
    return null;
  }
}

async function confirmPendingOrder(existing) {
  const id = existing.id;
  await decrementStock(id, existing.items);

  try {
    const updated = await prisma.order.updateMany({
      where: { id, status: 'pending' },
      data: { status: 'confirmed' },
    });

    if (updated.count === 1) {
      const confirmed = await prisma.order.findUnique({
        where: { id },
        include: { items: true },
      });
      return { status: 200, body: { order: formatOrder(confirmed) } };
    }

    const latest = await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (latest && latest.status === 'confirmed') {
      return { status: 200, body: { order: formatOrder(latest) } };
    }

    try {
      await restoreStock(id);
    } catch (restoreErr) {
      console.error(
        `Failed to restore stock after concurrent confirmation rejection for order ${id}:`,
        restoreErr.message
      );
      return {
        status: 503,
        body: {
          error:
            'Order state changed before confirmation and stock restoration failed. Reconciliation required.',
        },
      };
    }

    return {
      status: 409,
      body: {
        error: `Cannot transition order status from "${latest ? latest.status : 'unknown'}" to "confirmed".`,
      },
    };
  } catch (dbErr) {
    const recheck = await safelyReadOrder(id);
    if (recheck && recheck.status === 'confirmed') {
      return { status: 200, body: { order: formatOrder(recheck) } };
    }

    if (recheck && recheck.status !== 'confirmed') {
      try {
        await restoreStock(id);
      } catch (restoreErr) {
        console.error(
          `Failed to compensate stock after order ${id} DB error:`,
          restoreErr.message
        );
        return {
          status: 503,
          body: {
            error:
              'Order confirmation failed and compensating stock restoration failed. Reconciliation required.',
          },
        };
      }
      throw dbErr;
    }

    console.error(
      `Ambiguous database error confirming order ${id}; retaining stock deduction pending reconciliation:`,
      dbErr.message
    );
    return {
      status: 503,
      body: {
        error:
          'Unable to verify order confirmation after a database error. Reconciliation required.',
      },
    };
  }
}

async function cancelConfirmedOrder(existing) {
  const id = existing.id;
  await restoreStock(id);

  try {
    const updated = await prisma.order.updateMany({
      where: { id, status: 'confirmed' },
      data: { status: 'cancelled' },
    });

    if (updated.count === 1) {
      const cancelled = await prisma.order.findUnique({
        where: { id },
        include: { items: true },
      });
      return { status: 200, body: { order: formatOrder(cancelled) } };
    }

    const latest = await prisma.order.findUnique({
      where: { id },
      include: { items: true },
    });
    if (latest && latest.status === 'cancelled') {
      return { status: 200, body: { order: formatOrder(latest) } };
    }

    try {
      await decrementStock(id, existing.items);
    } catch (redeductErr) {
      console.error(
        `Failed to re-deduct stock after concurrent cancellation conflict for order ${id}:`,
        redeductErr.message
      );
      return {
        status: 503,
        body: {
          error:
            'Order cancellation conflicted with a concurrent update and stock rollback failed. Reconciliation required.',
        },
      };
    }

    return {
      status: 409,
      body: {
        error: `Cannot transition order status from "${latest ? latest.status : 'unknown'}" to "cancelled".`,
      },
    };
  } catch (dbErr) {
    const recheck = await safelyReadOrder(id);
    if (recheck && recheck.status === 'cancelled') {
      return { status: 200, body: { order: formatOrder(recheck) } };
    }

    if (recheck && recheck.status === 'confirmed') {
      try {
        await decrementStock(id, existing.items);
      } catch (redeductErr) {
        console.error(
          `Failed to re-deduct stock after failed cancellation DB write for order ${id}:`,
          redeductErr.message
        );
        return {
          status: 503,
          body: {
            error:
              'Order cancellation failed and stock rollback failed. Reconciliation required.',
          },
        };
      }
      throw dbErr;
    }

    console.error(
      `Ambiguous database error cancelling confirmed order ${id}; stock was restored:`,
      dbErr.message
    );
    return {
      status: 503,
      body: {
        error:
          'Unable to verify order cancellation after a database error. Reconciliation required.',
      },
    };
  }
}

// PATCH /api/orders/:id/status (trusted internal services only)
router.patch(
  '/:id/status',
  authenticateInternalService,
  async (req, res, next) => {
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

      const existing = await prisma.order.findUnique({
        where: { id },
        include: { items: true },
      });
      if (!existing) {
        return res.status(404).json({ error: 'Order not found.' });
      }

      const allowedNextStatuses =
        ALLOWED_STATUS_TRANSITIONS[existing.status] || [];
      if (!allowedNextStatuses.includes(status)) {
        return res.status(409).json({
          error: `Cannot transition order status from "${existing.status}" to "${status}".`,
        });
      }

      if (existing.status === 'pending' && status === 'confirmed') {
        const result = await confirmPendingOrder(existing);
        return res.status(result.status).json(result.body);
      }

      if (existing.status === 'confirmed' && status === 'cancelled') {
        const result = await cancelConfirmedOrder(existing);
        return res.status(result.status).json(result.body);
      }

      const result = await prisma.order.updateMany({
        where: { id, status: existing.status },
        data: { status },
      });
      if (result.count === 0) {
        const latest = await prisma.order.findUnique({
          where: { id },
          include: { items: true },
        });
        if (latest && latest.status === status) {
          return res.json({ order: formatOrder(latest) });
        }
        return res.status(409).json({
          error: `Cannot transition order status from "${latest ? latest.status : 'unknown'}" to "${status}".`,
        });
      }

      const updated = await prisma.order.findUnique({
        where: { id },
        include: { items: true },
      });

      res.json({ order: formatOrder(updated) });
    } catch (err) {
      if (err.statusCode) {
        return res.status(err.statusCode).json({
          error: err.message,
          ...(err.code ? { code: err.code } : {}),
        });
      }
      next(err);
    }
  }
);

module.exports = router;
