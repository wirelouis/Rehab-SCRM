# Rehab-SCRM

Rehab-SCRM 是一个面向康复门店的客户关系与任务协作系统，包含 Vue 前端、Node.js 后端和 SQLite 数据库。项目默认不内置演示账号、客户、任务、患者信息或手机号样例数据；首次使用必须初始化真实管理员账号。

## 运行环境

推荐版本：

| 组件           | 版本               |
| -------------- | ------------------ |
| Node.js        | 20 LTS             |
| npm            | 随 Node.js 20 安装 |
| Docker         | 生产部署推荐       |
| Docker Compose | 生产部署推荐       |

仓库提供 `.nvmrc` 和 `.node-version`，CI 与 Docker 镜像均使用 Node 20。若本机装了 `nvm`、`fnm` 或 Volta，请先切到 Node 20 再安装依赖。

Windows PowerShell 如果拦截 `npm.ps1`，请使用 `npm.cmd`。

## 首次本地启动

1. 安装依赖：

```powershell
cd D:\download\Rehab-SCRM
npm.cmd install

cd frontend
npm.cmd install

cd ..\backend
npm.cmd install
```

2. 准备本地环境变量：

```powershell
cd D:\download\Rehab-SCRM
Copy-Item .env.example .env
```

本地开发可以保留 `VITE_API_BASE=/api`。如果需要保存 AI Key，请把 `.env` 里的 `ENCRYPTION_KEY` 改成 64 位 hex 字符串：

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

3. 初始化第一个管理员：

```powershell
cd D:\download\Rehab-SCRM\backend
npm.cmd install
node init-admin.js
```

4. 启动后端：

```powershell
cd D:\download\Rehab-SCRM\backend
npm.cmd run dev
```

5. 另开一个终端启动前端：

```powershell
cd D:\download\Rehab-SCRM\frontend
npm.cmd run dev
```

打开：

```text
http://localhost:5173/
```

前端开发服务器会把 `/api` 代理到 `http://127.0.0.1:3030`。

## 生产 Docker 部署

1. 准备环境变量：

```bash
cp .env.example .env
```

必须修改：

| 变量                | 说明                                              |
| ------------------- | ------------------------------------------------- |
| `CORS_ORIGINS`      | 改成真实访问域名，例如 `https://scrm.example.com` |
| `ENCRYPTION_KEY`    | 64 位 hex 字符串，用于加密 AI API Key             |
| `SESSION_TTL_HOURS` | 会话有效期，默认 24 小时                          |

生成 `ENCRYPTION_KEY`：

```bash
openssl rand -hex 32
```

没有 `openssl` 时可以用：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

2. 配置域名和证书：

编辑 `docker/Caddyfile`，把 `:443` 改成真实域名，例如：

```text
scrm.example.com {
```

如果需要 ACME 通知邮箱，取消文件顶部 `email` 注释并填写真实邮箱。

3. 初始化管理员：

生产空数据不能直接启动服务，必须先在容器内创建第一个 owner：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node init-admin.js
```

自动化部署也可以使用非交互模式：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps \
  -e INIT_ADMIN_NON_INTERACTIVE=1 \
  -e WORKSPACE_CODE=rehab-prod-001 \
  -e INIT_ADMIN_ACCOUNT=owner \
  -e INIT_ADMIN_PASSWORD='replace-with-strong-password' \
  -e INIT_ADMIN_NAME='门店管理员' \
  backend node init-admin.js
```

4. 启动服务：

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

5. 查看状态：

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f backend
```

## 生产数据目录

`docker-compose.prod.yml` 默认把数据写到项目目录下：

| 宿主机目录         | 容器目录              | 内容              |
| ------------------ | --------------------- | ----------------- |
| `./data/workspace` | `/app/data`           | SQLite、JSON 镜像 |
| `./data/logs`      | `/app/data/logs`      | 后端日志          |
| `./data/snapshots` | `/app/data/snapshots` | 应用快照          |
| `./data/backups`   | `/backups`            | 每日压缩备份      |

这些目录不要提交到 Git。

## 备份与恢复

生产 compose 内置 `backup` 服务，每天把 `workspace` 和 `snapshots` 打包到 `./data/backups`，默认保留 7 天。

手动备份：

```bash
tar -czf rehab-scrm-manual-backup.tar.gz -C data workspace snapshots
```

恢复前请先停服务并备份当前数据：

```bash
docker compose -f docker-compose.prod.yml down
tar -xzf rehab-scrm-manual-backup.tar.gz -C data
docker compose -f docker-compose.prod.yml up -d
```

## 常用命令

根目录：

```powershell
npm.cmd run lint
npm.cmd run test
npm.cmd run check:prod-env
npm.cmd run format:check
```

前端：

```powershell
cd frontend
npm.cmd run test:unit
npm.cmd run lint
npm.cmd run build
```

后端：

```powershell
cd backend
npm.cmd test
npm.cmd run lint
```

## 安全和权限约定

- 登录响应只设置 HttpOnly Cookie，不返回 token。
- 前端不保存密码、token 或明文 AI Key。
- AI Key 由后端加密保存；生产环境缺少有效 `ENCRYPTION_KEY` 时不能保存 AI Key。
- 旧版 `GET /workspace` 和 `POST /workspace/sync` 仅保留给 owner 或具备 `sync.manage` 的迁移场景使用。
- 普通前端启动使用 `/auth/session`、`/workspace/meta`、`/workspace/ai`、`/workspace/permissions`、`/customers`、`/tasks`、`/activities` 等细粒度接口。
- 生产 CORS 不默认允许 localhost，必须在 `.env` 的 `CORS_ORIGINS` 写真实域名。
- 不要提交 `.env`、`backend/data`、`data`、日志、快照或备份文件。

## 上线前验收

上线前建议按 [生产上线验收清单](docs/production-checklist.md) 逐项检查。至少需要完成：

- 在干净 clone 或新目录中完成依赖安装、管理员初始化、本地前后端启动和核心业务流。
- 使用真实 `.env` 运行 `npm.cmd run check:prod-env`。
- 在有 Docker 的机器上运行 `docker compose --env-file .env -f docker-compose.prod.yml config`，再完成首次初始化、`up -d --build`、健康检查和备份目录检查。
- 确认登录页没有演示账号入口，AI Key masked 值不会被当成新密钥保存，用户/客户/任务分页筛选和角色权限表现符合预期。

## npm registry 策略

项目级 `.npmrc` 默认使用 npm 官方源，便于 CI 和海外服务器稳定安装。国内网络较慢时，可以在本机临时切换 registry，但提交前请不要把个人 registry 配置写入仓库。

## 常见问题

### 生产容器启动后 backend 退出

常见原因是还没有初始化管理员。先运行：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node init-admin.js
```

### 登录后提示未连接后端

检查：

- 后端是否启动。
- 前端 `VITE_API_BASE` 是否为 `/api`。
- 反向代理是否把 `/api` 转发到 backend。
- `CORS_ORIGINS` 是否包含真实访问域名。

### 保存 AI Key 失败

生产环境必须配置 64 位 hex `ENCRYPTION_KEY`。修改 `.env` 后重启后端：

```bash
docker compose -f docker-compose.prod.yml restart backend
```

### Git 显示大量未修改文件

仓库已通过 `.gitattributes` 固定文本行尾为 LF。旧工作区如果已经出现行尾噪音，先确认没有真实改动，再重新检出或重新克隆会更干净。
