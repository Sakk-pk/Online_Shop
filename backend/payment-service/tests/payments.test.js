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
process.env.INTERNAL_SERVICE_SECRET =
  process.env.INTERNAL_SERVICE_SECRET || 'TestInternalServiceSecret2024';

jest.mock('../src/clients/orderClient', () => ({
  getOrderById: jest.fn(),
  updateOrderStatus: jest.fn(),
}));

const { getOrderById, updateOrderStatus } = require('../src/clients/orderClient');
const { getJwtSecret } = require('../src/middleware/auth');
const { parseAllowedOrigins, getAllowedOrigins } = require('../src/config/cors');
const app = require('../src/app');
const prisma = require('../src/prisma');

const authToken = jwt.sign(
  { userId: 101, email: 'payments-test@example.com' },
  process.env.JWT_SECRET,
  { expiresIn: '24h' }
);

beforeAll(async () => {
  execSync('npx prisma db push --skip-generate --accept-data-loss', {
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
        status: 'pending',
        totalAmount: 190,
      });
      updateOrderStatus.mockResolvedValueOnce({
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
      expect(updateOrderStatus).toHaveBeenCalledWith(1, 'confirmed');
      expect(res.body.orderStatus).toBe('confirmed');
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
        status: 'pending',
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

    it('returns 409 when paying for an order that has already been paid', async () => {
      getOrderById.mockResolvedValue({
        id: 20,
        userId: 101,
        status: 'pending',
        totalAmount: 120,
      });
      updateOrderStatus.mockResolvedValueOnce({
        id: 20,
        userId: 101,
        status: 'confirmed',
        totalAmount: 120,
      });

      const firstRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 20, method: 'card', currency: 'USD' });

      expect(firstRes.status).toBe(201);

      const secondRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 20, method: 'card', currency: 'USD' });

      expect(secondRes.status).toBe(409);
      expect(secondRes.body).toEqual({
        error: 'Payment has already been completed for this order.',
      });

      const count = await prisma.payment.count({ where: { orderId: 20 } });
      expect(count).toBe(1);
    });

    it('verifies order ownership (403) before checking duplicate payment (409)', async () => {
      const otherToken = jwt.sign(
        { userId: 999, email: 'other@example.com' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      getOrderById.mockResolvedValueOnce({
        id: 20,
        userId: 101,
        status: 'pending',
        totalAmount: 120,
      });

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ order_id: 20, method: 'card' });

      expect(res.status).toBe(403);
      expect(res.body.error).toContain('another account');
    });

    it('allows only one payment record when concurrent requests target the same order', async () => {
      getOrderById.mockResolvedValue({
        id: 21,
        userId: 101,
        status: 'pending',
        totalAmount: 75,
      });
      updateOrderStatus.mockResolvedValue({
        id: 21,
        userId: 101,
        status: 'confirmed',
        totalAmount: 75,
      });

      const [res1, res2] = await Promise.all([
        request(app)
          .post('/api/payments')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ order_id: 21, method: 'card', currency: 'USD' }),
        request(app)
          .post('/api/payments')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ order_id: 21, method: 'card', currency: 'USD' }),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const count = await prisma.payment.count({ where: { orderId: 21 } });
      expect(count).toBe(1);
    });

    it('returns 409 when Prisma raises a P2002 unique constraint error', async () => {
      getOrderById.mockResolvedValueOnce({
        id: 22,
        userId: 101,
        status: 'pending',
        totalAmount: 55,
      });

      const findSpy = jest
        .spyOn(prisma.payment, 'findUnique')
        .mockResolvedValueOnce(null);
      const createSpy = jest
        .spyOn(prisma.payment, 'create')
        .mockRejectedValueOnce(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));

      try {
        const res = await request(app)
          .post('/api/payments')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ order_id: 22, method: 'card', currency: 'USD' });

        expect(res.status).toBe(409);
        expect(res.body).toEqual({
          error: 'A payment is already being processed for this order.',
        });
      } finally {
        findSpy.mockRestore();
        createSpy.mockRestore();
      }
    });

    it('rejects payment with 409 for non-pending orders without creating a record', async () => {
      for (const nonPendingStatus of [
        'confirmed',
        'shipped',
        'delivered',
        'cancelled',
      ]) {
        getOrderById.mockResolvedValueOnce({
          id: 29,
          userId: 101,
          status: nonPendingStatus,
          totalAmount: 100,
        });

        const res = await request(app)
          .post('/api/payments')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ order_id: 29, method: 'card', currency: 'USD' });

        expect(res.status).toBe(409);
        expect(res.body.error).toContain(nonPendingStatus);
      }

      expect(updateOrderStatus).not.toHaveBeenCalled();
      const count = await prisma.payment.count({ where: { orderId: 29 } });
      expect(count).toBe(0);
    });

    it('returns 409 when a payment is already pending for a pending order', async () => {
      await prisma.payment.create({
        data: {
          userId: 101,
          orderId: 23,
          amount: 80,
          currency: 'USD',
          method: 'card',
          status: 'pending',
          transactionRef: 'TXN-PENDING-23',
        },
      });

      getOrderById.mockResolvedValueOnce({
        id: 23,
        userId: 101,
        status: 'pending',
        totalAmount: 80,
      });

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 23, method: 'card', currency: 'USD' });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: 'A payment is already being processed for this order.',
      });
      expect(updateOrderStatus).not.toHaveBeenCalled();
    });

    it('marks payment failed when order confirmation fails on a pending order, then reuses the same record on retry', async () => {
      getOrderById
        .mockResolvedValueOnce({
          id: 24,
          userId: 101,
          status: 'pending',
          totalAmount: 145,
        })
        .mockResolvedValueOnce({
          id: 24,
          userId: 101,
          status: 'pending',
          totalAmount: 145,
        });

      const confirmErr = new Error(
        'Unable to reach Order Service to update order status.'
      );
      confirmErr.statusCode = 503;
      updateOrderStatus.mockRejectedValueOnce(confirmErr);

      const failRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 24, method: 'card', currency: 'USD' });

      expect(failRes.status).toBe(503);
      const failedRecord = await prisma.payment.findUnique({
        where: { orderId: 24 },
      });
      expect(failedRecord).toBeDefined();
      expect(failedRecord.status).toBe('failed');

      // Retry after Order Service recovers
      getOrderById.mockResolvedValueOnce({
        id: 24,
        userId: 101,
        status: 'pending',
        totalAmount: 145,
      });
      updateOrderStatus.mockResolvedValueOnce({
        id: 24,
        userId: 101,
        status: 'confirmed',
        totalAmount: 145,
      });

      const retryRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 24, method: 'bank_transfer', currency: 'USD' });

      expect(retryRes.status).toBe(201);
      expect(retryRes.body.payment.id).toBe(failedRecord.id);
      expect(retryRes.body.payment.status).toBe('paid');
      expect(retryRes.body.payment.method).toBe('bank_transfer');
      expect(retryRes.body.payment.transactionRef).not.toBe(
        failedRecord.transactionRef
      );
      expect(retryRes.body.orderStatus).toBe('confirmed');

      const count = await prisma.payment.count({ where: { orderId: 24 } });
      expect(count).toBe(1);
    });

    it('allows only one concurrent retry to claim a failed payment record', async () => {
      await prisma.payment.create({
        data: {
          userId: 101,
          orderId: 25,
          amount: 95,
          currency: 'USD',
          method: 'card',
          status: 'failed',
          transactionRef: 'TXN-FAILED-25',
        },
      });

      getOrderById.mockResolvedValue({
        id: 25,
        userId: 101,
        status: 'pending',
        totalAmount: 95,
      });
      updateOrderStatus.mockResolvedValue({
        id: 25,
        userId: 101,
        status: 'confirmed',
        totalAmount: 95,
      });

      const [res1, res2] = await Promise.all([
        request(app)
          .post('/api/payments')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ order_id: 25, method: 'card', currency: 'USD' }),
        request(app)
          .post('/api/payments')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ order_id: 25, method: 'card', currency: 'USD' }),
      ]);

      const statuses = [res1.status, res2.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const count = await prisma.payment.count({ where: { orderId: 25 } });
      expect(count).toBe(1);
      const finalRecord = await prisma.payment.findUnique({
        where: { orderId: 25 },
      });
      expect(finalRecord.status).toBe('paid');
    });

    it('reconciles forward to paid when updateOrderStatus response is lost after order confirmation', async () => {
      getOrderById
        .mockResolvedValueOnce({
          id: 26,
          userId: 101,
          status: 'pending',
          totalAmount: 110,
        })
        .mockResolvedValueOnce({
          id: 26,
          userId: 101,
          status: 'confirmed',
          totalAmount: 110,
        });

      const timeoutErr = new Error(
        'Unable to reach Order Service to update order status.'
      );
      timeoutErr.statusCode = 503;
      updateOrderStatus.mockRejectedValueOnce(timeoutErr);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 26, method: 'card', currency: 'USD' });

      expect(res.status).toBe(201);
      expect(res.body.payment.status).toBe('paid');
      expect(res.body.orderStatus).toBe('confirmed');
    });

    it('keeps payment pending instead of falsely failing when order confirmation status cannot be verified', async () => {
      const unreachableErr = new Error(
        'Unable to reach Order Service to verify order details.'
      );
      unreachableErr.statusCode = 503;

      getOrderById
        .mockResolvedValueOnce({
          id: 27,
          userId: 101,
          status: 'pending',
          totalAmount: 65,
        })
        .mockRejectedValueOnce(unreachableErr);

      const confirmErr = new Error(
        'Unable to reach Order Service to update order status.'
      );
      confirmErr.statusCode = 503;
      updateOrderStatus.mockRejectedValueOnce(confirmErr);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 27, method: 'card', currency: 'USD' });

      expect(res.status).toBe(503);
      const record = await prisma.payment.findUnique({ where: { orderId: 27 } });
      expect(record).toBeDefined();
      expect(record.status).toBe('pending');
    });

    it('leaves payment pending if marking paid fails after order confirmation, then reconciles on retry', async () => {
      getOrderById.mockResolvedValueOnce({
        id: 28,
        userId: 101,
        status: 'pending',
        totalAmount: 130,
      });
      updateOrderStatus.mockResolvedValueOnce({
        id: 28,
        userId: 101,
        status: 'confirmed',
        totalAmount: 130,
      });

      const updateSpy = jest
        .spyOn(prisma.payment, 'update')
        .mockRejectedValueOnce(new Error('Transient payment DB failure'));

      let firstRes;
      try {
        firstRes = await request(app)
          .post('/api/payments')
          .set('Authorization', `Bearer ${authToken}`)
          .send({ order_id: 28, method: 'card', currency: 'USD' });
      } finally {
        updateSpy.mockRestore();
      }

      expect(firstRes.status).toBe(500);
      const pendingRecord = await prisma.payment.findUnique({
        where: { orderId: 28 },
      });
      expect(pendingRecord.status).toBe('pending');

      // Retry finds pending payment while order is already confirmed -> reconciles safely
      getOrderById.mockResolvedValueOnce({
        id: 28,
        userId: 101,
        status: 'confirmed',
        totalAmount: 130,
      });

      const retryRes = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 28, method: 'card', currency: 'USD' });

      expect(retryRes.status).toBe(200);
      expect(retryRes.body.payment.id).toBe(pendingRecord.id);
      expect(retryRes.body.payment.status).toBe('paid');
      expect(retryRes.body.orderStatus).toBe('confirmed');
      expect(updateOrderStatus).toHaveBeenCalledTimes(1);
    });

    it('marks payment failed on 409 INSUFFICIENT_STOCK and preserves the stock error message', async () => {
      getOrderById
        .mockResolvedValueOnce({
          id: 30,
          userId: 101,
          status: 'pending',
          totalAmount: 190,
        })
        .mockResolvedValueOnce({
          id: 30,
          userId: 101,
          status: 'pending',
          totalAmount: 190,
        });

      const stockErr = new Error(
        'Insufficient stock for Court Classic. Available: 1.'
      );
      stockErr.statusCode = 409;
      stockErr.code = 'INSUFFICIENT_STOCK';
      updateOrderStatus.mockRejectedValueOnce(stockErr);

      const res = await request(app)
        .post('/api/payments')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ order_id: 30, method: 'card', currency: 'USD' });

      expect(res.status).toBe(409);
      expect(res.body).toEqual({
        error: 'Insufficient stock for Court Classic. Available: 1.',
      });

      const failedPayment = await prisma.payment.findUnique({
        where: { orderId: 30 },
      });
      expect(failedPayment).toBeDefined();
      expect(failedPayment.status).toBe('failed');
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

  describe('orderClient.updateOrderStatus', () => {
    const axios = require('axios');
    const { updateOrderStatus: realUpdateOrderStatus } = jest.requireActual(
      '../src/clients/orderClient'
    );

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('sends x-internal-service-secret and returns updated order on success', async () => {
      const patchSpy = jest.spyOn(axios, 'patch').mockResolvedValueOnce({
        data: { order: { id: 1, status: 'confirmed' } },
      });

      const updated = await realUpdateOrderStatus(1, 'confirmed');
      expect(updated).toEqual({ id: 1, status: 'confirmed' });
      expect(patchSpy).toHaveBeenCalledWith(
        expect.stringContaining('/api/orders/1/status'),
        { status: 'confirmed' },
        expect.objectContaining({
          headers: {
            'x-internal-service-secret': process.env.INTERNAL_SERVICE_SECRET,
          },
        })
      );
    });

    it('fails closed with 503 without calling Order Service when INTERNAL_SERVICE_SECRET is missing or blank', async () => {
      const original = process.env.INTERNAL_SERVICE_SECRET;
      const patchSpy = jest.spyOn(axios, 'patch');

      try {
        delete process.env.INTERNAL_SERVICE_SECRET;
        await expect(realUpdateOrderStatus(1, 'confirmed')).rejects.toMatchObject({
          statusCode: 503,
          message: 'Internal service authentication is not configured.',
        });

        process.env.INTERNAL_SERVICE_SECRET = '   ';
        await expect(realUpdateOrderStatus(1, 'confirmed')).rejects.toMatchObject({
          statusCode: 503,
          message: 'Internal service authentication is not configured.',
        });
        expect(patchSpy).not.toHaveBeenCalled();
      } finally {
        process.env.INTERNAL_SERVICE_SECRET = original;
      }
    });

    it('maps 403, 404, 409, and 5xx errors safely without exposing internals or secrets', async () => {
      jest.spyOn(axios, 'patch').mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 403, data: { error: 'secret mismatch internal detail' } },
      });
      await expect(realUpdateOrderStatus(1, 'confirmed')).rejects.toMatchObject({
        statusCode: 403,
        message: 'Payment Service is not authorized to update order status.',
      });

      jest.spyOn(axios, 'patch').mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 404 },
      });
      await expect(realUpdateOrderStatus(99, 'confirmed')).rejects.toMatchObject({
        statusCode: 404,
        message: 'Order 99 does not exist.',
      });

      jest.spyOn(axios, 'patch').mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 409, data: { error: 'raw conflict' } },
      });
      await expect(realUpdateOrderStatus(1, 'confirmed')).rejects.toMatchObject({
        statusCode: 409,
        message: 'Order status cannot be updated from its current state.',
      });

      jest.spyOn(axios, 'patch').mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            code: 'INSUFFICIENT_STOCK',
            error: 'Insufficient stock for Court Classic. Available: 0.',
          },
        },
      });
      await expect(realUpdateOrderStatus(1, 'confirmed')).rejects.toMatchObject({
        statusCode: 409,
        code: 'INSUFFICIENT_STOCK',
        message: 'Insufficient stock for Court Classic. Available: 0.',
      });

      jest.spyOn(axios, 'patch').mockRejectedValueOnce({
        isAxiosError: true,
        response: { status: 500, data: { error: 'db crash details' } },
      });
      await expect(realUpdateOrderStatus(1, 'confirmed')).rejects.toMatchObject({
        statusCode: 503,
        message: 'Unable to reach Order Service to update order status.',
      });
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
      expect(() => parseAllowedOrigins('http://localhost:5173/')).toThrow(
        'trailing slash, path, query, or hash'
      );

      process.env.CORS_ALLOWED_ORIGINS = '*';
      expect(() => getAllowedOrigins()).toThrow('wildcards');
    });

    it('fails closed when CORS_ALLOWED_ORIGINS is missing or blank', async () => {
      delete process.env.CORS_ALLOWED_ORIGINS;
      expect(getAllowedOrigins()).toEqual([]);

      const missingRes = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost:5173');
      expect(missingRes.status).toBe(200);
      expect(missingRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(missingRes.headers['vary']).toContain('Origin');

      process.env.CORS_ALLOWED_ORIGINS = '   ';
      const blankRes = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost:5173');
      expect(blankRes.status).toBe(200);
      expect(blankRes.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('allows configured origins without credentials and handles preflight OPTIONS', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173, http://127.0.0.1:5173';

      const allowedRes = await request(app)
        .get('/api/payments/me')
        .set('Origin', 'http://localhost:5173')
        .set('Authorization', `Bearer ${authToken}`);
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(allowedRes.headers['vary']).toContain('Origin');
      expect(allowedRes.headers['access-control-allow-credentials']).toBeUndefined();

      const preflightRes = await request(app)
        .options('/api/payments')
        .set('Origin', 'http://127.0.0.1:5173')
        .set('Access-Control-Request-Method', 'POST')
        .set('Access-Control-Request-Headers', 'Content-Type, Authorization');
      expect(preflightRes.status).toBe(204);
      expect(preflightRes.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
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
        .get('/health')
        .set('Origin', 'https://evil.example');
      expect(blockedRes.status).toBe(200);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(blockedRes.headers['vary']).toContain('Origin');

      const blockedPreflight = await request(app)
        .options('/api/payments')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'DELETE')
        .set('Access-Control-Request-Headers', 'x-internal-service-secret');
      expect(blockedPreflight.status).toBe(204);
      expect(blockedPreflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(blockedPreflight.headers['access-control-allow-methods']).not.toContain('DELETE');
      expect(blockedPreflight.headers['access-control-allow-headers']).not.toContain(
        'x-internal-service-secret'
      );
      expect(blockedPreflight.headers['vary']).toContain('Origin');
    });

    it('preserves requests without Origin and still enforces JWT authentication', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173';

      const noOriginRes = await request(app)
        .get('/api/payments/me')
        .set('Authorization', `Bearer ${authToken}`);
      expect(noOriginRes.status).toBe(200);
      expect(noOriginRes.headers['access-control-allow-origin']).toBeUndefined();

      const unauthWithAllowedOrigin = await request(app)
        .get('/api/payments/me')
        .set('Origin', 'http://localhost:5173');
      expect(unauthWithAllowedOrigin.status).toBe(401);
      expect(unauthWithAllowedOrigin.headers['access-control-allow-origin']).toBe(
        'http://localhost:5173'
      );
    });
  });
});
