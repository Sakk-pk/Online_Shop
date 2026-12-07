const request = require('supertest');
const { execSync } = require('node:child_process');
const path = require('node:path');

// Point tests at a dedicated test database so production data is never touched.
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('test')) {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ||
    'mysql://root:DevPass2024@localhost:3310/users_test_db';
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TestJwtSecret2024';

const { getJwtSecret } = require('../src/middleware/auth');
const app = require('../src/app');
const prisma = require('../src/prisma');

let authToken = '';
let userId = 0;

beforeAll(async () => {
  execSync('npx prisma db push --skip-generate', {
    cwd: path.resolve(__dirname, '..'),
    env: process.env,
    stdio: 'pipe',
  });

  await prisma.$connect();
  await prisma.user.deleteMany();
});

afterAll(async () => {
  await prisma.user.deleteMany();
  await prisma.$disconnect();
});

describe('User Service API & Database', () => {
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
        service: 'user-service',
        database: 'connected',
      });
    });
  });

  describe('POST /api/users/register', () => {
    it('registers a new user and returns a JWT token without passwordHash', async () => {
      const res = await request(app).post('/api/users/register').send({
        name: 'Liza Sok',
        email: 'liza@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(201);
      expect(res.body.user).toBeDefined();
      expect(res.body.user.email).toBe('liza@example.com');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(typeof res.body.token).toBe('string');

      authToken = res.body.token;
      userId = res.body.user.id;
    });

    it('returns 409 when registering with an existing email', async () => {
      const res = await request(app).post('/api/users/register').send({
        name: 'Liza Duplicate',
        email: 'liza@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(409);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 400 for invalid registration fields', async () => {
      const res = await request(app).post('/api/users/register').send({
        name: 'A',
        email: 'not-an-email',
        password: '123',
      });

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });
  });

  describe('POST /api/users/login', () => {
    it('logs in with valid credentials and returns a JWT token', async () => {
      const res = await request(app).post('/api/users/login').send({
        email: 'liza@example.com',
        password: 'password123',
      });

      expect(res.status).toBe(200);
      expect(res.body.user.email).toBe('liza@example.com');
      expect(res.body.user.passwordHash).toBeUndefined();
      expect(typeof res.body.token).toBe('string');
    });

    it('returns 401 for wrong password', async () => {
      const res = await request(app).post('/api/users/login').send({
        email: 'liza@example.com',
        password: 'wrongpassword',
      });

      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /api/users/profile & GET /api/users/:id', () => {
    it('returns current user profile with valid Bearer token', async () => {
      const res = await request(app)
        .get('/api/users/profile')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user.id).toBe(userId);
      expect(res.body.user.email).toBe('liza@example.com');
    });

    it('returns 401 when Authorization header is missing', async () => {
      const res = await request(app).get('/api/users/profile');

      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error');
    });

    it('retrieves public user info by ID', async () => {
      const res = await request(app).get(`/api/users/${userId}`);

      expect(res.status).toBe(200);
      expect(res.body.user.id).toBe(userId);
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('returns 404 when user ID does not exist', async () => {
      const res = await request(app).get('/api/users/999999');

      expect(res.status).toBe(404);
      expect(res.body).toEqual({ error: 'User not found.' });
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
});
