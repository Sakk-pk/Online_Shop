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

module.exports = { getProductById };
