const request = require('supertest');
const { execSync } = require('node:child_process');
const path = require('node:path');

// Point tests at a dedicated test database so production data is never touched.
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('test')) {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ||
    'mysql://root:DevPass2024@localhost:3307/products_test_db';
}
process.env.INTERNAL_SERVICE_SECRET =
  process.env.INTERNAL_SERVICE_SECRET || 'TestInternalServiceSecret2024';

const { parseAllowedOrigins, getAllowedOrigins } = require('../src/config/cors');
const app = require('../src/app');
const prisma = require('../src/prisma');

const testProducts = [
  {
    name: 'Court Classic',
    description: 'Classic low-top sneaker for everyday wear.',
    price: 95.0,
    category: 'Lifestyle',
    imageUrl: 'https://example.com/court-classic.jpg',
    stockQuantity: 20,
  },
  {
    name: 'Everyday Runner',
    description: 'Lightweight running shoe with responsive cushioning.',
    price: 120.0,
    category: 'Running',
    imageUrl: 'https://example.com/everyday-runner.jpg',
    stockQuantity: 15,
  },
  {
    name: 'City Low',
    description: 'Clean street sneaker built for daily comfort.',
    price: 110.0,
    category: 'Sneakers',
    imageUrl: 'https://example.com/city-low.jpg',
    stockQuantity: 25,
  },
];

let createdIds = [];

beforeAll(async () => {
  // Ensure test database schema is up to date
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '..'),
    env: process.env,
    stdio: 'pipe',
  });

  await prisma.$connect();
  await prisma.stockDeductionItem.deleteMany();
  await prisma.stockDeduction.deleteMany();
  await prisma.product.deleteMany();

  for (const item of testProducts) {
    const created = await prisma.product.create({ data: item });
    createdIds.push(created.id);
  }
});

afterAll(async () => {
  await prisma.stockDeductionItem.deleteMany();
  await prisma.stockDeduction.deleteMany();
  await prisma.product.deleteMany();
  await prisma.$disconnect();
});

