const cors = require('cors');

const ALLOWED_METHODS = ['GET', 'POST', 'OPTIONS'];
const ALLOWED_HEADERS = ['Content-Type', 'Authorization'];

let cachedRawOrigins;
let cachedOrigins = [];

/**
 * Parse and validate a comma-separated CORS_ALLOWED_ORIGINS string.
 * Missing or blank values fail closed (empty allowlist); wildcards or malformed
 * origins throw an explicit startup/configuration error.
 */
function parseAllowedOrigins(rawValue) {
  if (rawValue === undefined || rawValue === null) {
    return [];
  }

  if (typeof rawValue !== 'string') {
    throw new Error('CORS_ALLOWED_ORIGINS must be a comma-separated string of origins.');
  }

  const trimmed = rawValue.trim();
  if (!trimmed) {
    return [];
  }

  const rawEntries = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (rawEntries.length === 0) {
    throw new Error('CORS_ALLOWED_ORIGINS must contain at least one valid origin.');
  }

  const normalized = new Set();

  for (const entry of rawEntries) {
    if (entry.includes('*')) {
      throw new Error(`Invalid CORS origin "${entry}": wildcards are not allowed.`);
    }

    let parsed;
    try {
      parsed = new URL(entry);
    } catch {
      throw new Error(
        `Invalid CORS origin "${entry}": must be a valid http or https URL.`
      );
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(
        `Invalid CORS origin "${entry}": protocol must be http or https.`
      );
    }

    if (parsed.username !== '' || parsed.password !== '') {
      throw new Error(
        `Invalid CORS origin "${entry}": credentials are not allowed in origin.`
      );
    }

    if (
      entry.endsWith('/') ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      throw new Error(
        `Invalid CORS origin "${entry}": must not include a trailing slash, path, query, or hash.`
      );
    }

    normalized.add(parsed.origin);
  }

  return Array.from(normalized);
}

/**
 * Resolve and cache the validated allowlist for the current process environment.
 */
function getAllowedOrigins() {
  const rawValue = process.env.CORS_ALLOWED_ORIGINS;
  if (rawValue !== cachedRawOrigins) {
    const parsed = parseAllowedOrigins(rawValue);
    cachedRawOrigins = rawValue;
    cachedOrigins = parsed;
  }
  return cachedOrigins;
}

/**
 * Create the Express CORS middleware bound to CORS_ALLOWED_ORIGINS.
 */
function createCorsMiddleware() {
  return cors((req, callback) => {
    try {
      const allowedOrigins = getAllowedOrigins();
      callback(null, {
        origin: allowedOrigins,
        methods: ALLOWED_METHODS,
        allowedHeaders: ALLOWED_HEADERS,
        credentials: false,
        optionsSuccessStatus: 204,
      });
    } catch (err) {
      callback(err);
    }
  });
}

module.exports = {
  ALLOWED_METHODS,
  ALLOWED_HEADERS,
  parseAllowedOrigins,
  getAllowedOrigins,
  createCorsMiddleware,
};
