CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  address TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  currency TEXT DEFAULT 'USD',
  secondary_currency TEXT DEFAULT 'ZiG',
  exchange_rate REAL DEFAULT 28.0,
  tax_rate REAL DEFAULT 0,
  footer TEXT DEFAULT 'Thank you!',
  plan TEXT DEFAULT 'monthly',
  is_active INTEGER DEFAULT 1,
  paid_until TEXT,
  grace_days INTEGER DEFAULT 3,
  tier TEXT DEFAULT 'starter',
  paynow_id TEXT,
  paynow_key TEXT
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_superuser INTEGER DEFAULT 0,
  is_active INTEGER DEFAULT 1,
  business_id INTEGER NOT NULL,
  role TEXT DEFAULT 'staff',
  title TEXT DEFAULT '',
  permissions TEXT DEFAULT '{}',
  pin TEXT DEFAULT '1234',
  session_id TEXT,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  category TEXT DEFAULT 'General',
  sku TEXT,
  barcode TEXT,
  cost REAL NOT NULL DEFAULT 0,
  price REAL NOT NULL DEFAULT 0,
  stock INTEGER NOT NULL DEFAULT 0,
  low_stock_threshold INTEGER NOT NULL DEFAULT 5,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE,
  UNIQUE(business_id, sku),
  UNIQUE(business_id, barcode)
);

CREATE TABLE IF NOT EXISTS stock_receipts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  product_id INTEGER NOT NULL,
  received_by INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  unit_cost REAL NOT NULL,
  supplier TEXT DEFAULT '',
  note TEXT DEFAULT '',
  received_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shifts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL,
  cashier_id INTEGER NOT NULL,
  opened_at TEXT NOT NULL,
  closed_at TEXT,
  opening_float REAL DEFAULT 0,
  cash_in REAL DEFAULT 0,
  cash_out REAL DEFAULT 0,
  counted_cash REAL,
  expected_cash REAL,
  notes TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS sales (
  id TEXT PRIMARY KEY,
  business_id INTEGER NOT NULL,
  cashier_id INTEGER NOT NULL,
  method TEXT NOT NULL,
  discount REAL DEFAULT 0,
  total REAL NOT NULL,
  price_mismatch INTEGER DEFAULT 0,
  sold_at TEXT NOT NULL,
  synced_at TEXT NOT NULL,
  is_refunded INTEGER DEFAULT 0,
  refund_reason TEXT DEFAULT '',
  refunded_by INTEGER,
  refunded_at TEXT
);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id TEXT NOT NULL,
  product_id INTEGER NOT NULL,
  qty INTEGER NOT NULL,
  price REAL NOT NULL,
  cost REAL NOT NULL,
  FOREIGN KEY (sale_id) REFERENCES sales(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  reference TEXT NOT NULL UNIQUE,
  business_id INTEGER NOT NULL,
  tier TEXT NOT NULL,
  amount REAL NOT NULL,
  method TEXT DEFAULT 'web',
  poll_url TEXT,
  status TEXT DEFAULT 'pending',
  created_at TEXT NOT NULL,
  paid_at TEXT,
  FOREIGN KEY (business_id) REFERENCES businesses(id) ON DELETE CASCADE
);