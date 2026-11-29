const request = require('supertest');
const { execSync } = require('node:child_process');
const path = require('node:path');

// Point tests at a dedicated test database so production data is never touched.
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('test')) {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ||
    'mysql://root:DevPass2024@localhost:3307/products_test_db';
}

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
  await prisma.product.deleteMany();

  for (const item of testProducts) {
    const created = await prisma.product.create({ data: item });
    createdIds.push(created.id);
  }
});

afterAll(async () => {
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
});
