const express = require('express');
const prisma = require('../prisma');
const { authenticateInternalService } = require('../middleware/auth');

const router = express.Router();

function formatProduct(product) {
  return {
    id: product.id,
    name: product.name,
    description: product.description,
    price: Number(product.price),
    category: product.category,
    imageUrl: product.imageUrl,
    stockQuantity: product.stockQuantity,
    createdAt: product.createdAt,
    updatedAt: product.updatedAt,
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

function normalizeStockItems(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return { error: 'Items array must contain at least one product entry.' };
  }

  const totalsByProduct = new Map();
  for (const rawItem of rawItems) {
    const productId = Number(
      rawItem && (rawItem.productId ?? rawItem.product_id)
    );
    const quantity = Number(rawItem && rawItem.quantity);

    if (
      !Number.isInteger(productId) ||
      productId < 1 ||
      !Number.isInteger(quantity) ||
      quantity < 1
    ) {
      return {
        error:
          'Each item must specify positive integer productId and quantity.',
      };
    }

    totalsByProduct.set(
      productId,
      (totalsByProduct.get(productId) || 0) + quantity
    );
  }

  // Sort by productId so concurrent multi-item transactions lock rows in the same order.
  const items = Array.from(totalsByProduct.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([productId, quantity]) => ({ productId, quantity }));

  return { items };
}

async function applyAtomicStockDecrements(tx, items) {
  for (const item of items) {
    const updated = await tx.product.updateMany({
      where: {
        id: item.productId,
        stockQuantity: { gte: item.quantity },
      },
      data: {
        stockQuantity: { decrement: item.quantity },
      },
    });

    if (updated.count === 0) {
      const product = await tx.product.findUnique({
        where: { id: item.productId },
      });
      if (!product) {
        const notFound = new Error(`Product ${item.productId} not found.`);
        notFound.statusCode = 404;
        throw notFound;
      }
      const stockErr = new Error(
        `Insufficient stock for ${product.name}. Available: ${product.stockQuantity}.`
      );
      stockErr.statusCode = 409;
      stockErr.code = 'INSUFFICIENT_STOCK';
      throw stockErr;
    }
  }
}

async function runDecrementWithRetry(orderId, items) {
  const maxAttempts = 3;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      return await prisma.$transaction(async (tx) => {
        const existing = await tx.stockDeduction.findUnique({
          where: { orderId },
        });

        if (!existing) {
          await tx.stockDeduction.create({
            data: {
              orderId,
              status: 'deducted',
              items: {
                create: items,
              },
            },
          });

          await applyAtomicStockDecrements(tx, items);
          return {
            alreadyProcessed: false,
            status: 'deducted',
            orderId,
          };
        }

        const lockedRows = await tx.$queryRaw`
          SELECT id, status FROM stock_deductions WHERE id = ${existing.id} FOR UPDATE
        `;
        const lockedStatus = lockedRows[0] && lockedRows[0].status;

        if (lockedStatus === 'deducted') {
          return {
            alreadyProcessed: true,
            status: 'deducted',
            orderId,
          };
        }

        if (lockedStatus === 'restored') {
          const reclaimed = await tx.stockDeduction.updateMany({
            where: { id: existing.id, status: 'restored' },
            data: { status: 'deducted' },
          });

          if (reclaimed.count === 0) {
            const conflict = new Error(
              'Stock deduction state changed concurrently.'
            );
            conflict.statusCode = 409;
            throw conflict;
          }

          await tx.stockDeductionItem.deleteMany({
            where: { deductionId: existing.id },
          });
          await tx.stockDeductionItem.createMany({
            data: items.map((item) => ({
              deductionId: existing.id,
              productId: item.productId,
              quantity: item.quantity,
            })),
          });

          await applyAtomicStockDecrements(tx, items);
          return {
            alreadyProcessed: false,
            status: 'deducted',
            orderId,
          };
        }

        const invalidState = new Error(
          `Cannot deduct stock from state "${lockedStatus}".`
        );
        invalidState.statusCode = 409;
        throw invalidState;
      });
    } catch (err) {
      const isRetryableRace = err.code === 'P2002' || err.code === 'P2034';
      if (isRetryableRace && attempt < maxAttempts) {
        continue;
      }
      throw err;
    }
  }
}

