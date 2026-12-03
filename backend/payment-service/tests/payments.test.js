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

jest.mock('../src/clients/orderClient', () => ({
  getOrderById: jest.fn(),
}));

const { getOrderById } = require('../src/clients/orderClient');
const app = require('../src/app');
const prisma = require('../src/prisma');

const authToken = jwt.sign(
  { userId: 101, email: 'payments-test@example.com' },
  process.env.JWT_SECRET || 'DevJwtSecret2024',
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
      expect(getOrderById).toHaveBeenCalledWith(1);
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
    it('retrieves paginated payments', async () => {
      const res = await request(app).get('/api/payments?page=1&limit=10');

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.payments)).toBe(true);
      expect(res.body.payments.length).toBeGreaterThanOrEqual(1);
      expect(res.body.pagination.page).toBe(1);
    });

    it('returns 400 for invalid pagination parameters', async () => {
      const res = await request(app).get('/api/payments?page=0');

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('retrieves a single payment by ID', async () => {
      const listRes = await request(app).get('/api/payments');
      const paymentId = listRes.body.payments[0].id;

      const res = await request(app).get(`/api/payments/${paymentId}`);

      expect(res.status).toBe(200);
      expect(res.body.payment.id).toBe(paymentId);
    });

    it('returns 404 when payment is not found', async () => {
      const res = await request(app).get('/api/payments/999999');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Payment not found.' });
    });

    it('retrieves payments by orderId', async () => {
      const res = await request(app).get('/api/payments/order/1');

      expect(res.status).toBe(200);
      expect(res.body.orderId).toBe(1);
      expect(res.body.count).toBeGreaterThanOrEqual(1);
    });
  });
});
