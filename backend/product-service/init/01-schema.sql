-- init/01-schema.sql
-- This file runs automatically when the MySQL container starts for the first time.
-- It creates the products table and inserts sample data so the frontend
-- has real products to show right away.

CREATE DATABASE IF NOT EXISTS product_db;
USE product_db;

CREATE TABLE IF NOT EXISTS products (
  id          INT AUTO_INCREMENT PRIMARY KEY,
  name        VARCHAR(255)     NOT NULL,
  price       DECIMAL(10, 2)   NOT NULL,
  description TEXT,
  category    VARCHAR(100)     DEFAULT 'Sneakers',
  image       VARCHAR(500),
  stock       INT              DEFAULT 0,
  created_at  TIMESTAMP        DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP        DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);

-- Sample products (matches the preview products in the frontend)
INSERT INTO products (name, price, description, category, image, stock) VALUES
  ('Court Classic',   95,  'An easygoing silhouette, thoughtfully finished. A comfortable everyday sneaker with a cushioned footbed and versatile low-profile shape.', 'Lifestyle', '', 20),
  ('Everyday Runner', 120, 'Built for the long haul. Lightweight upper, responsive cushioning, and a clean design that goes from run to street.', 'Running',   '', 15),
  ('Pace 01',         145, 'Speed meets style. A performance runner with a snappy fit and a look that holds up wherever you wear it.', 'Running',   '', 10),
  ('Court Bloom',     95,  'A fresh take on the low-top classic. Soft materials, a slim profile, and a colourway made for everyday wear.', 'Lifestyle', '', 18),
  ('City Low',        110, 'The city shoe re-imagined. Clean lines, durable build, and an easy silhouette that fits into any day.', 'Sneakers',  '', 25),
  ('Terrace Suede',   105, 'Premium suede upper meets a cupsole finish. Understated, comfortable, and built to last the season.', 'Lifestyle', '', 12);
