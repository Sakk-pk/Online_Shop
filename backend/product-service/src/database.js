// database.js — creates a pool of MySQL connections
// A "pool" means Express can handle many requests at once
// without opening a new database connection every time.

const mysql = require('mysql2/promise');

const pool = mysql.createPool({
  host:     process.env.DB_HOST     || 'localhost',
  port:     Number(process.env.DB_PORT) || 3306,
  user:     process.env.DB_USER     || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME     || 'product_db',
  waitForConnections: true,
  connectionLimit: 10,   // max 10 simultaneous connections
});

module.exports = pool;
