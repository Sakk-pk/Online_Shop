const crypto = require('node:crypto');

function getInternalServiceSecret() {
  const secret = process.env.INTERNAL_SERVICE_SECRET;
  if (typeof secret !== 'string' || !secret.trim()) {
    return null;
  }
  return secret;
}

/**
 * Restricts internal inventory routes to trusted backend services presenting
 * INTERNAL_SERVICE_SECRET. Fails closed with 503 when unconfigured.
 */
function authenticateInternalService(req, res, next) {
  const expectedSecret = getInternalServiceSecret();
  if (!expectedSecret) {
    return res.status(503).json({
      error: 'Internal service authentication is not configured.',
    });
  }

  const suppliedSecret = req.headers['x-internal-service-secret'];
  if (suppliedSecret === undefined) {
    return res.status(401).json({
      error: 'Internal service credentials are required.',
    });
  }

  if (typeof suppliedSecret !== 'string' || !suppliedSecret) {
    return res.status(403).json({
      error: 'Only authorized internal services can modify product stock.',
    });
  }

  const expectedBuf = Buffer.from(expectedSecret, 'utf8');
  const suppliedBuf = Buffer.from(suppliedSecret, 'utf8');
  if (
    expectedBuf.length !== suppliedBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, suppliedBuf)
  ) {
    return res.status(403).json({
      error: 'Only authorized internal services can modify product stock.',
    });
  }

  req.isInternalService = true;
  return next();
}

module.exports = { authenticateInternalService };
