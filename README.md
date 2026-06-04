# Rehab SCRM

面向康复治疗门店的客户关系管理系统原型。覆盖客户建档、跟进记录、任务调度、续费预警、经营分析全流程，支持门店老板 / 运营 / 治疗师三种角色协作。

技术栈：Vue 3 + TypeScript + Vite 前端，Node.js 原生 HTTP 后端，JSON 文件存储，Docker / nginx / Caddy 部署。工程化已落地：单元测试、e2e 测试、ESLint + Prettier、GitHub Actions CI、PWA 离线、i18n、AES-256-GCM 加密、审计日志、RBAC、PII 脱敏。

> **定位**：面向单门店或小连锁的可工作原型。JSON 文件存储不适合高并发场景，正式部署前建议先迁移到 SQLite/PostgreSQL（详见下方 Roadmap）。

## 目录

- [快速开始](#快速开始)
- [API Base 配置](#api-base-配置)
- [环境变量](#环境变量)
- [项目结构](#项目结构)
- [功能概览](#功能概览)
- [API 端点](#api-端点)
- [安全说明](#安全说明)
- [Current Limitations](#current-limitations)
- [Roadmap](#roadmap)
- [运行测试](#运行测试)
- [License](#license)

## 快速开始

### 本地开发

```bash
# 1. 克隆仓库
git clone https://github.com/wirelouis/Rehab-SCRM.git
cd Rehab-SCRM

# 2. 安装根级 husky/prettier hook（一次性）
npm install

# 3. 启动后端（端口 3030）
cd backend
npm install
node server.js

# 4. 另一个终端，启动前端（端口 5173）
cd ../frontend
npm install
npm run dev
```

打开 http://localhost:5173 。

**开发模式**：后端会自动创建种子数据（boss/ops/therapist），前端会显示快速登录按钮。

**生产模式**：首次部署前需先运行初始化脚本创建管理员账号：

```bash
cd backend
node init-admin.js  # 交互式创建第一个 owner 账号
```

> Vite dev server 已配置 `/api` → `127.0.0.1:3030` 的代理，登录页 API Base 直接填 `/api` 即可，无需写绝对地址。

### Docker 部署

开发环境（前端 80、后端 3030 暴露）：

```bash
docker compose up -d --build
```

生产环境（含 Caddy HTTPS + 自动 Let's Encrypt + 每日备份）：

```bash
# 复制并填写环境变量（至少要设置 ENCRYPTION_KEY 和 CORS_ORIGINS）
cp .env.example .env
# 生成 64 字符 hex 主密钥，用于加密 AI API Key
openssl rand -hex 32

# 修改 docker/Caddyfile 里的域名
docker compose -f docker-compose.prod.yml up -d --build
```

## API Base 配置

前端通过 `VITE_API_BASE` 决定后端地址。三种典型场景：

| 场景        | `VITE_API_BASE` | 说明                                                             |
| ----------- | --------------- | ---------------------------------------------------------------- |
| 本地开发    | `/api`          | Vite dev server 代理 `/api` → `http://127.0.0.1:3030`            |
| Docker 生产 | `/api`          | nginx / Caddy 反代 `/api/*` → `backend:3030`，前端走相对路径同源 |
| 远程后端    | 绝对地址        | 例如 `https://api.example.com`，注意配置后端 `CORS_ORIGINS`      |

默认行为：`frontend/.env.production`、`frontend/.env.development`、`frontend/.env.example` 都设为 `/api`。如需切换到绝对地址，复制 `frontend/.env.example` 为 `.env.local` 并修改即可。

登录页右上角的「API Base」字段是覆盖项，会写入 Pinia 工作区状态，登录后续请求都用它。

## 环境变量

完整模板见 `.env.example`。核心变量：

### 前端

| 变量                     | 默认         | 说明                                                              |
| ------------------------ | ------------ | ----------------------------------------------------------------- |
| `VITE_API_BASE`          | `/api`       | 后端 API 前缀。生产推荐 `/api`，走反代同源                        |
| `VITE_APP_NAME`          | `Rehab SCRM` | 应用名（标题栏 / PWA manifest）                                   |
| `VITE_ENABLE_DEMO_LOGIN` | `false`      | 是否显示快速登录按钮（开发环境设为 `true`，生产环境必须 `false`） |

### 后端

| 变量                  | 默认             | 说明                                                       |
| --------------------- | ---------------- | ---------------------------------------------------------- |
| `NODE_ENV`            | —                | 设为 `production` 禁用自动 seed                            |
| `PORT`                | `3030`           | 监听端口                                                   |
| `HOST`                | `127.0.0.1`      | 监听地址。Docker 内必须设为 `0.0.0.0`                      |
| `SESSION_TTL_HOURS`   | `24`             | Session 有效期（小时）                                     |
| `CORS_ORIGINS`        | localhost 白名单 | 逗号分隔的允许跨域来源                                     |
| `LOG_LEVEL`           | `info`           | `debug` / `info` / `warn` / `error`                        |
| `LOG_TO_FILE`         | `0`              | 是否写文件（生产推荐 `1`）                                 |
| `LOG_RETENTION_DAYS`  | `30`             | 日志保留天数                                               |
| `ENCRYPTION_KEY`      | —                | 64 字符 hex AES-256 主密钥；未设置则 AI apiKey 明文存储 ⚠️ |
| `SQLITE_DUAL_WRITE`   | `false`          | 双写模式：同时写入 JSON + SQLite，用于平滑迁移             |
| `SQLITE_PRIMARY_READ` | `false`          | 主读模式：从 SQLite 读取数据，写入双写到 JSON + SQLite     |

## 项目结构

```
Rehab-SCRM/
├── frontend/              Vite + Vue 3 + TS + Tailwind + Pinia
│   ├── src/
│   │   ├── api/           backend client + AI client（同源代理）
│   │   ├── views/         7 个页面
│   │   ├── stores/        Pinia（workspace / auth / ui）
│   │   ├── components/    UI 原件 + 布局
│   │   ├── directives/    v-permission 权限指令
│   │   ├── composables/   useDates / usePdfExport（带水印）/ useI18n
│   │   ├── locales/       中英文文案
│   │   └── pwa.ts         Service Worker 注册
│   ├── tests/e2e/         Playwright
│   └── *.test.ts          Vitest
├── backend/               Node.js 原生 HTTP
│   ├── server.js          入口 + 路由注册
│   ├── lib/               store / auth / router / logger / validators / audit / crypto / ai / sanitize / db / migrate
│   ├── tests/             Node 内置 test runner
│   ├── seed.js            种子数据
│   └── data/              workspace.json + workspace.db + 快照 + 日志 + 审计日志
├── docker/                Dockerfile + nginx.conf + Caddyfile
├── .github/workflows/     CI（lint + test + build + audit + e2e）
├── docker-compose.yml     开发部署
├── docker-compose.prod.yml 生产部署
├── .env.example           完整环境变量模板
└── README.md
```

## 从 JSON 迁移到 SQLite

系统支持三种存储模式，可通过环境变量控制平滑迁移：

### 1. JSON 模式（默认）

```bash
# 不设置任何 SQLite 环境变量，使用 JSON 文件存储
node server.js
```

### 2. 双写模式（迁移过渡期）

```bash
# 启用双写：所有写入同时写 JSON + SQLite，读取仍从 JSON
SQLITE_DUAL_WRITE=true node server.js
```

推荐用于迁移前验证，确保 SQLite 数据正确后再切到主读模式。

### 3. SQLite 主读模式（生产推荐）

```bash
# 从 SQLite 读取，写入双写到两边（保留 JSON 作备份）
SQLITE_PRIMARY_READ=true node server.js
```

### 迁移步骤

1. **备份现有数据**

   ```bash
   cp backend/data/workspace.json backend/data/workspace.json.backup
   ```

2. **执行一次性迁移**

   ```bash
   cd backend
   node lib/migrate.js
   ```

   迁移工具会：
   - 读取 `workspace.json`
   - 创建 `workspace.db` 并初始化 schema
   - 导入所有数据到 SQLite
   - 验证数据计数一致性

3. **验证迁移结果**

   ```bash
   # 启动双写模式验证
   SQLITE_DUAL_WRITE=true node server.js
   ```

   操作几个业务流程，检查日志确认无报错。

4. **切换到 SQLite 主读**

   ```bash
   # 更新 .env 或环境变量
   SQLITE_PRIMARY_READ=true node server.js
   ```

5. **（可选）禁用 JSON 双写**

   如果完全确认 SQLite 稳定，可修改 `lib/store.js` 移除 JSON 写入逻辑。

### 回滚策略

如果发现问题需要回退：

```bash
# 1. 停止服务
# 2. 恢复备份
cp backend/data/workspace.json.backup backend/data/workspace.json
# 3. 关闭 SQLite 模式
unset SQLITE_DUAL_WRITE
unset SQLITE_PRIMARY_READ
node server.js
```

### 性能对比

| 操作           | JSON 文件      | SQLite (WAL 模式) | 提升    |
| -------------- | -------------- | ----------------- | ------- |
| 读取完整工作区 | ~20ms          | ~15ms             | 25%     |
| 更新单个客户   | ~50ms (全量写) | ~5ms (事务)       | 10x     |
| 并发写入       | 不支持         | 支持              | ∞       |
| 查询筛选       | 内存全扫描     | 索引扫描          | 10-100x |

> 注：基准测试基于 100 客户 + 200 任务 + 500 活动的数据集。

## 功能概览

### 前端

- **Dashboard** — 今日任务、指标卡片、阶段漏斗、活动流、高风险客户
- **客户管理** — 列表筛选、新建、详情档案、跟进时间线、PDF 导出（带水印）、非 owner 角色手机号脱敏
- **任务中心** — 优先级看板、多选批量完成 / 顺延、自动生成下一任务
- **经营分析** — 阶段柱状图、30 天趋势线、任务完成率（按 `analytics.view` 权限）
- **用户管理** — 成员列表、改密码、新增 / 删除账号（仅 owner）
- **系统设置** — 角色权限编辑、AI 接入配置（API Key 加密存储）、门店同步、数据导入导出
- **AI 工作台** — 客户详情页内调用后端代理生成洞察 / 客户消息 / 团队动作
- **响应式** — 移动端 off-canvas 侧栏 + 表格横向滚动，375px 起可用
- **主题** — 亮 / 深 / 跟随系统
- **PWA** — Service Worker 离线缓存
- **i18n** — 中英文切换
- **a11y** — ARIA 标签、键盘导航、focus 样式
- **错误边界** — ErrorBoundary 组件级容错

### 后端

- **认证** — bcrypt 密码哈希（启动时自动迁移明文）、Session 24h 过期、登录限流（10 次 / 5 分钟 / IP）
- **加密** — AES-256-GCM 加密 AI API Key，回传时 mask 仅显示后 4 位；前端 localStorage 不持久化原始 apiKey
- **AI 代理** — `/ai/test` 与 `/customers/:id/ai/:mode` 由后端读取 / 解密 apiKey 调用 OpenAI 兼容接口，浏览器侧不再持有密钥
- **审计** — 关键操作（登录、PATCH、AI 生成、回滚等）写入 `data/audit.log`，owner 可通过 `GET /audit` 查询
- **权限** — `requirePermission` 中间件：客户 / 任务 PATCH、AI 配置、AI 生成、workspace sync / restore 都做服务端检查；前端路由 + UI 同步
- **校验** — 字段允许清单 + 枚举 + 数值范围；未知字段直接 400，避免脏数据落盘
- **脱敏** — 日志自动 mask 11 位手机号；用户响应永远不返回 password
- **性能** — 内存缓存 + dirty flag 合并写入、原子性持久化（.tmp → rename）、graceful shutdown
- **快照** — 每次 sync 自动备份，保留最近 10 份，支持回滚

## API 端点

| 方法  | 路径                    | 说明                                                   |
| ----- | ----------------------- | ------------------------------------------------------ |
| GET   | /health                 | 健康检查                                               |
| POST  | /auth/login             | 登录                                                   |
| GET   | /auth/session           | 验证会话                                               |
| POST  | /auth/logout            | 登出                                                   |
| POST  | /auth/verify-password   | 验证当前密码                                           |
| GET   | /workspace              | 获取完整工作区（password 剥离，apiKey mask）           |
| POST  | /workspace/sync         | 全量同步（需 sync.manage）                             |
| GET   | /workspace/snapshots    | 列出快照                                               |
| POST  | /workspace/restore/:id  | 回滚快照（需 sync.manage）                             |
| GET   | /customers              | 分页查询客户                                           |
| GET   | /tasks                  | 分页查询任务                                           |
| GET   | /activities             | 分页查询活动                                           |
| PATCH | /customers/:id          | 局部更新客户（需 customer_pool.manage，字段白名单）    |
| PATCH | /tasks/:id              | 局部更新任务（需 tasks.execute，字段白名单）           |
| PATCH | /workspace/meta         | 更新门店信息（字段白名单）                             |
| PATCH | /workspace/ai           | 更新 AI 配置（需 ai.manage，apiKey 自动加密）          |
| POST  | /ai/test                | AI 连接测试（需 ai.generate，密钥不离开后端）          |
| POST  | /customers/:id/ai/:mode | AI 生成（mode = insight \| memberMessage \| teamPlan） |
| GET   | /audit                  | 审计日志（owner 限定）                                 |

## 安全说明

- **密码**：仅在后端以 bcrypt 哈希存储，前端工作区模型与 localStorage 都不持久化 password；导出的 workspace JSON 也已剔除。
- **AI API Key**：后端使用 AES-256-GCM 加密存于 `workspace.json`，前端只能拿到 mask 形式（仅显示后 4 位）。AI 调用走后端代理，密钥永不进入浏览器运行时。
- **CSP**：nginx 配置 `connect-src 'self'`，前端不再向第三方 AI 域发起直连请求，无需放开 `https://api.openai.com`。
- **审计**：登录、PATCH、AI 生成 / 测试、workspace 同步 / 回滚都有审计记录；owner 可在前端 / `GET /audit` 查询。
- **限流 / CORS**：登录限流 10 次 / 5 分钟 / IP；CORS 白名单通过 `CORS_ORIGINS` 控制。
- **加密密钥管理**：`ENCRYPTION_KEY` 必须通过环境变量提供且持久化在密钥管理系统中。**未设置时 apiKey 会以明文落盘**。

## Current Limitations

- **存储**：默认使用 JSON 文件存储，已支持迁移到 SQLite（事务化 + 索引 + 并发支持）。SQLite 适合单机部署和中小规模使用，如需分布式部署或超高并发，可再迁移到 PostgreSQL。
- **冲突解决**：多设备同时编辑时仅做整库最新者胜出（last-write-wins），无字段级合并；切勿在多客户端同时长时间脱机使用。
- **AI 代理**：现已走后端代理，但仍未做 prompt 注入防护、调用频次限制、token 计费保护。生产前请加上限流和成本守门。
- **集成**：微信 / 短信 / 支付 / 排课等正式集成尚未实现。
- **康复评估**：评估量表（VAS、ROM、SOAP 病程等）尚未沉淀；当前的「问题 / 目标 / 跟进」仍是自由文本。
- **可观测**：仅有进程级日志和审计日志，没有指标 / 链路追踪 / 告警。

## Roadmap

短期（让原型变成可对外演示的版本）：

- [x] **迁移到 SQLite**（保留 JSON 导入导出兼容），事务化高频写入
  - ✅ 完成双写模式（`SQLITE_DUAL_WRITE`）
  - ✅ 完成主读模式（`SQLITE_PRIMARY_READ`）
  - ✅ 迁移工具（`lib/migrate.js`）
  - ✅ WAL 模式 + 外键约束 + 索引优化
- [ ] AI 代理加上 token 计费上限 + 调用频次限流
- [x] **用户管理走真正的后端 API**（POST /users / change-password / DELETE /users），前端不再借 sync 推送
  - ✅ 后端 API 已实现
  - ⏳ 前端 UI 待实现

中期（康复业务沉淀）：

- [ ] 康复评估模块：VAS、ROM、肌力分级、平衡 / 步态量表
- [ ] SOAP 病程记录（结构化字段，模板化）
- [ ] 训练计划库 + 患者依从度可视化
- [ ] 多设备同步冲突的字段级合并

长期（连锁化与合规）：

- [ ] 多门店 / 多机构数据隔离 + 角色继承
- [ ] 患者 PII 数据库列加密、最小必要原则
- [ ] 微信 / 短信 / 支付 / 排课正式集成
- [ ] 接入指标 / 链路 / 告警体系

## 运行测试

```bash
# 全量
npm run lint
npm test
npm run format:check

# 前端
cd frontend && npm run test:unit
cd frontend && npm run test:e2e
cd frontend && npm run build

# 后端
cd backend && npm test
```

CI 在每次 push / PR 上跑：lint → test → build → npm audit (high) → e2e。

## License

MIT
