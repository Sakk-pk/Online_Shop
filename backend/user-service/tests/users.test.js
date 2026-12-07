const request = require('supertest');
const { execSync } = require('node:child_process');
const path = require('node:path');
const jwt = require('jsonwebtoken');

// Point tests at a dedicated test database so production data is never touched.
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes('test')) {
  process.env.DATABASE_URL =
    process.env.TEST_DATABASE_URL ||
    'mysql://root:DevPass2024@localhost:3310/users_test_db';
}
process.env.JWT_SECRET = process.env.JWT_SECRET || 'TestJwtSecret2024';

const { getJwtSecret } = require('../src/middleware/auth');
const { parseAllowedOrigins, getAllowedOrigins } = require('../src/config/cors');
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

    it('returns 401 when requesting user by ID without authentication', async () => {
      const res = await request(app).get(`/api/users/${userId}`);

      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 401 when requesting user by ID with an invalid token', async () => {
      const res = await request(app)
        .get(`/api/users/${userId}`)
        .set('Authorization', 'Bearer invalid-token');

      expect(res.status).toBe(401);
      expect(res.body).toHaveProperty('error');
    });

    it('retrieves own user info by ID when authenticated', async () => {
      const res = await request(app)
        .get(`/api/users/${userId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(200);
      expect(res.body.user.id).toBe(userId);
      expect(res.body.user.email).toBe('liza@example.com');
      expect(res.body.user.passwordHash).toBeUndefined();
    });

    it('returns 400 when user ID parameter is invalid', async () => {
      const res = await request(app)
        .get('/api/users/abc')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(400);
      expect(res.body).toHaveProperty('error');
    });

    it('returns 403 when an authenticated user requests another existing user ID', async () => {
      const otherRes = await request(app).post('/api/users/register').send({
        name: 'Other Customer',
        email: 'other-customer@example.com',
        password: 'password123',
      });
      expect(otherRes.status).toBe(201);
      const otherUserId = otherRes.body.user.id;

      const res = await request(app)
        .get(`/api/users/${otherUserId}`)
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        error: 'You are not authorized to access this user.',
      });
    });

    it('returns 403 when an authenticated user requests a nonexistent other user ID', async () => {
      const res = await request(app)
        .get('/api/users/999999')
        .set('Authorization', `Bearer ${authToken}`);

      expect(res.status).toBe(403);
      expect(res.body).toEqual({
        error: 'You are not authorized to access this user.',
      });
    });

    it('returns 404 when the authenticated user account does not exist', async () => {
      const missingUserToken = jwt.sign(
        { userId: 999999, email: 'missing@example.com' },
        process.env.JWT_SECRET,
        { expiresIn: '1h' }
      );

      const res = await request(app)
        .get('/api/users/999999')
        .set('Authorization', `Bearer ${missingUserToken}`);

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
      expect(() => parseAllowedOrigins('http://localhost:5173/shop')).toThrow(
        'trailing slash, path, query, or hash'
      );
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
      expect(getAllowedOrigins()).toEqual([]);

      const blankRes = await request(app)
        .get('/health')
        .set('Origin', 'http://localhost:5173');
      expect(blankRes.status).toBe(200);
      expect(blankRes.headers['access-control-allow-origin']).toBeUndefined();
    });

    it('allows configured origins without credentials and handles preflight OPTIONS', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173, http://127.0.0.1:5173';

      const allowedRes = await request(app)
        .get('/health')
        .set('Origin', 'http://127.0.0.1:5173');
      expect(allowedRes.status).toBe(200);
      expect(allowedRes.headers['access-control-allow-origin']).toBe('http://127.0.0.1:5173');
      expect(allowedRes.headers['vary']).toContain('Origin');
      expect(allowedRes.headers['access-control-allow-credentials']).toBeUndefined();

      const preflightRes = await request(app)
        .options('/api/users/login')
        .set('Origin', 'http://localhost:5173')
        .set('Access-Control-Request-Method', 'POST')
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
        .get('/health')
        .set('Origin', 'https://evil.example');
      expect(blockedRes.status).toBe(200);
      expect(blockedRes.headers['access-control-allow-origin']).toBeUndefined();
      expect(blockedRes.headers['vary']).toContain('Origin');

      const blockedPreflight = await request(app)
        .options('/api/users/login')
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

    it('preserves requests without Origin and still enforces JWT authentication', async () => {
      process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5173';

      const noOriginRes = await request(app)
        .get('/api/users/profile')
        .set('Authorization', `Bearer ${authToken}`);
      expect(noOriginRes.status).toBe(200);
      expect(noOriginRes.headers['access-control-allow-origin']).toBeUndefined();

      const unauthWithAllowedOrigin = await request(app)
        .get('/api/users/profile')
        .set('Origin', 'http://localhost:5173');
      expect(unauthWithAllowedOrigin.status).toBe(401);
      expect(unauthWithAllowedOrigin.headers['access-control-allow-origin']).toBe(
        'http://localhost:5173'
      );
    });
  });
});
