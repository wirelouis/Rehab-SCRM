# Rehab-SCRM 生产上线验收清单

这份清单用于正式上线前最后一轮验收。建议在干净 clone、新目录或 CI runner 中执行，避免被本地旧工作区缓存和行尾噪声干扰。

## 1. 干净本地启动

- 确认 Node 版本：`node -v` 应为 Node 20 或更高版本；CI 和 Docker 固定使用 Node 20。
- 在新目录安装依赖：

```powershell
npm.cmd install
cd frontend
npm.cmd install
cd ..\backend
npm.cmd install
```

- 准备 `.env`：从 `.env.example` 复制，并替换 `ENCRYPTION_KEY`、`CORS_ORIGINS`。
- 初始化管理员：

```powershell
cd backend
node init-admin.js
```

- 非交互初始化可用于自动化验收：

```powershell
$env:INIT_ADMIN_NON_INTERACTIVE="1"
$env:WORKSPACE_CODE="rehab-prod-001"
$env:INIT_ADMIN_ACCOUNT="owner"
$env:INIT_ADMIN_PASSWORD="replace-with-strong-password"
$env:INIT_ADMIN_NAME="门店管理员"
node init-admin.js
```

- 分别启动后端和前端，登录后验证：创建用户、创建客户、创建任务、完成任务。

## 2. Docker 生产验证

- 使用真实 `.env` 做环境检查：

```bash
npm run check:prod-env
```

- 在安装 Docker 的机器上验证 compose：

```bash
docker compose --env-file .env -f docker-compose.prod.yml config
```

- 首次生产初始化：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node init-admin.js
```

- 启动并检查健康状态：

```bash
docker compose -f docker-compose.prod.yml up -d --build
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs -f backend
```

- 确认目录存在并可写：`data/workspace`、`data/logs`、`data/snapshots`、`data/backups`。
- 确认 `backup` 服务能在 `data/backups` 中写入压缩包；手动备份命令见根 README。

## 3. 前端生产体验

- 登录页不显示快速登录、演示账号、账号密码提示。
- 登录后刷新页面仍能通过 HttpOnly Cookie 恢复会话。
- 用户管理支持搜索、角色筛选、分页；创建用户后列表可见。
- 客户管理支持服务端搜索、筛选、分页；新增客户后列表可见。
- 任务中心支持服务端筛选、分页；完成任务失败时不能静默落到本地模式。
- 设置页保存 AI 配置时，未改动的 masked key 不能作为明文 key 保存；输入新明文 key 后，测试连接使用新配置。
- owner 可以访问用户和设置；operations、therapist 只能看到自己权限范围内的入口和数据。

## 4. CRLF 噪声处理

- 仓库通过 `.gitattributes` 固定文本文件使用 LF，Windows 脚本保留 CRLF。
- 如果旧工作区出现大量“内容未改但 Git 显示 modified”的文件，先运行：

```powershell
git diff --ignore-space-at-eol --name-only
```

- 如果该命令为空，说明剩余多半是行尾噪声。最安全做法是新 clone 后继续工作。
- 若必须在原工作区修复，先提交或备份真实改动，再执行：

```powershell
git add --renormalize .
git diff --cached --check
```

- 确认暂存区只包含预期的行尾归一化后，再单独提交。不要把业务修复和大规模 renormalize 混在同一个提交里。

## 5. CI 与发布前命令

上线前至少跑完：

```powershell
npm.cmd run format:check
npm.cmd run lint
npm.cmd run test
npm.cmd run check:prod-env

cd frontend
npm.cmd run build
npm.cmd run test:e2e

cd ..\backend
npm.cmd test
```

GitHub Actions 会额外执行生产环境变量检查和 `docker compose config`。如果 CI 失败，先修 CI，不要绕过发布。
