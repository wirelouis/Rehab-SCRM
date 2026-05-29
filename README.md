# Rehab SCRM

面向康复治疗门店的客户关系管理系统。覆盖客户建档、跟进记录、任务调度、续费预警、经营分析全流程，支持门店老板 / 运营 / 治疗师三种角色协作。

工程化特性完整：单元测试 + e2e 测试、ESLint + Prettier、CI/CD、Docker 容器化部署、PWA 离线、i18n、AES-256-GCM 加密、审计日志、RBAC 权限指令、PII 脱敏。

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

打开 http://localhost:5173 ，使用预置账号登录：

| 角色     | 账号      | 密码         |
| -------- | --------- | ------------ |
| 门店老板 | boss      | boss123456   |
| 运营主管 | ops       | ops123456    |
| 治疗师   | therapist | therapist123 |

### Docker 部署

开发环境（前端 80、后端 3030 暴露）：

```bash
docker compose up -d --build
```

生产环境（含 Caddy HTTPS + 自动 Let's Encrypt + 每日备份）：

```bash
# 设置加密密钥（64 字符 hex，AES-256）
export ENCRYPTION_KEY=$(openssl rand -hex 32)

# 修改 docker/Caddyfile 里的域名
docker compose -f docker-compose.prod.yml up -d --build
```

## 项目结构

```
Rehab-SCRM/
├── frontend/              Vite + Vue 3 + TypeScript + Tailwind + Pinia
│   ├── src/
│   │   ├── views/         7 个页面（Dashboard / Customers / Detail / Tasks / Analytics / Users / Settings）
│   │   ├── stores/        Pinia 状态管理（workspace / auth / ui）
│   │   ├── components/    UI 原件 + 布局 + 通用组件 + ErrorBoundary + Skeleton
│   │   ├── directives/    v-permission 权限指令
│   │   ├── composables/   useDates / usePdfExport（带水印）/ useI18n
│   │   ├── locales/       中英文文案
│   │   ├── api/           后端 client + AI client
│   │   └── pwa.ts         Service Worker 注册
│   ├── tests/e2e/         Playwright 端到端测试
│   └── *.test.ts          Vitest 单元测试
├── backend/               Node.js 原生 HTTP 服务 + JSON 文件存储
│   ├── server.js          入口 + 路由注册
│   ├── lib/               store / auth / router / logger / validators / audit / crypto
│   ├── tests/             Node 内置 test runner 单元测试
│   ├── seed.js            种子数据
│   └── data/              workspace.json + 快照备份 + 日志 + 审计日志
├── docker/                Dockerfile + nginx.conf + Caddyfile
├── .github/workflows/     CI（lint + test + build + audit + e2e）
├── docker-compose.yml     开发部署
├── docker-compose.prod.yml 生产部署（含 Caddy + 备份）
└── README.md
```

## 功能概览

### 前端

- **Dashboard** — 今日任务、指标卡片、阶段漏斗、活动流、高风险客户
- **客户管理** — 列表筛选、新建、详情档案、跟进时间线、PDF 导出（带水印）、非 owner 角色手机号自动脱敏
- **任务中心** — 优先级看板、多选批量完成/顺延、自动生成下一任务
- **经营分析** — 阶段柱状图、30 天趋势线、任务完成率、人员权限概览（owner 限定）
- **用户管理** — 成员列表、改密码、新增/删除账号（按角色权限控制）
- **系统设置** — 角色权限编辑器、AI 接入配置（API Key 加密存储）、门店同步、数据导入导出/重置
- **AI 工作台** — 客户详情页内生成运营洞察 / 客户消息 / 团队动作（OpenAI 兼容接口）
- **响应式** — 移动端 off-canvas 侧栏 + 表格横向滚动，375px 起可用
- **主题** — 亮色（默认）/ 深色 / 跟随系统，一键切换
- **PWA** — Service Worker 离线缓存，可安装为桌面应用
- **i18n** — 中英文切换
- **a11y** — ARIA 标签、键盘导航、focus 样式、role="link" 行
- **错误边界** — ErrorBoundary 捕获组件异常，避免白屏

### 后端

- **安全** — bcrypt 密码哈希（启动时自动迁移明文）、Session 24h 过期、登录限流（10次/5分钟/IP）、CORS 白名单、输入校验
- **加密** — AES-256-GCM 加密 AI API Key，回传时自动 mask 只显示后 4 位
- **审计** — 关键操作（登录、数据同步、回滚、PATCH）写入 `data/audit.log`（JSON Lines），owner 可通过 `GET /audit` 查询
- **权限** — `requirePermission` 中间件：PATCH 客户/任务/AI 配置都需要对应 perm，owner 例外
- **脱敏** — 日志自动 mask 11 位手机号
- **性能** — 内存缓存 + dirty flag 合并写入、原子性文件持久化（.tmp → rename）、graceful shutdown
- **API** — 完整 CRUD：分页查询（customers/tasks/activities）、PATCH 局部更新、workspace 全量同步
- **快照** — 每次 sync 自动备份，保留最近 10 份，支持列出 + 回滚
- **日志** — 每条请求记录方法/路径/状态码/耗时，按日切分文件，30 天自动清理

