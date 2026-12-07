const axios = require('axios');

const PRODUCT_SERVICE_URL =
  process.env.PRODUCT_SERVICE_URL || 'http://localhost:5001';

async function getProductById(productId) {
  try {
    const response = await axios.get(
      `${PRODUCT_SERVICE_URL}/api/products/${encodeURIComponent(productId)}`,
      { timeout: 5000 }
    );
    const product = response.data && response.data.product;
    if (!product) {
      const err = new Error(`Product ${productId} not found.`);
      err.statusCode = 404;
      throw err;
    }
    return product;
  } catch (err) {
    if (err.statusCode) {
      throw err;
    }
    if (err.response && err.response.status === 404) {
      const notFound = new Error(`Product ${productId} does not exist.`);
      notFound.statusCode = 400;
      throw notFound;
    }
    const unavailable = new Error(
      'Unable to reach Product Service to verify product details.'
    );
    unavailable.statusCode = 503;
    throw unavailable;
  }
}

function getInternalSecretHeader() {
  const secret = process.env.INTERNAL_SERVICE_SECRET;
  if (typeof secret !== 'string' || !secret.trim()) {
    const unconfigured = new Error(
      'Internal service authentication is not configured.'
    );
    unconfigured.statusCode = 503;
    throw unconfigured;
  }
  return { 'x-internal-service-secret': secret };
}

async function decrementStock(orderId, items) {
  const headers = getInternalSecretHeader();

  try {
    const response = await axios.post(
      `${PRODUCT_SERVICE_URL}/api/products/internal/stock/decrement`,
      {
        orderId,
        items: (items || []).map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
        })),
      },
      { timeout: 5000, headers }
    );
    return response.data;
  } catch (err) {
    if (!err.isAxiosError && err.statusCode) {
      throw err;
    }

    const upstreamStatus = err.response && err.response.status;
    const upstreamCode = err.response && err.response.data && err.response.data.code;
    const upstreamError =
      err.response && err.response.data && err.response.data.error;

    if (upstreamStatus === 409) {
      const conflict = new Error(
        upstreamCode === 'INSUFFICIENT_STOCK' &&
          typeof upstreamError === 'string' &&
          upstreamError.startsWith('Insufficient stock')
          ? upstreamError
          : 'Unable to deduct product stock for this order.'
      );
      conflict.statusCode = 409;
      if (upstreamCode === 'INSUFFICIENT_STOCK') {
        conflict.code = 'INSUFFICIENT_STOCK';
      }
      throw conflict;
    }

    const statusMessages = {
      400: 'Invalid product stock deduction request.',
      401: 'Authentication failed while updating product stock.',
      403: 'Order Service is not authorized to update product stock.',
      404: 'One or more products in this order do not exist.',
    };
    if (upstreamStatus && statusMessages[upstreamStatus]) {
      const mapped = new Error(statusMessages[upstreamStatus]);
      mapped.statusCode = upstreamStatus;
      throw mapped;
    }

    const unavailable = new Error(
      'Unable to reach Product Service to update product stock.'
    );
    unavailable.statusCode = 503;
    throw unavailable;
  }
}

async function restoreStock(orderId) {
  const headers = getInternalSecretHeader();

  try {
    const response = await axios.post(
      `${PRODUCT_SERVICE_URL}/api/products/internal/stock/restore`,
      { orderId },
      { timeout: 5000, headers }
    );
    return response.data;
  } catch (err) {
    if (!err.isAxiosError && err.statusCode) {
      throw err;
    }

    const upstreamStatus = err.response && err.response.status;
    const statusMessages = {
      400: 'Invalid product stock restoration request.',
      401: 'Authentication failed while restoring product stock.',
      403: 'Order Service is not authorized to restore product stock.',
    };
    if (upstreamStatus && statusMessages[upstreamStatus]) {
      const mapped = new Error(statusMessages[upstreamStatus]);
      mapped.statusCode = upstreamStatus;
      throw mapped;
    }

    const unavailable = new Error(
      'Unable to reach Product Service to restore product stock.'
    );
    unavailable.statusCode = 503;
    throw unavailable;
  }
}

module.exports = { getProductById, decrementStock, restoreStock };
