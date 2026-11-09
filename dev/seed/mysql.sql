CREATE DATABASE IF NOT EXISTS shop;
CREATE DATABASE IF NOT EXISTS ref_data;
USE shop;
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS shipments;
DROP TABLE IF EXISTS order_items;
DROP TABLE IF EXISTS orders;
DROP TABLE IF EXISTS customers;
DROP TABLE IF EXISTS keyless_log;
DROP TABLE IF EXISTS ref_data.countries;
SET FOREIGN_KEY_CHECKS = 1;

-- Foreign keys to try the row links: orders -> customers (another table), customers.referred_by
-- (the same table), shipments -> order_items (two columns), customers.country (another database).
CREATE TABLE ref_data.countries (
  code CHAR(2) PRIMARY KEY,
  name VARCHAR(60) NOT NULL
);
INSERT INTO ref_data.countries VALUES
  ('CA', 'Canada'), ('FI', 'Finland'), ('GB', 'United Kingdom'), ('US', 'United States');

CREATE TABLE customers (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(160) NULL,
  country CHAR(2) NOT NULL DEFAULT 'US',
  referred_by INT UNSIGNED NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_customers_referrer FOREIGN KEY (referred_by) REFERENCES customers (id),
  CONSTRAINT fk_customers_country FOREIGN KEY (country) REFERENCES ref_data.countries (code)
);
CREATE TABLE orders (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  customer_id INT UNSIGNED NOT NULL,
  total DECIMAL(10,2) NOT NULL,
  status ENUM('new','paid','shipped') NOT NULL DEFAULT 'new',
  note TEXT NULL,
  CONSTRAINT fk_orders_customer FOREIGN KEY (customer_id) REFERENCES customers (id)
);
CREATE TABLE order_items (
  order_id INT UNSIGNED NOT NULL,
  line_no INT UNSIGNED NOT NULL,
  sku VARCHAR(40) NOT NULL,
  qty INT NOT NULL,
  PRIMARY KEY (order_id, line_no),
  CONSTRAINT fk_items_order FOREIGN KEY (order_id) REFERENCES orders (id)
);
CREATE TABLE shipments (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  order_id INT UNSIGNED NULL,
  line_no INT UNSIGNED NULL,
  carrier VARCHAR(40) NOT NULL,
  CONSTRAINT fk_shipments_item FOREIGN KEY (order_id, line_no) REFERENCES order_items (order_id, line_no)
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
INSERT INTO shipments (order_id, line_no, carrier) VALUES (1, 1, 'DHL'), (1, 2, 'UPS'), (3, 1, 'FedEx'), (NULL, NULL, 'Pickup');
UPDATE customers SET referred_by = 1 WHERE id IN (2, 4);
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
