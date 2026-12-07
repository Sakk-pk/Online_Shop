const request = require('supertest');
const { execSync } = require('node:child_process');
const path = require('node:path');
const jwt = require('jsonwebtoken');

// Point tests at a dedicated test database so production data is never touched.
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('test')) {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ||
    'mysql://root:DevPass2024@localhost:3309/payments_test_db';
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TestJwtSecret2024';

jest.mock('../src/clients/orderClient', () => ({
  getOrderById: jest.fn(),
}));

const { getOrderById } = require('../src/clients/orderClient');
const { getJwtSecret } = require('../src/middleware/auth');
const app = require('../src/app');
const prisma = require('../src/prisma');

const authToken = jwt.sign(
  { userId: 101, email: 'payments-test@example.com' },
  process.env.JWT_SECRET,
  { expiresIn: '24h' }
);

beforeAll(async () => {
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '..'),
    env: process.env,
    stdio: 'pipe',
  });

  await prisma.$connect();
  await prisma.payment.deleteMany();
});

beforeEach(() => {
  jest.clearAllMocks();
});

afterAll(async () => {
  await prisma.payment.deleteMany();
  await prisma.$disconnect();
});

describe('Payment Service API & Database', () => {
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
        service: 'payment-service',
        database: 'connected',
      });
    });
  });

  describe('POST /api/payments', () => {
    it('records a payment after verifying order with Order Service', async () => {
      getOrderById.mockResolvedValueOnce({
        id: 1,
        userId: 101,
        status: 'confirmed',
        totalAmount: 190,
      });

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 1, method: 'card', currency: 'USD' });

      expect(res.status).toBe(201);
      expect(getOrderById).toHaveBeenCalledWith(1, `Bearer ${authToken}`);
      expect(res.body.payment).toBeDefined();
      expect(res.body.payment.orderId).toBe(1);
      expect(res.body.payment.amount).toBe(190);
      expect(res.body.payment.status).toBe('paid');
      expect(res.body.payment.transactionRef).toMatch(/^TXN-/);
    });

    it('returns 400 when order_id is missing or invalid', async () => {
      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ method: 'card' });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 400 for unsupported payment method', async () => {
      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 1, method: 'crypto' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Invalid payment method');
    });

    it('returns 404 when Order Service reports order does not exist', async () => {
      const err = new Error('Order 999 does not exist.');
      err.statusCode = 404;
      getOrderById.mockRejectedValueOnce(err);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 999, method: 'card' });

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 401 when creating a payment without authentication', async () => {
      const res = await request(app)
        .post('/api/payments')
        .send({ order_id: 1, method: 'card' });

      expect(res.status).toBe(401);
    });

    it('returns 401 when Order Service rejects authorization', async () => {
      const err = new Error('Authentication failed while verifying order details.');
      err.statusCode = 401;
      getOrderById.mockRejectedValueOnce(err);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 1, method: 'card' });

      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: 'Authentication failed while verifying order details.',
      });
    });

    it('returns 403 when Order Service forbids access to the order', async () => {
      const err = new Error('You are not authorized to access this order.');
      err.statusCode = 403;
      getOrderById.mockRejectedValueOnce(err);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 1, method: 'card' });

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        error: 'You are not authorized to access this order.',
      });
    });

    it("returns 403 when trying to pay for another user's order", async () => {
      getOrderById.mockResolvedValueOnce({
        id: 2,
        userId: 999,
        status: 'confirmed',
        totalAmount: 50,
      });

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 2, method: 'card' });

      expect(res.status).toBe(403);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 503 when Order Service is unreachable', async () => {
      const err = new Error('Unable to reach Order Service to verify order details.');
      err.statusCode = 503;
      getOrderById.mockRejectedValueOnce(err);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 1, method: 'card' });

      expect(res.status).toBe(503);
      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/payments & GET /api/payments/:id & /order/:orderId', () => {
    it('returns 401 when listing payments without authentication', async () => {
      const res = await request(app).get('/api/payments');
      expect(res.status).toBe(401);
    });

    it('retrieves paginated payments for the authenticated user', async () => {
      const res = await request(app)
        .get('/api/payments?page=1&limit=10')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.payments)).toBe(true);
      expect(res.body.payments.length).toBeGreaterThanOrEqual(1);
      expect(res.body.pagination.page).toBe(1);
    });

    it('returns 400 for invalid pagination parameters', async () => {
      const res = await request(app)
        .get('/api/payments?page=0')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('retrieves a single payment by ID for the owner', async () => {
      const listRes = await request(app)
        .get('/api/payments')
        .set('Authorization', `Bearer ${authToken}`);
      const paymentId = listRes.body.payments[0].id;

      const res = await request(app)
        .get(`/api/payments/${paymentId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.payment.id).toBe(paymentId);
    });

    it('returns 403 when another user tries to access a payment by ID', async () => {
      const listRes = await request(app)
        .get('/api/payments')
        .set('Authorization', `Bearer ${authToken}`);
      const paymentId = listRes.body.payments[0].id;
      const otherToken = jwt.sign(
        { userId: 999, email: 'other@example.com' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      const res = await request(app)
        .get(`/api/payments/${paymentId}`)
        .set('Authorization', `Bearer ${otherToken}`);

      expect(res.status).toBe(403);
    });

    it('returns 404 when payment is not found', async () => {
      const res = await request(app)
        .get('/api/payments/999999')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Payment not found.' });
    });

    it('retrieves payments by orderId for the owner', async () => {
      const res = await request(app)
        .get('/api/payments/order/1')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.orderId).toBe(1);
      expect(res.body.count).toBeGreaterThanOrEqual(1);
    });
  });

  describe('JWT configuration', () => {
    it('throws when JWT_SECRET is not configured', () => {
      const original = process.env.JWT_SECRET;
      delete process.env.JWT_SECRET;
      expect(() => getJwtSecret()).toThrow('JWT_SECRET');
      process.env.JWT_SECRET = original;
    });
  });

  describe('orderClient.getOrderById', () => {
    const axios = require('axios');
    const { getOrderById: realGetOrderById } = jest.requireActual(
      '../src/clients/orderClient'
    );

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('preserves 401 Unauthorized without exposing upstream internal details', async () => {
      jest.spyOn(axios, 'get').mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 401,
          data: { error: 'internal jwt stack trace detail' },
        },
      });

      await expect(realGetOrderById(1, 'Bearer bad-token')).rejects.toMatchObject({
        statusCode: 401,
        message: 'Authentication failed while verifying order details.',
      });
    });

    it('preserves 403 Forbidden without exposing upstream internal details', async () => {
      jest.spyOn(axios, 'get').mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 403,
          data: { error: 'internal ownership check debug info' },
        },
      });

      await expect(realGetOrderById(1, 'Bearer other-token')).rejects.toMatchObject({
        statusCode: 403,
        message: 'You are not authorized to access this order.',
      });
    });

    it('preserves 404 Not Found when Order Service returns 404', async () => {
      jest.spyOn(axios, 'get').mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 404 },
      });

      await expect(realGetOrderById(42, 'Bearer valid-token')).rejects.toMatchObject({
        statusCode: 404,
        message: 'Order 42 does not exist.',
      });
    });

    it('returns 503 for genuine Order Service 5xx or network failures', async () => {
      jest.spyOn(axios, 'get').mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 500, data: { error: 'mysql connection crashed' } },
      });

      await expect(realGetOrderById(1, 'Bearer valid-token')).rejects.toMatchObject({
        statusCode: 503,
        message: 'Unable to reach Order Service to verify order details.',
      });

      jest
        .spyOn(axios, 'get')
        .mockRejectedValueOnce(new Error('connect ECONNREFUSED 127.0.0.1:5002'));

      await expect(realGetOrderById(1, 'Bearer valid-token')).rejects.toMatchObject({
        statusCode: 503,
        message: 'Unable to reach Order Service to verify order details.',
      });
    });
  });
});
