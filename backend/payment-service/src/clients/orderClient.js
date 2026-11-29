const axios = require('axios');

const ORDER_SERVICE_URL =
  process.env.ORDER_SERVICE_URL || 'http://localhost:5002';

async function getOrderById(orderId) {
  try {
    const response = await axios.get(
      `${ORDER_SERVICE_URL}/api/orders/${encodeURIComponent(orderId)}`,
      { timeout: 5000 }
    );
    const order = response.data && response.data.order;
    if (!order) {
      const err = new Error(`Order ${orderId} not found.`);
      err.statusCode = 404;
      throw err;
    }
    return order;
  } catch (err) {
    if (err.statusCode) {
      throw err;
    }
    if (err.response && err.response.status === 404) {
      const notFound = new Error(`Order ${orderId} does not exist.`);
      notFound.statusCode = 404;
      throw notFound;
    }
    const unavailable = new Error(
      'Unable to reach Order Service to verify order details.'
    );
    unavailable.statusCode = 503;
    throw unavailable;
  }
}

module.exports = { getOrderById };
