const express = require('express');
const prisma = require('../prisma');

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