// POST /api/products/internal/stock/decrement (internal services only)
// Registered before /:id so "internal" is never parsed as a product ID.
router.post(
  '/internal/stock/decrement',
  authenticateInternalService,
  async (req, res, next) => {
    try {
      const orderId = parsePositiveInt(
        req.body && (req.body.orderId ?? req.body.order_id),
        null
      );
      if (orderId === null) {
        return res
          .status(400)
          .json({ error: 'A valid positive integer orderId is required.' });
      }

      const normalized = normalizeStockItems(req.body && req.body.items);
      if (normalized.error) {
        return res.status(400).json({ error: normalized.error });
      }

      const result = await runDecrementWithRetry(orderId, normalized.items);
      return res.json(result);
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

// POST /api/products/internal/stock/restore (internal services only)
router.post(
  '/internal/stock/restore',
  authenticateInternalService,
  async (req, res, next) => {
    try {
      const orderId = parsePositiveInt(
        req.body && (req.body.orderId ?? req.body.order_id),
        null
      );
      if (orderId === null) {
        return res
          .status(400)
          .json({ error: 'A valid positive integer orderId is required.' });
      }

      const result = await prisma.$transaction(async (tx) => {
        const existing = await tx.stockDeduction.findUnique({
          where: { orderId },
        });

        if (!existing) {
          return { restored: false, status: 'not_found', orderId };
        }

        const lockedRows = await tx.$queryRaw`
          SELECT id, status FROM stock_deductions WHERE id = ${existing.id} FOR UPDATE
        `;
        const lockedStatus = lockedRows[0] && lockedRows[0].status;

        if (lockedStatus !== 'deducted') {
          return { restored: false, status: 'already_restored', orderId };
        }

        const items = await tx.stockDeductionItem.findMany({
          where: { deductionId: existing.id },
          orderBy: { productId: 'asc' },
        });

        const updated = await tx.stockDeduction.updateMany({
          where: { id: existing.id, status: 'deducted' },
          data: { status: 'restored' },
        });

        if (updated.count === 0) {
          return { restored: false, status: 'already_restored', orderId };
        }

        for (const item of items) {
          await tx.product.updateMany({
            where: { id: item.productId },
            data: { stockQuantity: { increment: item.quantity } },
          });
        }

        return { restored: true, status: 'restored', orderId };
      });

      return res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

// GET /api/products/search?q=shoes
// Registered before /:id so "search" is not treated as an ID.
router.get('/search', async (req, res, next) => {
  try {
    const rawQuery = req.query.q;
    if (typeof rawQuery !== 'string' || rawQuery.trim().length === 0) {
      return res.status(400).json({
        error: 'Query parameter "q" is required and cannot be empty.',
      });
    }

    const q = rawQuery.trim();
    const products = await prisma.product.findMany({
      where: {
        name: {
          contains: q,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      products: products.map(formatProduct),
      query: q,
      count: products.length,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/products/category/:category
// Registered before /:id so "category" is not treated as an ID.
router.get('/category/:category', async (req, res, next) => {
  try {
    const category = req.params.category.trim();
    if (!category) {
      return res.status(400).json({ error: 'Category parameter is required.' });
    }

    const products = await prisma.product.findMany({
      where: {
        category: {
          equals: category,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    res.json({
      products: products.map(formatProduct),
      category,
      count: products.length,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/products?page=1&limit=20
router.get('/', async (req, res, next) => {
  try {
    const page = parsePositiveInt(req.query.page, 1);
    const limit = parsePositiveInt(req.query.limit, 20);

    if (page === null || limit === null || limit > 100) {
      return res.status(400).json({
        error: 'Invalid pagination parameters. "page" must be >= 1 and "limit" must be between 1 and 100.',
      });
    }

    const skip = (page - 1) * limit;

    const [products, total] = await Promise.all([
      prisma.product.findMany({
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      prisma.product.count(),
    ]);

    res.json({
      products: products.map(formatProduct),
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

// GET /api/products/:id
router.get('/:id', async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id < 1) {
      return res.status(400).json({ error: 'Product ID must be a positive integer.' });
    }

    const product = await prisma.product.findUnique({
      where: { id },
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found.' });
    }

    res.json({ product: formatProduct(product) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