describe('Product Service API & Database', () => {
  describe('Database connectivity & Health check', () => {
    it('connects to MySQL and executes a raw query', async () => {
      const result = await prisma.$queryRaw`SELECT 1 AS ok`;
      expect(Array.isArray(result)).toBe(true);
      expect(result.length).toBe(1);
    });

    it('GET /health returns 200 with ok status and connected database', async () => {
      const res = await request(app).get('/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        status: 'ok',
        service: 'product-service',
        database: 'connected',
      });
    });
  });

  describe('GET /api/products', () => {
    it('retrieves all products with pagination metadata', async () => {
      const res = await request(app).get('/api/products');

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.products)).toBe(true);
      expect(res.body.products).toHaveLength(3);
      expect(res.body.pagination).toEqual({
        page: 1,
        limit: 20,
        total: 3,
        totalPages: 1,
      });

      const sample = res.body.products[0];
      expect(sample).toHaveProperty('id');
      expect(sample).toHaveProperty('name');
      expect(sample).toHaveProperty('description');
      expect(typeof sample.price).toBe('number');
      expect(sample).toHaveProperty('category');
      expect(sample).toHaveProperty('imageUrl');
      expect(sample).toHaveProperty('stockQuantity');
      expect(sample).toHaveProperty('createdAt');
      expect(sample).toHaveProperty('updatedAt');
    });

    it('supports pagination with page and limit query parameters', async () => {
      const res = await request(app).get('/api/products?page=1&limit=2');

      expect(res.status).toBe(200);
      expect(res.body.products).toHaveLength(2);
      expect(res.body.pagination).toEqual({
        page: 1,
        limit: 2,
        total: 3,
        totalPages: 2,
      });
    });

    it('returns 400 for invalid pagination query parameters', async () => {
      const resInvalidPage = await request(app).get('/api/products?page=0');
      expect(resInvalidPage.status).toBe(400);
      expect(resInvalidPage.body).toHaveProperty('error');

      const resInvalidLimit = await request(app).get('/api/products?limit=999');
      expect(resInvalidLimit.status).toBe(400);
      expect(resInvalidLimit.body).toHaveProperty('error');
    });
  });

  describe('GET /api/products/:id', () => {
    it('retrieves a single product by ID', async () => {
      const targetId = createdIds[0];
      const res = await request(app).get(`/api/products/${targetId}`);

      expect(res.status).toBe(200);
      expect(res.body.product).toBeDefined();
      expect(res.body.product.id).toBe(targetId);
      expect(res.body.product.name).toBe('Court Classic');
      expect(res.body.product.price).toBe(95);
    });

    it('returns 404 when product is not found', async () => {
      const res = await request(app).get('/api/products/999999');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Product not found.' });
    });

    it('returns 400 for invalid product ID format', async () => {
      const res = await request(app).get('/api/products/not-a-number');

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/products/search', () => {
    it('searches products by name', async () => {
      const res = await request(app).get('/api/products/search?q=Runner');

      expect(res.status).toBe(200);
      expect(res.body.query).toBe('Runner');
      expect(res.body.count).toBe(1);
      expect(res.body.products[0].name).toBe('Everyday Runner');
    });

    it('returns empty results when no products match the search query', async () => {
      const res = await request(app).get('/api/products/search?q=NonExistentShoe123');

      expect(res.status).toBe(200);
      expect(res.body.products).toEqual([]);
      expect(res.body.count).toBe(0);
    });

    it('returns 400 when search query parameter q is missing or empty', async () => {
      const resMissing = await request(app).get('/api/products/search');
      expect(resMissing.status).toBe(400);
      expect(resMissing.body).toHaveProperty('error');

      const resEmpty = await request(app).get('/api/products/search?q=%20%20');
      expect(resEmpty.status).toBe(400);
      expect(resEmpty.body).toHaveProperty('error');
    });
  });

  describe('GET /api/products/category/:category', () => {
    it('filters products by category', async () => {
      const res = await request(app).get('/api/products/category/Running');

      expect(res.status).toBe(200);
      expect(res.body.category).toBe('Running');
      expect(res.body.count).toBe(1);
      expect(res.body.products[0].category).toBe('Running');
    });

    it('returns empty list when category has no products', async () => {
      const res = await request(app).get('/api/products/category/Boots');

      expect(res.status).toBe(200);
      expect(res.body.products).toEqual([]);
      expect(res.body.count).toBe(0);
    });
  });

  describe('Internal Stock Management (/api/products/internal/stock/*)', () => {
    const secretHeader = () => ({
      'x-internal-service-secret': process.env.INTERNAL_SERVICE_SECRET,
    });

    it('enforces internal service authentication and fails closed when unconfigured', async () => {
      const noHeaderRes = await request(app)
        .post('/api/products/internal/stock/decrement')
        .send({ orderId: 1001, items: [{ productId: createdIds[0], quantity: 1 }] });
      expect(noHeaderRes.status).toBe(401);

      const wrongShortRes = await request(app)
        .post('/api/products/internal/stock/decrement')
        .set('x-internal-service-secret', 'bad')
        .send({ orderId: 1001, items: [{ productId: createdIds[0], quantity: 1 }] });
      expect(wrongShortRes.status).toBe(403);

      const original = process.env.INTERNAL_SERVICE_SECRET;
      try {
        delete process.env.INTERNAL_SERVICE_SECRET;
        const missingRes = await request(app)
          .post('/api/products/internal/stock/decrement')
          .set('x-internal-service-secret', 'anything')
          .send({ orderId: 1001, items: [{ productId: createdIds[0], quantity: 1 }] });
        expect(missingRes.status).toBe(503);
      } finally {
        process.env.INTERNAL_SERVICE_SECRET = original;
      }
    });

    it('atomically decrements multi-item orders and aggregates duplicate product entries', async () => {
      const p1Before = await prisma.product.findUnique({ where: { id: createdIds[0] } });
      const p2Before = await prisma.product.findUnique({ where: { id: createdIds[1] } });

      const res = await request(app)
        .post('/api/products/internal/stock/decrement')
        .set(secretHeader())
        .send({
          orderId: 5001,
          items: [
            { productId: createdIds[0], quantity: 1 },
            { productId: createdIds[1], quantity: 3 },
            { productId: createdIds[0], quantity: 1 },
          ],
        });

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        alreadyProcessed: false,
        status: 'deducted',
        orderId: 5001,
      });

      const p1After = await prisma.product.findUnique({ where: { id: createdIds[0] } });
      const p2After = await prisma.product.findUnique({ where: { id: createdIds[1] } });
      expect(p1After.stockQuantity).toBe(p1Before.stockQuantity - 2);
      expect(p2After.stockQuantity).toBe(p2Before.stockQuantity - 3);
    });

    it('rolls back all items in a multi-item order if any item has insufficient stock', async () => {
      const p1Before = await prisma.product.findUnique({ where: { id: createdIds[0] } });
      const p3Before = await prisma.product.findUnique({ where: { id: createdIds[2] } });

      const res = await request(app)
        .post('/api/products/internal/stock/decrement')
        .set(secretHeader())
        .send({
          orderId: 5002,
          items: [
            { productId: createdIds[0], quantity: 2 },
            { productId: createdIds[2], quantity: p3Before.stockQuantity + 10 },
          ],
        });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INSUFFICIENT_STOCK');
      expect(res.body.error).toContain('Insufficient stock');

      const p1After = await prisma.product.findUnique({ where: { id: createdIds[0] } });
      const p3After = await prisma.product.findUnique({ where: { id: createdIds[2] } });
      expect(p1After.stockQuantity).toBe(p1Before.stockQuantity);
      expect(p3After.stockQuantity).toBe(p3Before.stockQuantity);

      const ledger = await prisma.stockDeduction.findUnique({
        where: { orderId: 5002 },
      });
      expect(ledger).toBeNull();
    });

    it('prevents overselling when two orders purchase the last available item concurrently', async () => {
      const limitedProduct = await prisma.product.create({
        data: {
          name: 'Limited Edition Pair',
          description: 'Only one pair left',
          price: 199.0,
          category: 'Sneakers',
          imageUrl: 'https://example.com/limited.jpg',
          stockQuantity: 1,
        },
      });

      const [res1, res2] = await Promise.all([
        request(app)
          .post('/api/products/internal/stock/decrement')
          .set(secretHeader())
          .send({
            orderId: 5003,
            items: [{ productId: limitedProduct.id, quantity: 1 }],
          }),
        request(app)
          .post('/api/products/internal/stock/decrement')
          .set(secretHeader())
          .send({
            orderId: 5004,
            items: [{ productId: limitedProduct.id, quantity: 1 }],
          }),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 409]);

      const updated = await prisma.product.findUnique({
        where: { id: limitedProduct.id },
      });
      expect(updated.stockQuantity).toBe(0);
    });

    it('is idempotent when decrementing the same order twice (sequential or concurrent)', async () => {
      const p1Before = await prisma.product.findUnique({ where: { id: createdIds[0] } });

      const [r1, r2] = await Promise.all([
        request(app)
          .post('/api/products/internal/stock/decrement')
          .set(secretHeader())
          .send({
            orderId: 5005,
            items: [{ productId: createdIds[0], quantity: 2 }],
          }),
        request(app)
          .post('/api/products/internal/stock/decrement')
          .set(secretHeader())
          .send({
            orderId: 5005,
            items: [{ productId: createdIds[0], quantity: 2 }],
          }),
      ]);

      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const alreadyFlags = [r1.body.alreadyProcessed, r2.body.alreadyProcessed].sort();
      expect(alreadyFlags).toEqual([false, true]);

      const p1After = await prisma.product.findUnique({ where: { id: createdIds[0] } });
      expect(p1After.stockQuantity).toBe(p1Before.stockQuantity - 2);
    });

    it('restores stock idempotently and supports safe restored -> deducted retry without double deduction', async () => {
      const p2Before = await prisma.product.findUnique({ where: { id: createdIds[1] } });

      const decRes = await request(app)
        .post('/api/products/internal/stock/decrement')
        .set(secretHeader())
        .send({
          orderId: 5006,
          items: [{ productId: createdIds[1], quantity: 4 }],
        });
      expect(decRes.status).toBe(200);

      // Concurrent restore calls must only restore once
      const [rest1, rest2] = await Promise.all([
        request(app)
          .post('/api/products/internal/stock/restore')
          .set(secretHeader())
          .send({ orderId: 5006 }),
        request(app)
          .post('/api/products/internal/stock/restore')
          .set(secretHeader())
          .send({ orderId: 5006 }),
      ]);
      expect(rest1.status).toBe(200);
      expect(rest2.status).toBe(200);
      const restoredFlags = [rest1.body.restored, rest2.body.restored].sort();
      expect(restoredFlags).toEqual([false, true]);

      const p2Restored = await prisma.product.findUnique({ where: { id: createdIds[1] } });
      expect(p2Restored.stockQuantity).toBe(p2Before.stockQuantity);

      // Concurrent retry after restoration (restored -> deducted) must deduct only once
      const [retry1, retry2] = await Promise.all([
        request(app)
          .post('/api/products/internal/stock/decrement')
          .set(secretHeader())
          .send({
            orderId: 5006,
            items: [{ productId: createdIds[1], quantity: 4 }],
          }),
        request(app)
          .post('/api/products/internal/stock/decrement')
          .set(secretHeader())
          .send({
            orderId: 5006,
            items: [{ productId: createdIds[1], quantity: 4 }],
          }),
      ]);

      expect(retry1.status).toBe(200);
      expect(retry2.status).toBe(200);
      const retryFlags = [retry1.body.alreadyProcessed, retry2.body.alreadyProcessed].sort();
      expect(retryFlags).toEqual([false, true]);

      const p2AfterRetry = await prisma.product.findUnique({ where: { id: createdIds[1] } });
      expect(p2AfterRetry.stockQuantity).toBe(p2Before.stockQuantity - 4);
    });
  });

  describe('CORS configuration & enforcement', () => {
    let originalCorsOrigins;

    beforeEach(() => {
      originalCorsOrigins = process.env.CORS_ALLOWED_ORIGINS;
    });

    afterEach(() => {
      if (originalCorsOrigins === undefined) {
        delete process.env.CORS_ALLOWED_ORIGINS;
      } else {
        process.env.CORS_ALLOWED_ORIGINS = originalCorsOrigins;
      }
    });

    it('parses, trims, normalizes, and deduplicates valid origins', () => {
      expect(
        parseAllowedOrigins(
          '  https://SHOP.Example.com:443 , http://localhost:5173 , https://shop.example.com '
        )
      ).toEqual(['https://shop.example.com', 'http://localhost:5173']);
    });

    it('rejects wildcards and malformed CORS origins', () => {
      expect(() => parseAllowedOrigins('*')).toThrow('wildcards');
      expect(() => parseAllowedOrigins('https://*.example.com')).toThrow('wildcards');
      expect(() => parseAllowedOrigins('not-a-url')).toThrow('Invalid CORS origin');
      expect(() => parseAllowedOrigins('ftp://shop.example.com')).toThrow('http or https');
      expect(() => parseAllowedOrigins('http://localhost:5173/api')).toThrow(
        'trailing slash, path, query, or hash'
      );

      process.env.CORS_ALLOWED_ORIGINS = '*';
      expect(() => getAllowedOrigins()).toThrow('wildcards');
    });

    it('fails closed when CORS_ALLOWED_ORIGINS is missing or blank', async () => {
      delete process.env.CORS_ALLOWED_ORIGINS;
      expect(getAllowedOrigins()).toEqual([]);

      const missingRes = await request(app)
        .get('/api/products')
        .set('Origin', 'http://localhost:5173');
      expect(missingRes.status).toBe(200);
      expect(missingRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(missingRes.headers['vary']).toContain('Origin');

      process.env.CORS_ALLOWED_ORIGINS = '   ';
      const blankRes = await request(app)
        .get('/api/products')
        .set('Origin', 'http://localhost:5173');
      expect(blankRes.status).toBe(200);
      expect(blankRes.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('allows configured origins without credentials and handles preflight OPTIONS', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173, http://127.0.0.1:5173';

      const allowedRes = await request(app)
        .get('/api/products')
        .set('Origin', 'http://127.0.0.1:5173');
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
      expect(allowedRes.headers['vary']).toContain('Origin');
      expect(allowedRes.headers['access-control-allow-credentials']).toBeUndefined();

      const preflightRes = await request(app)
        .options('/api/products')
        .set('Origin', 'http://localhost:5173')
        .set('Access-Control-Request-Method', 'GET')
        .set('Access-Control-Request-Headers', 'Content-Type, Authorization');
      expect(preflightRes.status).toBe(204);
      expect(preflightRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(preflightRes.headers['vary']).toContain('Origin');
      expect(preflightRes.headers['access-control-allow-methods']).toBe('GET,POST,OPTIONS');
      expect(preflightRes.headers['access-control-allow-headers']).toBe(
        'Content-Type,Authorization'
      );
      expect(preflightRes.headers['access-control-allow-credentials']).toBeUndefined();
    });

    it('blocks unlisted origins without causing HTTP 500 or exposing internal headers', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173';

      const blockedRes = await request(app)
        .get('/api/products')
        .set('Origin', 'https://evil.example');
      expect(blockedRes.status).toBe(200);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(blockedRes.headers['vary']).toContain('Origin');

      const blockedPreflight = await request(app)
        .options('/api/products/internal/stock/decrement')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'x-internal-service-secret');
      expect(blockedPreflight.status).toBe(204);
      expect(blockedPreflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(blockedPreflight.headers['access-control-allow-headers']).not.toContain(
        'x-internal-service-secret'
      );
      expect(blockedPreflight.headers['vary']).toContain('Origin');
    });

    it('preserves requests without Origin and still enforces internal-service authentication', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173';

      const internalNoOrigin = await request(app)
        .post('/api/products/internal/stock/restore')
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ orderId: 999999 });
      expect(internalNoOrigin.status).toBe(200);
      expect(internalNoOrigin.headers['access-control-allow-origin']).toBeUndefined();

      const unauthWithAllowedOrigin = await request(app)
        .post('/api/products/internal/stock/restore')
        .set('Origin', 'http://localhost:5173')
        .send({ orderId: 999999 });
      expect(unauthWithAllowedOrigin.status).toBe(401);
      expect(unauthWithAllowedOrigin.headers['access-control-allow-origin']).toBe(
        'http://localhost:5173'
      );
    });
  });
});
