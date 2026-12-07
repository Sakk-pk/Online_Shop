const request = require('supertest');
const { execSync } = require('node:child_process');
const path = require('node:path');
const jwt = require('jsonwebtoken');

// Point tests at a dedicated test database so production data is never touched.
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('test')) {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ||
    'mysql://root:DevPass2024@localhost:3308/orders_test_db';
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TestJwtSecret2024';
process.env.INTERNAL_SERVICE_SECRET =
  process.env.INTERNAL_SERVICE_SECRET || 'TestInternalServiceSecret2024';

jest.mock('../src/clients/productClient', () => ({
  getProductById: jest.fn(),
  decrementStock: jest.fn(),
  restoreStock: jest.fn(),
}));

const {
  getProductById,
  decrementStock,
  restoreStock,
} = require('../src/clients/productClient');
const { getJwtSecret } = require('../src/middleware/auth');
const { parseAllowedOrigins, getAllowedOrigins } = require('../src/config/cors');
const app = require('../src/app');
const prisma = require('../src/prisma');

const authToken = jwt.sign(
  { userId: 101, email: 'orders-test@example.com' },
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
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
});

beforeEach(() => {
  jest.clearAllMocks();
  decrementStock.mockResolvedValue({
    alreadyProcessed: false,
    status: 'deducted',
  });
  restoreStock.mockResolvedValue({
    restored: true,
    status: 'restored',
  });
});

afterAll(async () => {
  await prisma.orderItem.deleteMany();
  await prisma.order.deleteMany();
  await prisma.$disconnect();
});

