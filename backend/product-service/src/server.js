require('dotenv').config();

const app = require('./app');
const prisma = require('./prisma');
const { getAllowedOrigins } = require('./config/cors');

const PORT = process.env.PORT || 5001;

async function start() {
  try {
    getAllowedOrigins();
    await prisma.$connect();
    console.log('Connected to MySQL via Prisma.');

    const server = app.listen(PORT, () => {
      console.log(`Product Service running on http://localhost:${PORT}`);
    });

    const shutdown = async () => {
      await prisma.$disconnect();
      server.close(() => process.exit(0));
    };

    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
  } catch (err) {
    console.error('Failed to start Product Service:', err.message);
    process.exit(1);
  }
}

start();
