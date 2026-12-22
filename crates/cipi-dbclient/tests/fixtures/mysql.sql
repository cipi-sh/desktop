CREATE TABLE customers (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  email VARCHAR(190) NOT NULL,
  name VARCHAR(100) NOT NULL DEFAULT 'Someone''s \\ name',
  created_at TIMESTAMP NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY customers_email (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='People who buy';
CREATE TABLE orders (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  customer_id BIGINT UNSIGNED NOT NULL,
  status ENUM('new','paid','it''s gone') NOT NULL DEFAULT 'new',
  total DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  net DECIMAL(10,2) GENERATED ALWAYS AS (total / 1.22) STORED,
  note TEXT,
  meta JSON,
  token BINARY(4),
  KEY orders_status (status, id),
  CONSTRAINT orders_customer FOREIGN KEY (customer_id) REFERENCES customers (id) ON DELETE CASCADE,
  CONSTRAINT orders_total CHECK (total >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
CREATE TABLE log (line TEXT, level INT) ENGINE=InnoDB;
CREATE VIEW paid AS SELECT id, total FROM orders WHERE status = 'paid';
INSERT INTO customers (id, email, name) VALUES (1, 'a@example.com', 'Ada'), (2, 'b@example.com', 'Béa; ''the'' "b\\"');
INSERT INTO orders (id, customer_id, status, total, note, meta, token) VALUES
  (1, 1, 'paid', 12.50, 'first\nsecond', '{"a": 1}', 0x00FF10AB),
  (2, 1, 'new', 0, NULL, NULL, NULL),
  (3, 2, 'it''s gone', 99999999.99, '', '[]', 0xDEADBEEF);
INSERT INTO log VALUES ('one', 1), ('one', 1), (NULL, NULL);
DELIMITER //
CREATE TRIGGER orders_note BEFORE INSERT ON orders FOR EACH ROW BEGIN
  IF NEW.note IS NULL THEN SET NEW.note = 'from trigger;'; END IF;
END//
CREATE PROCEDURE totals(IN who BIGINT) BEGIN SELECT SUM(total) FROM orders WHERE customer_id = who; SELECT 1; END//
CREATE FUNCTION twice(n INT) RETURNS INT DETERMINISTIC RETURN n * 2//
DELIMITER ;
