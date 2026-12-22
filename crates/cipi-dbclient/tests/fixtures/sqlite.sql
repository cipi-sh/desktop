CREATE TABLE customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email VARCHAR(190) NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT 'Someone''s \ name',
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE orders (
  id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'new',
  total DECIMAL(10,2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  net DECIMAL(10,2) GENERATED ALWAYS AS (total / 1.22) STORED,
  note TEXT,
  meta JSON,
  token BLOB
);
CREATE INDEX orders_status ON orders (status, id) WHERE total > 0;
CREATE TABLE log (line TEXT, level INT);
CREATE VIEW paid AS SELECT id, total FROM orders WHERE status = 'paid';
INSERT INTO customers (id, email, name) VALUES (1, 'a@example.com', 'Ada'), (2, 'b@example.com', 'Béa; ''the'' "b\"');
INSERT INTO orders (id, customer_id, status, total, note, meta, token) VALUES
  (1, 1, 'paid', 12.50, 'first
second', '{"a": 1}', X'00FF10AB'),
  (2, 1, 'new', 0, NULL, NULL, NULL),
  (3, 2, 'it''s gone', 99999999.99, '', '[]', X'DEADBEEF');
INSERT INTO log VALUES ('one', 1), ('one', 1), (NULL, NULL);
CREATE TRIGGER orders_note AFTER INSERT ON orders WHEN NEW.note IS NULL BEGIN
  UPDATE orders SET note = 'from trigger;' WHERE id = NEW.id;
END;
