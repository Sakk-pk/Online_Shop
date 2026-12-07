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

module.exports = { getOrderById };
