# Rehab-SCRM 后端开发说明

后端负责认证、权限、客户、任务、用户管理、设置保存和 AI 代理。正式生产部署请先阅读项目根目录的 `README.md`，那里以 Docker Compose 为主线；本文只说明后端本地开发、初始化脚本和接口维护。

## 本地启动

在后端目录运行：

```powershell
npm.cmd run dev
```

默认地址：

```text
http://127.0.0.1:3030
```

也可以在项目根目录运行：

```powershell
.\backend\start-server.ps1
```

## 初始化管理员

生产环境首次部署请优先使用根 README 中的 Docker 命令。本地开发或排障时，可以在后端目录运行：

```powershell
node init-admin.js
```

该脚本会创建第一个 `owner` 管理员账号。默认 seed 不再包含客户、任务、随访、活动、手机号或患者演示数据。
如果当前只有空的 `workspace.json` 或空 SQLite 库，脚本会直接补齐第一个管理员；如果已经存在用户，脚本会拒绝覆盖。

自动化部署可以设置 `INIT_ADMIN_NON_INTERACTIVE=1`，并提供 `WORKSPACE_CODE`、`CLINIC_NAME`、`INIT_ADMIN_ACCOUNT`、`INIT_ADMIN_PASSWORD`、`INIT_ADMIN_NAME` 等环境变量后运行同一个脚本。查看完整说明：

```powershell
node init-admin.js --help
```

## 核心接口

- `GET /live`：进程存活检查
- `GET /ready`：数据库、关键配置和首次初始化 readiness 检查
- `GET /health`：兼容旧探针的轻量健康检查，不返回 workspace 详情
- `GET /ops/status`：部署与运维状态，仅 owner 或 `ops.view` 可访问；响应包含 `dataQuality`，用于检查 owner 数量、账号登录可观测性、密码存储形态、孤儿任务、客户负责人、治疗师引用、任务指派、活动引用、权限风险、AI/onboarding 配置、AI Key 加密状态、JSON 字段、业务数据容量以及日志/审计容量风险；`security` 会检查生产模式、加密密钥、日志落盘、绑定地址、`PUBLIC_ORIGIN`、`CORS_ORIGINS` 和 HTTPS/本机试跑口径，但不回显具体 origin 或密钥值；日志只返回尾部错误摘要，脱敏 `audit` 摘要仅 owner 可见并使用流式聚合，`ops.view` 非 owner 会收到隐藏审计占位
- `GET /audit`：审计日志，仅 owner 可访问；支持 `action`、`userId`、`result`、`from`、`to`、`page`、`pageSize` 查询参数，默认按时间倒序分页；`page` 最高 1000，`pageSize` 最高 100，避免异常查询拖高内存；响应条目只返回 `timestamp`、`userId`、`action`、`result`，不返回 target、IP、User-Agent 或 detail
- `POST /auth/login`：登录并下发 HttpOnly Cookie
- `GET /auth/session`：通过 Cookie 校验会话
- `POST /auth/logout`：退出登录
- `GET /users`：用户列表
- `POST /users`：创建用户
- `GET /customers`：客户列表，支持分页、搜索和筛选
- `GET /tasks`：任务列表，支持分页、搜索和筛选
- `GET /workspace/meta`：读取门店信息
- `GET /workspace/ai`：读取 AI 配置，API Key 只返回掩码
- `GET /workspace/permissions`：读取权限矩阵
- `PATCH /workspace/meta`：保存门店信息
- `PATCH /workspace/ai`：保存 AI 配置
- `PATCH /workspace/permissions`：保存权限矩阵
- `GET /workspace`：兼容旧版全量读取，仅限 owner，用于迁移或应急排障
- `GET /workspace/snapshots`：兼容旧版快照列表，仅限 owner 或 `sync.manage`
- `POST /workspace/restore/:id`：兼容旧版快照恢复，会覆盖工作区，仅限 owner
- `POST /workspace/sync`：兼容旧版全量同步，会覆盖全工作区，仅限 owner

生产环境未捕获异常统一返回通用 500 消息，内部路径、SQL、上游错误和 token 细节只进入后端日志，不随 HTTP 响应返回。

## 数据存储

默认数据文件：

```text
backend/data/workspace.db
backend/data/workspace.json
backend/data/audit.log
```

SQLite 是主数据源，JSON 是镜像和导入导出兼容用途，`audit.log` 记录审计事件。`backend/data/*` 已被 `.gitignore` 忽略，避免敏感业务数据进入仓库。Docker Compose 生产部署会把宿主机 `data/workspace` 挂载到容器内 `/app/data`。

可通过环境变量覆盖：

| 变量                        | 说明                     |
| --------------------------- | ------------------------ |
| `DATA_DIR`                  | 数据目录                 |
| `DB_FILE`                   | SQLite 文件路径          |
| `PORT`                      | 服务端口                 |
| `HOST`                      | 监听地址                 |
| `NODE_ENV`                  | 运行环境                 |
| `SESSION_TTL_HOURS`         | 会话有效期               |
| `REMEMBER_SESSION_TTL_DAYS` | “记住此设备”会话有效天数 |
| `CORS_ORIGINS`              | 允许跨域来源             |
| `ENCRYPTION_KEY`            | AI API Key 加密主密钥    |

## 测试

```powershell
npm.cmd test
npm.cmd run lint
```

集成测试会使用临时 `DATA_DIR` / `DB_FILE`，不会污染本地业务数据。
