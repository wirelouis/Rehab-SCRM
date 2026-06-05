-- Rehab-SCRM SQLite Schema
-- 混合模式：关系主表 + JSON 嵌套字段

-- 数据库迁移表
CREATE TABLE IF NOT EXISTS migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 用户表
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  account TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT,
  role TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- 客户表（混合模式：关系 + JSON）
CREATE TABLE IF NOT EXISTS customers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  gender TEXT,
  age INTEGER,
  phone TEXT,
  source TEXT,
  stage TEXT NOT NULL,
  status TEXT NOT NULL,
  risk_level INTEGER,
  issue TEXT,
  assessment TEXT,
  goal TEXT,
  contraindications TEXT,
  next_followup_date TEXT,
  next_treatment_date TEXT,

  package_value REAL,
  expected_renewal_value REAL,
  renewal_intent TEXT,
  risk_reason TEXT,
  last_visit TEXT,
  adherence TEXT,
  intent_score INTEGER,

  operations_owner_id TEXT,
  therapist_id TEXT,

  -- JSON 列
  tags TEXT,              -- JSON array
  summary TEXT,
  member_message TEXT,
  team_plan TEXT,
  ai TEXT,                -- JSON object
  followups TEXT,         -- JSON array

  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  deleted_at TEXT,

  FOREIGN KEY (operations_owner_id) REFERENCES users(id),
  FOREIGN KEY (therapist_id) REFERENCES users(id)
);

-- 任务表
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  customer_id TEXT,
  title TEXT NOT NULL,
  type TEXT,
  due_date TEXT,
  priority TEXT,
  status TEXT NOT NULL,
  assigned_role TEXT,
  assigned_user_id TEXT,
  note TEXT,
  completed_at TEXT,
  next_step TEXT,
  reason TEXT,

  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')),
  deleted_at TEXT,

  FOREIGN KEY (customer_id) REFERENCES customers(id),
  FOREIGN KEY (assigned_user_id) REFERENCES users(id)
);

-- 活动日志表
CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  customer_id TEXT,
  actor TEXT,
  content TEXT,

  created_at TEXT DEFAULT (datetime('now')),
  deleted_at TEXT
);

-- 工作空间配置表（KV 存储）
CREATE TABLE IF NOT EXISTS workspace_meta (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Session 表（持久化认证会话）
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  workspace_code TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);

-- 索引：sessions
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

-- 索引：customers
CREATE INDEX IF NOT EXISTS idx_customers_stage ON customers(stage);
CREATE INDEX IF NOT EXISTS idx_customers_status ON customers(status);
CREATE INDEX IF NOT EXISTS idx_customers_operations_owner ON customers(operations_owner_id);
CREATE INDEX IF NOT EXISTS idx_customers_therapist ON customers(therapist_id);
CREATE INDEX IF NOT EXISTS idx_customers_phone ON customers(phone);
CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);

-- 索引：tasks
CREATE INDEX IF NOT EXISTS idx_tasks_customer ON tasks(customer_id);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_due_date ON tasks(due_date);
CREATE INDEX IF NOT EXISTS idx_tasks_assigned_user ON tasks(assigned_user_id);

-- 索引：activities
CREATE INDEX IF NOT EXISTS idx_activities_date ON activities(date);
CREATE INDEX IF NOT EXISTS idx_activities_type ON activities(type);
CREATE INDEX IF NOT EXISTS idx_activities_customer ON activities(customer_id);

-- 触发器：自动更新 updated_at
CREATE TRIGGER IF NOT EXISTS update_users_timestamp
AFTER UPDATE ON users
FOR EACH ROW
BEGIN
  UPDATE users SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_customers_timestamp
AFTER UPDATE ON customers
FOR EACH ROW
BEGIN
  UPDATE customers SET updated_at = datetime('now') WHERE id = NEW.id;
END;

CREATE TRIGGER IF NOT EXISTS update_tasks_timestamp
AFTER UPDATE ON tasks
FOR EACH ROW
BEGIN
  UPDATE tasks SET updated_at = datetime('now') WHERE id = NEW.id;
END;
