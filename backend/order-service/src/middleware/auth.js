const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || !secret.trim()) {
    throw new Error('JWT_SECRET environment variable is required.');
  }
  return secret;
}

function getInternalServiceSecret() {
  const secret = process.env.INTERNAL_SERVICE_SECRET;
  if (typeof secret !== 'string' || !secret.trim()) {
    return null;
  }
  return secret;
}

function verifyBearerToken(req) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return { error: 'Authorization token is required.' };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return { error: 'Authorization token is missing.' };
  }

  try {
    return { payload: jwt.verify(token, getJwtSecret()) };
  } catch (err) {
    return { error: 'Invalid or expired token.' };
  }
}

function authenticateToken(req, res, next) {
  const result = verifyBearerToken(req);
  if (result.error) {
    return res.status(401).json({ error: result.error });
  }

  req.user = result.payload;
  return next();
}

/**
 * Restricts internal order mutations to trusted microservices presenting
 * INTERNAL_SERVICE_SECRET. Fails closed if unconfigured and rejects customer JWTs.
 */
function authenticateInternalService(req, res, next) {
  const expectedSecret = getInternalServiceSecret();
  if (!expectedSecret) {
    return res.status(503).json({
      error: 'Internal service authentication is not configured.',
    });
  }

  const suppliedSecret = req.headers['x-internal-service-secret'];
  if (suppliedSecret !== undefined) {
    if (typeof suppliedSecret !== 'string' || !suppliedSecret) {
      return res.status(403).json({
        error: 'Only authorized internal services can update order status.',
      });
    }

    const expectedBuf = Buffer.from(expectedSecret, 'utf8');
    const suppliedBuf = Buffer.from(suppliedSecret, 'utf8');
    if (
      expectedBuf.length !== suppliedBuf.length ||
      !crypto.timingSafeEqual(expectedBuf, suppliedBuf)
    ) {
      return res.status(403).json({
        error: 'Only authorized internal services can update order status.',
      });
    }

    req.isInternalService = true;
    return next();
  }

  const result = verifyBearerToken(req);
  if (result.error) {
    return res.status(401).json({ error: result.error });
  }

  return res.status(403).json({
    error: 'Customers are not authorized to update order status.',
  });
}

module.exports = {
  authenticateToken,
  authenticateInternalService,
  getJwtSecret,
};
