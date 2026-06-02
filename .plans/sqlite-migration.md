# SQLite 迁移实施计划

## 目标

将 Rehab-SCRM 的存储层从单文件 JSON 迁移到 SQLite，解决并发写入风险、查询性能瓶颈，为后续多 workspace 和高级查询打基础。

## 技术选型

### 1. SQLite 库：better-sqlite3

**理由**：

- 同步 API 与现有代码契合（store.get/set 全是同步）
- 性能最优（单进程场景下完胜异步库）
- 代码改造量最小

### 2. Schema 策略：混合式（关系 + JSON 列）

**理由**：

- 常用查询字段独立列（name, stage, status, therapistId）便于索引/过滤
- 嵌套复杂字段存 JSON（tags, followups, ai）保留灵活性
- 最小化迁移成本，避免大规模重构

### 3. 迁移路径：双写 + 灰度

**理由**：

- 零停机（无维护窗口）
- 可随时回滚到纯 JSON
- 双写期间对比结果，验证一致性
- 风险最低

## 实施阶段

### Phase 1: 准备 SQLite 基础设施（2-3 天）

#### 1.1 添加依赖

```json
// backend/package.json
"dependencies": {
  "better-sqlite3": "^11.0.0"
}
```

#### 1.2 创建数据库模块 `backend/lib/db.js`

**职责**：

- 初始化 SQLite 连接
- 执行 schema DDL
- 提供基础 CRUD 方法（插入/更新/查询）
- 事务封装

**关键 API**：

```javascript
// backend/lib/db.js
const Database = require("better-sqlite3");

function init() {
  const db = new Database("./data/workspace.db");
  db.pragma("journal_mode = WAL"); // 写优化
  executeDDL(db);
  return db;
}

function executeDDL(db) {
  // 创建 users, customers, tasks, activities, workspace_meta 表
  // 创建索引
}

// 封装事务
function transaction(db, fn) {
  const txn = db.transaction(fn);
  return txn();
}

module.exports = { init, transaction };
```

#### 1.3 创建迁移脚本 `backend/lib/migrate.js`

**职责**：

- 从 workspace.json 一次性导入到 SQLite
- 校验导入前后数据完整性（行数、JSON 字段内容）
- 生成迁移报告

**CLI 入口**：

```bash
node backend/lib/migrate.js --from=data/workspace.json --to=data/workspace.db
```

**校验逻辑**：

```javascript
// 导入后校验
const jsonCount = jsonData.customers.length;
const dbCount = db.prepare("SELECT COUNT(*) as cnt FROM customers").get().cnt;
assert(jsonCount === dbCount, "Customer count mismatch");
```

---

### Phase 2: 双写实现（2-3 天）

#### 2.1 改造 `backend/lib/store.js`

**目标**：在 `set()` 时同时写 JSON 和 SQLite，`get()` 优先读 SQLite。

**伪代码**：

