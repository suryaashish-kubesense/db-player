CREATE DATABASE IF NOT EXISTS shop;
USE shop;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS keyless_log;

CREATE TABLE customers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(160) NULL,
  country CHAR(2) NOT NULL DEFAULT 'US',
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id INT UNSIGNED NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  status ENUM('new','paid','shipped') NOT NULL DEFAULT 'new',
  note TEXT NULL
);
CREATE TABLE order_items (
  order_id INT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  sku VARCHAR(40) NOT NULL,
  qty INT NOT NULL,
  PRIMARY KEY (order_id, line_no)
);
CREATE TABLE keyless_log (message VARCHAR(200), level VARCHAR(10));

INSERT INTO customers (name, email, country) VALUES
  ('Ada Lovelace', 'ada@example.com', 'GB'),
  ('Grace Hopper', 'grace@example.com', 'US'),
  ('Linus Torvalds', NULL, 'FI'),
  ('Margaret Hamilton', 'margaret@example.com', 'US');
INSERT INTO orders (customer_id, total, status, note) VALUES
  (1, 120.50, 'paid', 'first order'), (2, 33.00, 'new', NULL), (3, 999.99, 'shipped', 'big one'), (1, 5.25, 'new', NULL);
INSERT INTO order_items VALUES (1,1,'SKU-A',2),(1,2,'SKU-B',1),(2,1,'SKU-C',5),(3,1,'SKU-A',10);
INSERT INTO keyless_log VALUES ('hello','info'),('boom','error');

-- enough rows to exercise pagination and virtualization
INSERT INTO customers (name, email, country)
SELECT CONCAT('Bulk Customer ', n), CONCAT('bulk', n, '@example.com'), 'US'
FROM (
  SELECT a.N + b.N * 10 + c.N * 100 + 1 AS n
  FROM (SELECT 0 N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) a,
       (SELECT 0 N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) b,
       (SELECT 0 N UNION SELECT 1 UNION SELECT 2 UNION SELECT 3 UNION SELECT 4 UNION SELECT 5 UNION SELECT 6 UNION SELECT 7 UNION SELECT 8 UNION SELECT 9) c
) t;
