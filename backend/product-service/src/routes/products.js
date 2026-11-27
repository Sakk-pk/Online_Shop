// products.js — all the route handlers for /api/products
// A "route handler" is the function that runs when a specific URL is called.

const express = require('express');
const router  = express.Router();
const pool    = require('../database');

// ── GET /api/products ─────────────────────────────────────────────
// Returns a list of all products in the database.
router.get('/', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM products ORDER BY created_at DESC'
    );
    res.json({ products: rows });
  } catch (err) {
    console.error('Error fetching products:', err.message);
    res.status(500).json({ error: 'Could not fetch products.' });
  }
});

// ── GET /api/products/:id ─────────────────────────────────────────
// Returns one product by its ID.
router.get('/:id', async (req, res) => {
  try {
    const [rows] = await pool.query(
      'SELECT * FROM products WHERE id = ?',
      [req.params.id]
    );
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    res.json({ product: rows[0] });
  } catch (err) {
    console.error('Error fetching product:', err.message);
    res.status(500).json({ error: 'Could not fetch product.' });
  }
});

// ── POST /api/products ────────────────────────────────────────────
// Creates a new product. Send JSON body with name, price, etc.
router.post('/', async (req, res) => {
  const { name, price, description, category, image, stock } = req.body;

  if (!name || price === undefined) {
    return res.status(400).json({ error: 'name and price are required.' });
  }

  try {
    const [result] = await pool.query(
      `INSERT INTO products (name, price, description, category, image, stock)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [name, price, description || '', category || 'Sneakers', image || '', stock || 0]
    );
    res.status(201).json({
      message: 'Product created.',
      product: { id: result.insertId, name, price, description, category, image, stock }
    });
  } catch (err) {
    console.error('Error creating product:', err.message);
    res.status(500).json({ error: 'Could not create product.' });
  }
});

// ── PUT /api/products/:id ─────────────────────────────────────────
// Updates an existing product. Send only the fields you want to change.
router.put('/:id', async (req, res) => {
  const { name, price, description, category, image, stock } = req.body;

  try {
    const [result] = await pool.query(
      `UPDATE products
          SET name = COALESCE(?, name),
              price = COALESCE(?, price),
              description = COALESCE(?, description),
              category = COALESCE(?, category),
              image = COALESCE(?, image),
              stock = COALESCE(?, stock)
        WHERE id = ?`,
      [name, price, description, category, image, stock, req.params.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    res.json({ message: 'Product updated.' });
  } catch (err) {
    console.error('Error updating product:', err.message);
    res.status(500).json({ error: 'Could not update product.' });
  }
});

// ── DELETE /api/products/:id ──────────────────────────────────────
// Deletes a product by its ID.
router.delete('/:id', async (req, res) => {
  try {
    const [result] = await pool.query(
      'DELETE FROM products WHERE id = ?',
      [req.params.id]
    );
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Product not found.' });
    }
    res.json({ message: 'Product deleted.' });
  } catch (err) {
    console.error('Error deleting product:', err.message);
    res.status(500).json({ error: 'Could not delete product.' });
  }
});

module.exports = router;