describe('Order Service API & Database', () => {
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
        service: 'order-service',
        database: 'connected',
      });
    });
  });

  describe('POST /api/orders', () => {
    it('creates an order after verifying products with Product Service', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          items: [{ product_id: 1, quantity: 2 }],
        });

      expect(res.status).toBe(201);
      expect(getProductById).toHaveBeenCalledWith(1);
      expect(res.body.order).toBeDefined();
      expect(res.body.order.status).toBe('pending');
      expect(res.body.order.totalAmount).toBe(190);
      expect(res.body.order.items).toHaveLength(1);
      expect(res.body.order.items[0].productName).toBe('Court Classic');
    });

    it('returns 400 when items array is empty or missing', async () => {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [] });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 400 when item has invalid quantity', async () => {
      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 0 }] });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 400 when requested quantity exceeds available stock', async () => {
      getProductById.mockResolvedValueOnce({
        id: 2,
        name: 'Pace 01',
        price: 145,
        stockQuantity: 1,
      });

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 2, quantity: 5 }] });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Insufficient stock');
      expect(decrementStock).not.toHaveBeenCalled();
    });

    it('sums duplicate product lines when checking stock in POST /api/orders and does not deduct stock on creation', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 10,
      });

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({
          items: [
            { product_id: 1, quantity: 6 },
            { product_id: 1, quantity: 6 },
          ],
        });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('Insufficient stock');
      expect(decrementStock).not.toHaveBeenCalled();
    });

    it('returns 503 when Product Service is unreachable', async () => {
      const err = new Error('Unable to reach Product Service to verify product details.');
      err.statusCode = 503;
      getProductById.mockRejectedValueOnce(err);

      const res = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 1 }] });

      expect(res.status).toBe(503);
      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/orders & GET /api/orders/:id', () => {
    it('returns 401 when listing orders without authentication', async () => {
      const res = await request(app).get('/api/orders');
      expect(res.status).toBe(401);
    });

    it('retrieves paginated orders for the authenticated user', async () => {
      const res = await request(app)
        .get('/api/orders?page=1&limit=10')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(Array.isArray(res.body.orders)).toBe(true);
      expect(res.body.orders.length).toBeGreaterThanOrEqual(1);
      expect(res.body.pagination.page).toBe(1);
    });

    it('returns 400 for invalid pagination parameters', async () => {
      const res = await request(app)
        .get('/api/orders?page=0')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('retrieves a single order by ID for the owner', async () => {
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;

      const res = await request(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.order.id).toBe(orderId);
    });

    it('returns 403 when another user tries to access an order by ID', async () => {
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;
      const otherToken = jwt.sign(
        { userId: 999, email: 'other@example.com' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      const res = await request(app)
        .get(`/api/orders/${orderId}`)
        .set('Authorization', `Bearer ${otherToken}`);

      expect(res.status).toBe(403);
    });

    it('returns 404 when order is not found', async () => {
      const res = await request(app)
        .get('/api/orders/999999')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Order not found.' });
    });
  });

  describe('PATCH /api/orders/:id/status', () => {
    it('returns 401 when updating order status without credentials', async () => {
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;

      const res = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .send({ status: 'shipped' });

      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 403 when a customer tries to change their own order status', async () => {
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;
      const originalStatus = listRes.body.orders[0].status;

      const res = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'delivered' });

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        error: 'Customers are not authorized to update order status.',
      });

      const unchanged = await prisma.order.findUnique({ where: { id: orderId } });
      expect(unchanged.status).toBe(originalStatus);
    });

    it('returns 403 when an incorrect internal service secret is provided', async () => {
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;

      const shortRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', 'wrong')
        .send({ status: 'shipped' });

      expect(shortRes.status).toBe(403);

      const sameLengthWrong = 'X'.repeat(
        process.env.INTERNAL_SERVICE_SECRET.length
      );
      const mismatchRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', sameLengthWrong)
        .send({ status: 'shipped' });

      expect(mismatchRes.status).toBe(403);
    });

    it('returns 503 and fails closed when INTERNAL_SERVICE_SECRET is missing or blank', async () => {
      const original = process.env.INTERNAL_SERVICE_SECRET;
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;

      try {
        delete process.env.INTERNAL_SERVICE_SECRET;
        const missingRes = await request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('x-internal-service-secret', 'any-secret')
          .send({ status: 'shipped' });

        expect(missingRes.status).toBe(503);

        process.env.INTERNAL_SERVICE_SECRET = '   ';
        const blankRes = await request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('Authorization', `Bearer ${authToken}`)
          .send({ status: 'shipped' });

        expect(blankRes.status).toBe(503);
      } finally {
        process.env.INTERNAL_SERVICE_SECRET = original;
      }
    });

    it('updates order status across valid lifecycle transitions via internal service secret', async () => {
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;

      const confirmRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });
      expect(confirmRes.status).toBe(200);
      expect(confirmRes.body.order.status).toBe('confirmed');
      expect(decrementStock).toHaveBeenCalledWith(
        orderId,
        expect.arrayContaining([
          expect.objectContaining({ productId: 1, quantity: 2 }),
        ])
      );

      const shipRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'shipped' });
      expect(shipRes.status).toBe(200);
      expect(shipRes.body.order.status).toBe('shipped');

      const deliverRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'delivered' });
      expect(deliverRes.status).toBe(200);
      expect(deliverRes.body.order.status).toBe('delivered');
    });

    it('returns 409 for invalid order status transitions', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 1 }] });
      expect(createRes.status).toBe(201);
      const orderId = createRes.body.order.id;

      // pending -> delivered is not allowed directly
      const jumpRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'delivered' });
      expect(jumpRes.status).toBe(409);

      // pending -> cancelled is allowed, then cancelled -> confirmed is 409
      const cancelRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'cancelled' });
      expect(cancelRes.status).toBe(200);

      const reopenRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });
      expect(reopenRes.status).toBe(409);
      expect(reopenRes.body.error).toContain('Cannot transition order status');

      // confirmed -> cancelled is allowed, and delivered -> cancelled is 409
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });
      const confirmedOrderRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 1 }] });
      const confirmedOrderId = confirmedOrderRes.body.order.id;

      await request(app)
        .patch(`/api/orders/${confirmedOrderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });

      const duplicateConfirmRes = await request(app)
        .patch(`/api/orders/${confirmedOrderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });
      expect(duplicateConfirmRes.status).toBe(409);

      const cancelConfirmedRes = await request(app)
        .patch(`/api/orders/${confirmedOrderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'cancelled' });
      expect(cancelConfirmedRes.status).toBe(200);
      expect(cancelConfirmedRes.body.order.status).toBe('cancelled');
      expect(restoreStock).toHaveBeenCalledWith(confirmedOrderId);
    });

    it('rejects confirmation with 409 INSUFFICIENT_STOCK and leaves order pending when Product Service lacks stock', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 2 }] });
      const orderId = createRes.body.order.id;

      const stockErr = new Error('Insufficient stock for Court Classic. Available: 1.');
      stockErr.statusCode = 409;
      stockErr.code = 'INSUFFICIENT_STOCK';
      decrementStock.mockRejectedValueOnce(stockErr);

      const res = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });

      expect(res.status).toBe(409);
      expect(res.body.code).toBe('INSUFFICIENT_STOCK');
      const dbOrder = await prisma.order.findUnique({ where: { id: orderId } });
      expect(dbOrder.status).toBe('pending');
    });

    it('treats concurrent confirmation count === 0 as success without restoring stock when order is already confirmed', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 1 }] });
      const orderId = createRes.body.order.id;

      const updateSpy = jest
        .spyOn(prisma.order, 'updateMany')
        .mockResolvedValueOnce({ count: 0 });
      const existingPending = await prisma.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });
      const findSpy = jest
        .spyOn(prisma.order, 'findUnique')
        .mockResolvedValueOnce(existingPending)
        .mockResolvedValueOnce({ ...existingPending, status: 'confirmed' });

      try {
        const res = await request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
          .send({ status: 'confirmed' });

        expect(res.status).toBe(200);
        expect(res.body.order.status).toBe('confirmed');
        expect(restoreStock).not.toHaveBeenCalled();
      } finally {
        updateSpy.mockRestore();
        findSpy.mockRestore();
      }
    });

    it('restores stock when concurrent update leaves order non-confirmed, and returns 503 if compensation fails', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 1 }] });
      const orderId = createRes.body.order.id;

      const existingPending = await prisma.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      const updateSpy = jest
        .spyOn(prisma.order, 'updateMany')
        .mockResolvedValueOnce({ count: 0 });
      const findSpy = jest
        .spyOn(prisma.order, 'findUnique')
        .mockResolvedValueOnce(existingPending)
        .mockResolvedValueOnce({ ...existingPending, status: 'cancelled' });

      try {
        const res = await request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
          .send({ status: 'confirmed' });

        expect(res.status).toBe(409);
        expect(restoreStock).toHaveBeenCalledWith(orderId);
      } finally {
        updateSpy.mockRestore();
        findSpy.mockRestore();
      }
    });

    it('handles ambiguous database errors during confirmation without blindly restoring stock', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 1 }] });
      const orderId = createRes.body.order.id;
      const existingPending = await prisma.order.findUnique({
        where: { id: orderId },
        include: { items: true },
      });

      // Case 1: DB write throws, recheck also fails -> ambiguous, keep deduction & return 503
      const updateSpy = jest
        .spyOn(prisma.order, 'updateMany')
        .mockRejectedValueOnce(new Error('Connection lost'));
      const findSpy = jest
        .spyOn(prisma.order, 'findUnique')
        .mockResolvedValueOnce(existingPending)
        .mockRejectedValueOnce(new Error('DB unreachable'));
      const errLogSpy = jest.spyOn(console, 'error').mockImplementation(() => {});

      try {
        const res = await request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
          .send({ status: 'confirmed' });

        expect(res.status).toBe(503);
        expect(restoreStock).not.toHaveBeenCalled();
      } finally {
        updateSpy.mockRestore();
        findSpy.mockRestore();
        errLogSpy.mockRestore();
      }

      // Case 2: DB write throws, recheck shows still pending -> restore stock
      jest.clearAllMocks();
      decrementStock.mockResolvedValue({ alreadyProcessed: false, status: 'deducted' });
      restoreStock.mockResolvedValue({ restored: true, status: 'restored' });
      const updateSpy2 = jest
        .spyOn(prisma.order, 'updateMany')
        .mockRejectedValueOnce(new Error('Deadlock'));
      const findSpy2 = jest
        .spyOn(prisma.order, 'findUnique')
        .mockResolvedValueOnce(existingPending)
        .mockResolvedValueOnce(existingPending);
      const errLogSpy2 = jest.spyOn(console, 'error').mockImplementation(() => {});

      try {
        const res = await request(app)
          .patch(`/api/orders/${orderId}/status`)
          .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
          .send({ status: 'confirmed' });

        expect(res.status).toBe(500);
        expect(restoreStock).toHaveBeenCalledWith(orderId);
      } finally {
        updateSpy2.mockRestore();
        findSpy2.mockRestore();
        errLogSpy2.mockRestore();
      }
    });

    it('refuses confirmed order cancellation when Product Service is unavailable to restore stock', async () => {
      getProductById.mockResolvedValueOnce({
        id: 1,
        name: 'Court Classic',
        price: 95,
        stockQuantity: 20,
      });
      const createRes = await request(app)
        .post('/api/orders')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ items: [{ product_id: 1, quantity: 1 }] });
      const orderId = createRes.body.order.id;

      await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });

      const unavailableErr = new Error(
        'Unable to reach Product Service to restore product stock.'
      );
      unavailableErr.statusCode = 503;
      restoreStock.mockRejectedValueOnce(unavailableErr);

      const cancelRes = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'cancelled' });

      expect(cancelRes.status).toBe(503);
      const dbOrder = await prisma.order.findUnique({ where: { id: orderId } });
      expect(dbOrder.status).toBe('confirmed');
    });

    it('returns 400 for invalid status value from internal service', async () => {
      const listRes = await request(app)
        .get('/api/orders')
        .set('Authorization', `Bearer ${authToken}`);
      const orderId = listRes.body.orders[0].id;

      const res = await request(app)
        .patch(`/api/orders/${orderId}/status`)
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'unknown_status' });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 404 when order does not exist for internal service update', async () => {
      const res = await request(app)
        .patch('/api/orders/999999/status')
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'Order not found.' });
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

  describe('productClient stock operations', () => {
    const axios = require('axios');
    const {
      decrementStock: realDecrementStock,
      restoreStock: realRestoreStock,
    } = jest.requireActual('../src/clients/productClient');

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('sends x-internal-service-secret on decrementStock and maps INSUFFICIENT_STOCK 409 safely', async () => {
      const postSpy = jest.spyOn(axios, 'post').mockResolvedValueOnce({
        data: { alreadyProcessed: false, status: 'deducted', orderId: 1 },
      });

      await expect(
        realDecrementStock(1, [{ productId: 2, quantity: 3 }])
      ).resolves.toEqual({
        alreadyProcessed: false,
        status: 'deducted',
        orderId: 1,
      });
      expect(postSpy).toHaveBeenCalledWith(
        expect.stringContaining('/api/products/internal/stock/decrement'),
        { orderId: 1, items: [{ productId: 2, quantity: 3 }] },
        expect.objectContaining({
          headers: {
            'x-internal-service-secret': process.env.INTERNAL_SERVICE_SECRET,
          },
        })
      );

      jest.spyOn(axios, 'post').mockRejectedValueOnce({
        isAxiosError: true,
        response: {
          status: 409,
          data: {
            code: 'INSUFFICIENT_STOCK',
            error: 'Insufficient stock for Court Classic. Available: 1.',
          },
        },
      });
      await expect(
        realDecrementStock(1, [{ productId: 2, quantity: 3 }])
      ).rejects.toMatchObject({
        statusCode: 409,
        code: 'INSUFFICIENT_STOCK',
        message: 'Insufficient stock for Court Classic. Available: 1.',
      });
    });

    it('fails closed with 503 when INTERNAL_SERVICE_SECRET is missing and maps restore errors', async () => {
      const original = process.env.INTERNAL_SERVICE_SECRET;
      try {
        delete process.env.INTERNAL_SERVICE_SECRET;
        await expect(realRestoreStock(1)).rejects.toMatchObject({
          statusCode: 503,
        });
      } finally {
        process.env.INTERNAL_SERVICE_SECRET = original;
      }

      jest.spyOn(axios, 'post').mockRejectedValueOnce(new Error('ECONNREFUSED'));
      await expect(realRestoreStock(1)).rejects.toMatchObject({
        statusCode: 503,
        message: 'Unable to reach Product Service to restore product stock.',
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

      process.env.CORS_ALLOWED_ORIGINS = '  ';
      const blankRes = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost:5173');
      expect(blankRes.status).toBe(200);
      expect(blankRes.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('allows configured origins without credentials and handles preflight OPTIONS', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173, http://127.0.0.1:5173';

      const allowedRes = await request(app)
        .get('/api/orders/me')
        .set('Origin', 'http://localhost:5173')
        .set('Authorization', `Bearer ${authToken}`);
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
      expect(allowedRes.headers['vary']).toContain('Origin');
      expect(allowedRes.headers['access-control-allow-credentials']).toBeUndefined();

      const preflightRes = await request(app)
        .options('/api/orders')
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

    it('blocks unlisted origins without causing HTTP 500 or exposing internal methods/headers', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173';

      const blockedRes = await request(app)
        .get('/health')
        .set('Origin', 'https://evil.example');
      expect(blockedRes.status).toBe(200);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(blockedRes.headers['vary']).toContain('Origin');

      const blockedPreflight = await request(app)
        .options('/api/orders/1/status')
        .set('Origin', 'https://evil.example')
        .set('Access-Control-Request-Method', 'PATCH')
        .set('Access-Control-Request-Headers', 'x-internal-service-secret');
      expect(blockedPreflight.status).toBe(204);
      expect(blockedPreflight.headers['access-control-allow-origin']).toBeUndefined();
      expect(blockedPreflight.headers['access-control-allow-methods']).not.toContain('PATCH');
      expect(blockedPreflight.headers['access-control-allow-headers']).not.toContain(
        'x-internal-service-secret'
      );
      expect(blockedPreflight.headers['vary']).toContain('Origin');
    });

    it('preserves requests without Origin and still enforces JWT and internal-service auth', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173';

      const customerNoOrigin = await request(app)
        .get('/api/orders/me')
        .set('Authorization', `Bearer ${authToken}`);
      expect(customerNoOrigin.status).toBe(200);
      expect(customerNoOrigin.headers['access-control-allow-origin']).toBeUndefined();

      const unauthCustomer = await request(app)
        .get('/api/orders/me')
        .set('Origin', 'http://localhost:5173');
      expect(unauthCustomer.status).toBe(401);
      expect(unauthCustomer.headers['access-control-allow-origin']).toBe('http://localhost:5173');

      const internalNoOrigin = await request(app)
        .patch('/api/orders/999999/status')
        .set('x-internal-service-secret', process.env.INTERNAL_SERVICE_SECRET)
        .send({ status: 'confirmed' });
      expect(internalNoOrigin.status).toBe(404);
      expect(internalNoOrigin.headers['access-control-allow-origin']).toBeUndefined();

      const customerPatchAttempt = await request(app)
        .patch('/api/orders/999999/status')
        .set('Origin', 'http://localhost:5173')
        .set('Authorization', `Bearer ${authToken}`)
        .send({ status: 'confirmed' });
      expect(customerPatchAttempt.status).toBe(403);
    });
  });
});