```javascript
const db = require("./db").init();

function set(next) {
  cache = next;
  dirty = true;

  // 新增：写入 SQLite
  try {
    syncToDatabase(db, next);
  } catch (err) {
    log("error", `SQLite write failed: ${err.message}`);
    // 继续写 JSON，保证不丢数据
  }

  scheduleFlush(); // 仍然写 JSON
}

function get() {
  // 新增：优先从 SQLite 读
  if (process.env.SQLITE_PRIMARY_READ === "true") {
    try {
      return loadFromDatabase(db);
    } catch (err) {
      log("warn", `SQLite read failed, fallback to JSON: ${err.message}`);
    }
  }

  // 原有逻辑：从 JSON 读
  if (!cache) load();
  return cache;
}

function syncToDatabase(db, workspace) {
  db.transaction(() => {
    // 更新 users
    for (const user of workspace.users) {
      db.prepare(
        `
        INSERT OR REPLACE INTO users (id, account, password, name, title, role)
        VALUES (?, ?, ?, ?, ?, ?)
      `
      ).run(user.id, user.account, user.password, user.name, user.title, user.role);
    }

    // 更新 customers（示例）
    for (const c of workspace.customers) {
      db.prepare(
        `
        INSERT OR REPLACE INTO customers (
          id, name, gender, age, phone, source, stage, status, risk_level,
          issue, goal, package_value, expected_renewal_value, last_visit,
          adherence, intent_score, operations_owner_id, therapist_id,
          tags, summary, member_message, team_plan, ai, followups
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `
      ).run(
        c.id,
        c.name,
        c.gender,
        c.age,
        c.phone,
        c.source,
        c.stage,
        c.status,
        c.riskLevel,
        c.issue,
        c.goal,
        c.packageValue,
        c.expectedRenewalValue,
        c.lastVisit,
        c.adherence,
        c.intentScore,
        c.operationsOwnerId,
        c.therapistId,
        JSON.stringify(c.tags || []),
        c.summary,
        c.memberMessage,
        c.teamPlan,
        JSON.stringify(c.ai || {}),
        JSON.stringify(c.followups || [])
      );
    }

    // 类似处理 tasks, activities
  })();
}

function loadFromDatabase(db) {
  const users = db.prepare("SELECT * FROM users").all();
  const customers = db
    .prepare("SELECT * FROM customers")
    .all()
    .map((row) => ({
      id: row.id,
      name: row.name,
      gender: row.gender,
      age: row.age,
      phone: row.phone,
      source: row.source,
      stage: row.stage,
      status: row.status,
      riskLevel: row.risk_level,
      issue: row.issue,
      goal: row.goal,
      packageValue: row.package_value,
      expectedRenewalValue: row.expected_renewal_value,
      lastVisit: row.last_visit,
      adherence: row.adherence,
      intentScore: row.intent_score,
      operationsOwnerId: row.operations_owner_id,
      therapistId: row.therapist_id,
      tags: JSON.parse(row.tags || "[]"),
      summary: row.summary,
      memberMessage: row.member_message,
      teamPlan: row.team_plan,
      ai: JSON.parse(row.ai || "{}"),
      followups: JSON.parse(row.followups || "[]"),
    }));
  // 类似处理 tasks, activities

  return {
    workspaceCode: getMetaValue(db, "workspaceCode"),
    meta: {
      /* 从 workspace_meta 表读 */
    },
    ai: {
      /* 从 workspace_meta 表读 */
    },
    permissions: JSON.parse(getMetaValue(db, "permissions") || "{}"),
    users,
    customers,
    tasks,
    activities,
  };
}
```

#### 2.2 添加一致性校验日志

在 `get()` 时对比 SQLite 和 JSON 读结果：

```javascript
function get() {
  const fromDb = loadFromDatabase(db);
  const fromJson = loadFromJSON();

  // 对比关键字段
  if (fromDb.customers.length !== fromJson.customers.length) {
    log(
      "error",
      `Data inconsistency: DB has ${fromDb.customers.length} customers, JSON has ${fromJson.customers.length}`
    );
  }

  return fromDb;
}
```

---

### Phase 3: 验证期（5-7 天）

#### 3.1 观察指标

- SQLite 写入延迟（target: < 50ms）
- 一致性告警日志（target: 0 条）
- 业务流程正常性（登录、PATCH、sync、AI 调用）

#### 3.2 回滚测试

模拟 SQLite 故障，验证 fallback 到 JSON：

```bash
# 故意删除 workspace.db
rm backend/data/workspace.db

# 重启服务，应能从 workspace.json 恢复
npm start

# 验证所有路由正常
```

---

### Phase 4: 切读（1 天）

#### 4.1 启用 SQLite 优先读

```bash
# .env
SQLITE_PRIMARY_READ=true
```

#### 4.2 监控

- 错误日志（fallback 到 JSON 的频率应为 0）
- 响应时间（应与之前持平或更快）

---

### Phase 5: 下线 JSON 写入（1 天）

#### 5.1 删除 `store.js` 中的 JSON 写入逻辑

保留：

- JSON 导出功能（用于备份）
- `snapshot()` 改为从 SQLite 导出到 JSON 文件
- `restoreSnapshot()` 改为从 JSON 文件导入到 SQLite

#### 5.2 清理

- 删除 `scheduleFlush()` 和 `flush()` 中的 JSON 写入
- 保留 `workspace.json` 作为最后一次快照（不再自动更新）

---

## 完整 Schema DDL

```sql
-- 用户表
CREATE TABLE users (
  id TEXT PRIMARY KEY,
  account TEXT UNIQUE NOT NULL,
  password TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT,
  role TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 客户表（混合模式：关系 + JSON）
CREATE TABLE customers (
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
  goal TEXT,

  package_value REAL,
  expected_renewal_value REAL,
  last_visit TEXT,
  adherence TEXT,
  intent_score INTEGER,

  operations_owner_id TEXT REFERENCES users(id),
  therapist_id TEXT REFERENCES users(id),

  -- JSON 列
  tags TEXT,              -- JSON array
  summary TEXT,
  member_message TEXT,
  team_plan TEXT,
  ai TEXT,                -- JSON object
  followups TEXT,         -- JSON array

  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 任务表
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  customer_id TEXT REFERENCES customers(id),
  title TEXT NOT NULL,
  type TEXT,
  due_date TEXT,
  priority TEXT,
  status TEXT NOT NULL,
  assigned_role TEXT,
  assigned_user_id TEXT REFERENCES users(id),
  note TEXT,
  completed_at TEXT,
  next_step TEXT,
  reason TEXT,

  created_at TEXT DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 活动日志表
CREATE TABLE activities (
  id TEXT PRIMARY KEY,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  customer_id TEXT,
  actor TEXT,
  content TEXT,

  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 工作空间配置表（KV 存储）
CREATE TABLE workspace_meta (
  key TEXT PRIMARY KEY,
  value TEXT,
  updated_at TEXT DEFAULT CURRENT_TIMESTAMP
);

-- 索引
CREATE INDEX idx_customers_stage ON customers(stage);
CREATE INDEX idx_customers_status ON customers(status);
CREATE INDEX idx_customers_operations_owner ON customers(operations_owner_id);
CREATE INDEX idx_customers_therapist ON customers(therapist_id);
CREATE INDEX idx_customers_phone ON customers(phone);

CREATE INDEX idx_tasks_customer ON tasks(customer_id);
CREATE INDEX idx_tasks_status ON tasks(status);
CREATE INDEX idx_tasks_due_date ON tasks(due_date);
CREATE INDEX idx_tasks_assigned_user ON tasks(assigned_user_id);

CREATE INDEX idx_activities_date ON activities(date);
CREATE INDEX idx_activities_type ON activities(type);
```

---

## 测试策略

### 单元测试

扩展 `backend/tests/store.test.js`：

- 双写模式：验证 JSON 和 SQLite 同步
- 读取 fallback：SQLite 故障时从 JSON 恢复
- 数据一致性：对比两种存储的读结果

### 集成测试

扩展 `backend/tests/permissions.test.js`：

- 所有 PATCH 路由在 SQLite 模式下正常工作
- sync 操作正确更新数据库

### 性能测试

```bash
# 基准测试：100 次 PATCH /customers/:id
ab -n 100 -c 1 -T 'application/json' -p patch.json http://localhost:3030/customers/customer-101
```

---

## 风险与缓解

| 风险                               | 可能性 | 影响 | 缓解措施                             |
| ---------------------------------- | ------ | ---- | ------------------------------------ |
| SQLite 写入失败导致数据丢失        | 低     | 高   | 双写期间 JSON 仍正常写入，作为备份   |
| 迁移脚本丢失嵌套数据               | 中     | 高   | 导入后校验所有 JSON 字段完整性       |
| SQLite 性能不如预期                | 低     | 中   | WAL 模式 + 索引优化；最坏回滚到 JSON |
| 并发写入仍有冲突                   | 低     | 中   | better-sqlite3 自动串行化写入        |
| Node.js 进程崩溃时 SQLite 未 flush | 低     | 低   | WAL 模式自动恢复；JSON 仍保留        |

---

## 回滚计划

### 情况 1：Phase 2 发现 SQLite 写入失败率高

**措施**：关闭 SQLite 写入，保持纯 JSON 模式，修复 bug 后重试。

### 情况 2：Phase 4 SQLite 读取出现异常

**措施**：

```bash
# 禁用 SQLite 优先读
SQLITE_PRIMARY_READ=false

# 重启服务，恢复到 JSON 模式
```

### 情况 3：Phase 5 发现业务逻辑异常

**措施**：

1. 从最后一次 `workspace.json` 快照恢复
2. 回滚代码到 Phase 4
3. 重新验证

---

## 时间表

| 阶段     | 工作量     | 交付物                               |
| -------- | ---------- | ------------------------------------ |
| Phase 1  | 2-3 天     | `db.js`, `migrate.js`, DDL, 依赖安装 |
| Phase 2  | 2-3 天     | 改造 `store.js`，双写实现，单元测试  |
| Phase 3  | 5-7 天     | 运行日志，一致性报告                 |
| Phase 4  | 1 天       | 切读，性能监控                       |
| Phase 5  | 1 天       | 删除 JSON 写入，清理代码             |
| **总计** | **2-3 周** | 完整的 SQLite 存储层                 |

---

## 成功标准

- [ ] 所有现有单元测试通过
- [ ] 所有集成测试通过
- [ ] 双写期间 0 条数据不一致告警
- [ ] SQLite 写入延迟 < 50ms（P95）
- [ ] 业务流程（登录、PATCH、sync、AI）正常
- [ ] 可从 JSON 快照恢复
- [ ] 迁移文档完整

---

## 后续优化方向

迁移完成后，SQLite 基础设施可支持：

1. **多 workspace 支持**：在所有表添加 `workspace_id` 分区键
2. **高级查询**：按 therapistId 聚合、按日期范围筛选
3. **事务性操作**：PATCH 多个实体时保证原子性
4. **增量备份**：SQLite 的 `.backup` 命令
5. **只读副本**：WAL 模式支持多进程读取
