# Repository Pattern Migration

## 目标

将 Rehab-SCRM 从 JSON 文件存储 + 双写模式迁移到纯 SQLite + Repository 模式。

## 架构对比

### Before (Current)

```
store.js (JSON primary)
  ↓
  └─ workspace.json (source of truth)
  └─ SQLite (dual-write, optional)
```

### After (Target)

```
Repositories (SQLite primary)
  ↓
  ├─ customerRepo.js
  ├─ taskRepo.js
  ├─ userRepo.js
  ├─ activityRepo.js
  └─ metaRepo.js

JSON files → backup/export only
```

## Repository 接口设计

### customerRepo.js

```javascript
// CRUD
create(data) → Customer
findById(id, opts?) → Customer | null
findAll(filters?) → Customer[]
update(id, data) → Customer
delete(id) → void  // Hard delete

// Soft delete
softDelete(id) → void
restore(id) → void
findAllWithDeleted(filters?) → Customer[]

// Queries
findByTherapist(therapistId) → Customer[]
findByStage(stage) → Customer[]
findByStatus(status) → Customer[]
search(query) → Customer[]
```

### taskRepo.js

```javascript
create(data) → Task
findById(id) → Task | null
findAll(filters?) → Task[]
update(id, data) → Task
softDelete(id) → void

// Queries
findByCustomer(customerId) → Task[]
findByAssignedUser(userId) → Task[]
findByStatus(status) → Task[]
findOverdue() → Task[]
findDueToday() → Task[]
```

### userRepo.js

```javascript
create(data) → User
findById(id) → User | null
findByAccount(account) → User | null
findAll() → User[]
update(id, data) → User
softDelete(id) → void

// Queries
findByRole(role) → User[]
```

## Schema 更新

### 1. 添加 migrations 表

```sql
CREATE TABLE IF NOT EXISTS migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

### 2. 添加 deleted_at 列

```sql
ALTER TABLE customers ADD COLUMN deleted_at TEXT;
ALTER TABLE tasks ADD COLUMN deleted_at TEXT;
ALTER TABLE users ADD COLUMN deleted_at TEXT;
ALTER TABLE activities ADD COLUMN deleted_at TEXT;
```

### 3. 自动更新 updated_at

```sql
CREATE TRIGGER IF NOT EXISTS update_customers_timestamp
AFTER UPDATE ON customers
FOR EACH ROW
BEGIN
  UPDATE customers SET updated_at = datetime('now') WHERE id = NEW.id;
END;

-- 同样为 tasks, users 创建触发器
```

## Migration 系统

### migrations.js

```javascript
const fs = require("fs");
const path = require("path");
const { getDb } = require("./db");

function runMigrations() {
  const db = getDb();

  // 确保 migrations 表存在
  db.prepare(
    `
    CREATE TABLE IF NOT EXISTS migrations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT UNIQUE NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    )
  `
  ).run();

  // 读取 migrations 目录
  const migrationsDir = path.join(__dirname, "..", "migrations");
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  const applied = db.prepare("SELECT name FROM migrations").all();
  const appliedSet = new Set(applied.map((m) => m.name));

  for (const file of files) {
    if (appliedSet.has(file)) continue;

    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf-8");
    db.exec(sql);
    db.prepare("INSERT INTO migrations (name) VALUES (?)").run(file);
    console.log(`Applied migration: ${file}`);
  }
}

module.exports = { runMigrations };
```

## 数据迁移策略

### Phase 1: Repository 实现

1. 创建 repositories/ 目录
2. 实现所有 Repository 类
3. 编写单元测试

### Phase 2: Schema 更新

1. 运行迁移添加 deleted_at
2. 添加触发器自动更新 updated_at
3. 验证数据完整性

### Phase 3: 渐进式重构

1. 保留 store.js 作为 fallback
2. 逐个接口迁移到 Repository
3. 添加环境变量开关 USE_REPOSITORY=true
4. 测试通过后移除 store.js

### Phase 4: JSON 角色转变

1. 实现 export-json.js（导出工具）
2. 实现 import-json.js（导入工具）
3. 更新文档说明 JSON 仅用于备份

## Timestamps 策略

### created_at

- 插入时自动设置：`DEFAULT (datetime('now'))`
- 不可更新

### updated_at

- 插入时自动设置：`DEFAULT (datetime('now'))`
- 更新时通过触发器自动更新
- Repository 不需要手动处理

### deleted_at

- 默认 NULL
- softDelete() 设置为当前时间
- restore() 设置为 NULL
- 查询时默认过滤 `WHERE deleted_at IS NULL`

## 软删除实现

```javascript
// customerRepo.js
function softDelete(id) {
  const db = getDb();
  db.prepare('UPDATE customers SET deleted_at = datetime("now") WHERE id = ?').run(id);
}

function restore(id) {
  const db = getDb();
  db.prepare("UPDATE customers SET deleted_at = NULL WHERE id = ?").run(id);
}

function findAll(filters = {}) {
  const db = getDb();
  let sql = "SELECT * FROM customers WHERE deleted_at IS NULL";
  // ... 添加其他过滤条件
  return db.prepare(sql).all();
}

function findAllWithDeleted(filters = {}) {
  const db = getDb();
  let sql = "SELECT * FROM customers"; // 不过滤 deleted_at
  // ... 添加其他过滤条件
  return db.prepare(sql).all();
}
```

## 优势

### 性能

- ✅ 直接查询 SQLite，无需加载整个 JSON
- ✅ 索引支持快速查询
- ✅ 事务支持保证数据一致性

### 可靠性

- ✅ ACID 事务
- ✅ 软删除防止数据误删
- ✅ Timestamps 追踪数据变更

### 可维护性

- ✅ 代码组织清晰（按实体分 Repository）
- ✅ 数据库迁移版本化
- ✅ 易于扩展新功能

### 可扩展性

- ✅ 支持复杂查询（JOIN, aggregation）
- ✅ 支持分页
- ✅ 支持全文搜索（FTS5）
