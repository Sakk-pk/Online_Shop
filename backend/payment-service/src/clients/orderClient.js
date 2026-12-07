const axios = require('axios');

const ORDER_SERVICE_URL =
  process.env.ORDER_SERVICE_URL || 'http://localhost:5002';

/**
 * Fetches an order from Order Service, forwarding the caller's Authorization
 * header and mapping expected 4xx client errors without leaking internals.
 */
async function getOrderById(orderId, authHeader) {
  try {
    const headers = authHeader ? { Authorization: authHeader } : undefined;
    const response = await axios.get(
      `${ORDER_SERVICE_URL}/api/orders/${encodeURIComponent(orderId)}`,
      { timeout: 5000, headers }
    );
    const order = response.data && response.data.order;
    if (!order) {
      const err = new Error(`Order ${orderId} not found.`);
      err.statusCode = 404;
      throw err;
    }
    return order;
  } catch (err) {
    if (!err.isAxiosError && err.statusCode) {
      throw err;
    }

    const clientErrorMessages = {
      401: 'Authentication failed while verifying order details.',
      403: 'You are not authorized to access this order.',
      404: `Order ${orderId} does not exist.`,
    };
    const upstreamStatus = err.response && err.response.status;
    if (upstreamStatus && clientErrorMessages[upstreamStatus]) {
      const clientErr = new Error(clientErrorMessages[upstreamStatus]);
      clientErr.statusCode = upstreamStatus;
      throw clientErr;
    }

    const unavailable = new Error(
      'Unable to reach Order Service to verify order details.'
    );
    unavailable.statusCode = 503;
    throw unavailable;
  }
}

/**
 * Updates an order's status in Order Service using the internal service secret.
 * Fails closed with 503 if INTERNAL_SERVICE_SECRET is not configured.
 */
async function updateOrderStatus(orderId, status) {
  const internalSecret = process.env.INTERNAL_SERVICE_SECRET;
  if (typeof internalSecret !== 'string' || !internalSecret.trim()) {
    const unconfigured = new Error(
      'Internal service authentication is not configured.'
    );
    unconfigured.statusCode = 503;
    throw unconfigured;
  }

  try {
    const response = await axios.patch(
      `${ORDER_SERVICE_URL}/api/orders/${encodeURIComponent(orderId)}/status`,
      { status },
      {
        timeout: 5000,
        headers: { 'x-internal-service-secret': internalSecret },
      }
    );
    const order = response.data && response.data.order;
    if (!order) {
      const invalid = new Error('Order Service returned an invalid response.');
      invalid.statusCode = 503;
      throw invalid;
    }
    return order;
  } catch (err) {
    if (!err.isAxiosError && err.statusCode) {
      throw err;
    }

    const upstreamStatus = err.response && err.response.status;
    const upstreamCode =
      err.response && err.response.data && err.response.data.code;
    const upstreamError =
      err.response && err.response.data && err.response.data.error;

    if (upstreamStatus === 409 && upstreamCode === 'INSUFFICIENT_STOCK') {
      const stockErr = new Error(
        typeof upstreamError === 'string' &&
          upstreamError.startsWith('Insufficient stock')
          ? upstreamError
          : 'Insufficient product stock to confirm this order.'
      );
      stockErr.statusCode = 409;
      stockErr.code = 'INSUFFICIENT_STOCK';
      throw stockErr;
    }

    const statusMessages = {
      400: 'Invalid order status update request.',
      401: 'Authentication failed while updating order status.',
      403: 'Payment Service is not authorized to update order status.',
      404: `Order ${orderId} does not exist.`,
      409: 'Order status cannot be updated from its current state.',
    };
    if (upstreamStatus && statusMessages[upstreamStatus]) {
      const clientErr = new Error(statusMessages[upstreamStatus]);
      clientErr.statusCode = upstreamStatus;
      throw clientErr;
    }

    const unavailable = new Error(
      'Unable to reach Order Service to update order status.'
    );
    unavailable.statusCode = 503;
    throw unavailable;
  }
}

module.exports = { getOrderById, updateOrderStatus };