## 技术栈

| 层       | 技术                                                |
| -------- | --------------------------------------------------- |
| 前端框架 | Vue 3 + TypeScript + Vite                           |
| 样式     | Tailwind CSS + CSS 变量设计系统                     |
| 状态     | Pinia + localStorage 持久化                         |
| 图表     | chart.js + vue-chartjs                              |
| PDF      | jsPDF + html2canvas                                 |
| PWA      | vite-plugin-pwa + Workbox                           |
| i18n     | vue-i18n                                            |
| 单元测试 | Vitest + @vue/test-utils                            |
| e2e 测试 | Playwright                                          |
| Lint     | ESLint 9 (flat config) + Prettier                   |
| Hook     | husky + lint-staged                                 |
| 后端     | Node.js 原生 HTTP（无框架）                         |
| 存储     | JSON 文件（适合门店部署，<1000 客户）               |
| 密码     | bcryptjs                                            |
| 加密     | Node.js crypto (AES-256-GCM)                        |
| 容器     | Docker + Docker Compose + nginx + Caddy             |
| CI       | GitHub Actions（lint + test + build + audit + e2e） |

## API 端点

| 方法  | 路径                                         | 说明                                          |
| ----- | -------------------------------------------- | --------------------------------------------- |
| GET   | /health                                      | 健康检查                                      |
| POST  | /auth/login                                  | 登录                                          |
| GET   | /auth/session                                | 验证会话                                      |
| POST  | /auth/logout                                 | 登出                                          |
| POST  | /auth/verify-password                        | 验证当前密码                                  |
| GET   | /workspace                                   | 获取完整工作区                                |
| POST  | /workspace/sync                              | 全量同步                                      |
| GET   | /workspace/snapshots                         | 列出快照                                      |
| POST  | /workspace/restore/:id                       | 回滚快照                                      |
| GET   | /customers?page&pageSize&search&stage&status | 分页查询客户                                  |
| GET   | /tasks?page&pageSize&filter                  | 分页查询任务                                  |
| GET   | /activities?page&pageSize                    | 分页查询活动                                  |
| PATCH | /customers/:id                               | 局部更新客户（需 customer_pool.manage）       |
| PATCH | /tasks/:id                                   | 局部更新任务（需 tasks.execute）              |
| PATCH | /workspace/meta                              | 更新门店信息                                  |
| PATCH | /workspace/ai                                | 更新 AI 配置（需 ai.manage，自动加密 apiKey） |
| GET   | /audit?page&pageSize                         | 审计日志（owner 限定）                        |

## 环境变量

### 后端

| 变量               | 默认值                        | 说明                                                      |
| ------------------ | ----------------------------- | --------------------------------------------------------- |
| PORT               | 3030                          | 监听端口                                                  |
| HOST               | 127.0.0.1                     | 监听地址                                                  |
| SESSION_TTL_HOURS  | 24                            | Session 有效期（小时）                                    |
| CORS_ORIGINS       | localhost:5173,localhost:3030 | 允许的跨域来源（逗号分隔）                                |
| LOG_LEVEL          | info                          | 日志级别（debug/info/warn/error）                         |
| LOG_TO_FILE        | 0（生产环境自动 1）           | 是否写文件                                                |
| LOG_DIR            | backend/data/logs             | 日志目录                                                  |
| LOG_RETENTION_DAYS | 30                            | 日志保留天数                                              |
| ENCRYPTION_KEY     | —                             | AES-256-GCM 密钥（64 字符 hex），未设置则 apiKey 明文存储 |

### 前端

| 变量          | 说明                                      |
| ------------- | ----------------------------------------- |
| VITE_API_BASE | 后端地址，生产置空走相对路径走 nginx 代理 |
| VITE_APP_NAME | 应用名称                                  |

## 运行测试

```bash
# 全量（前后端 lint + test）
npm run lint
npm test

# 前端单测
cd frontend && npm run test:unit

# 前端 e2e
cd frontend && npm run test:e2e

# 前端构建（含 TS 类型检查）
cd frontend && npm run build

# 后端单测
cd backend && npm test

# Prettier 格式化检查
npm run format:check
```

## CI/CD

GitHub Actions 在每次 push/PR 时跑：

1. **frontend** — `npm ci` → `npm audit --audit-level=high` → lint → test:unit → build
2. **backend** — `npm ci` → `npm audit --audit-level=high` → lint → test
3. **format** — Prettier check
4. **e2e** — Playwright（依赖 frontend job 通过）

Dependabot 每周扫描前端、后端、根目录、GitHub Actions 的依赖更新。

## License

MIT
