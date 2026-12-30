# Rehab-SCRM 生产上线验收清单

这份清单用于正式交付或上线前的最后检查。建议在一台干净服务器、干净 clone 或 CI runner 中执行，避免被旧工作区缓存、测试数据或 Windows 行尾噪声干扰。

根 README 是完整部署手册；这份文件只做逐项验收。

## 1. 服务器和代码

- [ ] 服务器是正式环境，不是个人办公电脑。
- [ ] Docker 和 Docker Compose 已安装，`docker --version`、`docker compose version` 能正常输出版本。
- [ ] 域名 DNS 已指向外层反向代理所在服务器或负载均衡。
- [ ] 外层反向代理已经配置 HTTPS 证书和公网入口。
- [ ] 项目代码位于通用部署目录，例如 `/opt/rehab-scrm` 或运维团队指定目录。
- [ ] 当前代码来自干净 clone 或已确认 `git diff --ignore-space-at-eol --name-only` 只包含真实改动。

## 2. 生产环境变量

- [ ] 已从 `.env.example` 复制生成 `.env`。
- [ ] `NODE_ENV=production`。
- [ ] `APP_BIND_ADDRESS=127.0.0.1`，除非明确需要服务器 IP 或局域网直连。
- [ ] `APP_HOST_PORT` 是可用高端口，例如 `18080`。
- [ ] `APP_UID` / `APP_GID` 是部署用户的 `id -u` / `id -g`，或已确认这些 UID/GID 对 `data/*` 可写。
- [ ] `PUBLIC_ORIGIN` 是浏览器最终访问地址，例如 `https://scrm.your-clinic.com`。
- [ ] `CORS_ORIGINS` 包含 `PUBLIC_ORIGIN`，且不保留示例占位值。
- [ ] `PUBLIC_ORIGIN` 和 `CORS_ORIGINS` 都只填写 origin，不带路径、查询参数或 `#`；正式域名使用 HTTPS，本机 HTTP 试跑只使用 `localhost`、`127.0.0.1` 或 `[::1]`。
- [ ] `ENCRYPTION_KEY` 已替换为 `openssl rand -hex 32` 生成的 64 位 hex 字符串。
- [ ] `SESSION_TTL_HOURS` 是大于 0 的数字。
- [ ] `REMEMBER_SESSION_TTL_DAYS` 是大于 0 的数字，通常保留 `30`。
- [ ] `LOG_TO_FILE=1`，`LOG_LEVEL` 是 `debug`、`info`、`warn`、`error` 之一，`LOG_RETENTION_DAYS` 是大于 0 的数字。
- [ ] `BACKUP_MAX_AGE_HOURS` 是大于 0 的数字，通常保留 `48`。
- [ ] 已执行 `npm run prepare:prod`，目录创建、当前用户写入检查和 `.env` 中 `APP_UID`/`APP_GID` 对应容器用户写入检查均通过。
- [ ] 如服务器安装了 Node.js，可执行 `npm run check:prod-env` 并看到“生产环境检查通过”。
- [ ] 如服务器安装了 Node.js，可在 `prepare:prod` 后执行只读预检 `npm run doctor:prod`，并确认没有失败项。
- [ ] 即使服务器不安装 Node.js，CI 中的 `production-validation` 也应通过同一项检查。

## 3. 外层反向代理

- [ ] 外层 Nginx、Caddy、面板或负载均衡把域名转发到 `http://127.0.0.1:18080`。
- [ ] 外层反向代理传递 `Host`、`X-Forwarded-For`、`X-Forwarded-Proto`。
- [ ] 外层健康检查路径使用 `http://127.0.0.1:18080/api/ready`，不是 `/health`。
- [ ] 已确认 `/api/live` 仅表示进程存活，`/api/ready` 表示数据库、配置和初始化都已就绪，`/api/health` 只做旧探针兼容。
- [ ] `docker compose --env-file .env config --quiet` 能成功校验配置；不要在交付日志里输出完整合成配置，避免泄露环境变量。
- [ ] 反向代理日志中没有证书、上游连接或超时错误。

## 4. 首次管理员初始化

- [ ] 初始化前确认生产数据目录是空环境或目标新环境，不是误指向旧生产数据。
- [ ] 首次执行容器内初始化前，已构建后端镜像：

```bash
docker compose build backend
```

- [ ] 已执行交互式初始化：

```bash
docker compose run --rm --no-deps backend node init-admin.js
```

- [ ] 门店编码由部署人员明确输入，例如 `clinic-city-001`，不是历史演示编码。
- [ ] 门店/机构名称是真实机构名称，不是项目名或样例名称。
- [ ] 第一个账号固定创建为老板/管理员 `owner`，没有让用户自由输入角色。
- [ ] 密码至少 8 个字符，并经过二次确认。
- [ ] 初始化脚本显示确认摘要，只有输入 `yes`、`y` 或 `是` 才写入数据。
- [ ] 已验证重复执行初始化脚本会拒绝覆盖已有用户。

自动化部署可使用非交互模式，但必须显式提供真实变量：

```bash
docker compose run --rm --no-deps \
  -e INIT_ADMIN_NON_INTERACTIVE=1 \
  -e WORKSPACE_CODE=clinic-city-001 \
  -e CLINIC_NAME='某某康复中心' \
  -e INIT_ADMIN_ACCOUNT=owner \
  -e INIT_ADMIN_PASSWORD='replace-with-a-strong-password' \
  -e INIT_ADMIN_NAME='门店负责人' \
  backend node init-admin.js
```

## 5. Docker 启动和健康检查

- [ ] 已执行：

```bash
npm run deploy:prod
```

- [ ] `deploy:prod` 已完成预检、compose config quiet 校验、构建、启动、冒烟和 release 记录。
- [ ] 如果 `data/workspace` 已有生产数据，`deploy:prod` 已先完成一次预部署备份；如果是首部署空目录，脚本已明确提示跳过预部署备份。
- [ ] 已执行：

```bash
npm run status:prod
```

- [ ] `status:prod` 中 `/api/ready` 返回通过。
- [ ] `status:prod` 输出 Ready、Database、Backup、Release、Storage、DataQuality、Logs、Audit、Security 和 Recommendations 分区。
- [ ] Security 分区中 `publicOriginValid`、`corsOriginsValid`、`corsIncludesPublicOrigin` 没有异常；如果 warning/critical 出现，先修正 `.env` 的访问地址和 CORS 合同。
- [ ] Recommendations 中没有未处理的 critical 项；warning 项已有负责人和处理记录。
- [ ] Logs 分区包含 `recentErrorCount`；如大于 0，已根据脱敏摘要和服务日志完成排查。
- [ ] `status:prod` 和“复制摘要”只包含日志尾部错误摘要和审计聚合，不输出完整日志、审计 target/detail/IP/User-Agent 或客户隐私。
- [ ] `status:prod` 中 Backup 和 Release 没有显示 `invalid`；若出现，先修复损坏的 JSON 状态文件再继续验收。
- [ ] `docker compose ps` 中 `backend`、`frontend`、`backup` 均为运行状态。
- [ ] `backend` `/ready` 健康检查通过，日志中没有生产环境空数据、数据库初始化或加密配置错误。
- [ ] 浏览器可以通过 HTTPS 域名访问系统。
- [ ] 刷新页面后登录状态仍然有效，说明 HttpOnly Cookie 会话恢复正常。
- [ ] 勾选“记住此设备 30 天”后刷新和重新打开浏览器仍可恢复会话；退出登录或修改密码后该长期会话失效。

## 6. 数据目录和备份

- [ ] `data/workspace` 存在并包含 `workspace.db`、`workspace.json` 镜像和 `audit.log` 审计日志。
- [ ] `data/logs` 存在并可写。
- [ ] `data/snapshots` 存在并可写。
- [ ] `data/backups` 存在并可写。
- [ ] `backup` 服务日志没有权限错误。
- [ ] 首部署完成并初始化管理员后，`data/backups/.backup-status.json` 存在，且 `lastSuccessAt` 晚于最近一次失败。
- [ ] `data/backups/.backup-status.json` 是有效 JSON；损坏时 `/ops/status` 和 `status:prod` 会显示 `invalid`。
- [ ] `backup` 容器 healthcheck 未因 `BACKUP_MAX_AGE_HOURS` 过期而失败。
- [ ] `.dockerignore` 排除了 `data` 和 `backend/data`，避免数据库或备份进入镜像构建上下文。
- [ ] 已执行一次手动备份演练：

```bash
npm run backup:prod
```

- [ ] 如果系统尚未初始化，`npm run backup:prod` 会失败并提示没有可备份的数据文件。
- [ ] 备份日志显示 SQLite 数据库通过原生 backup API 生成了一致性副本。
- [ ] 备份状态文件记录了备份包路径、成功时间、脱敏失败摘要和 `sqliteBackupUsed`。
- [ ] 备份包包含 `workspace/` 数据；只有 `snapshots/` 的异常包会被备份和恢复脚本拒绝。
- [ ] 备份文件已经复制到服务器以外的位置。
- [ ] 恢复流程已在测试环境演练过，不直接拿生产数据做第一次恢复实验。
- [ ] 恢复脚本会拒绝绝对路径、`..` 和 `workspace/`、`snapshots/` 以外的 tar 条目。
- [ ] 恢复脚本会在解压前拒绝 symlink、hardlink、FIFO、设备文件等非普通文件/目录 tar 条目，并在解压后复查 staging 树。
- [ ] 恢复脚本会在 staging 中执行 SQLite `PRAGMA integrity_check`，通过后才替换数据目录。
- [ ] 恢复替换阶段失败时，脚本会尝试从 `data/pre-restore-*` 安全副本回滚当前 `workspace` 和 `snapshots`。
- [ ] 即使备份包没有 `snapshots/`，恢复后标准 `data/workspace` 和 `data/snapshots` 目录仍然存在。
- [ ] 如果用 root 执行恢复，恢复脚本会按 `.env` 中的 `APP_UID`/`APP_GID` 调整 `workspace` 和 `snapshots` 归属；恢复后 backend 容器能写入 SQLite 和审计日志。
- [ ] 恢复前会先停服务，并使用带确认参数的脚本：

```bash
npm run restore:prod -- data/backups/rehab-scrm-YYYYMMDD-HHMMSS.tar.gz --confirm
```

## 7. 前端生产体验

- [ ] 登录页没有快速登录入口。
- [ ] 登录页没有展示任何账号、密码或演示说明。
- [ ] 登录页“记住此设备 30 天”只延长 HttpOnly Cookie 会话；前端不把密码写入 localStorage/sessionStorage。
- [ ] 生产登录页不展示 `API Base` 或门店编码调试字段；这些字段只在开发模式或显式调试开关下显示。
- [ ] 首次登录使用初始化时创建的真实管理员账号。
- [ ] 用户管理可以创建运营和治疗师账号，创建后列表可见。
- [ ] 用户列表支持搜索、角色筛选和分页。
- [ ] 客户列表使用后端分页、搜索和筛选；新增客户后刷新仍可见。
- [ ] 任务列表使用后端分页和筛选；创建、完成任务后刷新仍可见。
- [ ] 设置页 AI Key 未改动时保持 masked 状态，不会把 `******abcd` 当作明文保存。
- [ ] 输入新的明文 AI Key 后，测试连接使用最新配置。
- [ ] owner 可以看到用户管理和系统设置；被授予 `用户管理` 的非 owner 可以看到用户管理；其他运营、治疗师只看到自己权限范围内的入口。
- [ ] owner 可以在“系统设置 → 部署与运维”看到服务就绪、数据库 quick_check、备份新鲜度、磁盘空间、release、安全配置、数据质量、错误摘要和审计摘要。
- [ ] 数据质量检查没有孤儿任务、缺失负责人、治疗师引用异常、任务指派异常、活动引用异常、未知权限角色、高风险权限漂移或损坏 JSON 字段。
- [ ] 数据质量检查已提示 owner 账号数量、账号登录可观测性、密码存储形态、AI 配置完整性、AI Key 加密状态、业务数据容量和基础配置确认状态。
- [ ] 如果启用了 AI，DataQuality 没有提示明文 AI Key；生产环境已配置有效 `ENCRYPTION_KEY`。
- [ ] 审计摘要中 `malformedCount` 为 0；如不为 0，先检查审计日志写入完整性、备份恢复过程或磁盘异常。
- [ ] owner 的“复制摘要”和审计过滤结果均为脱敏输出，不包含客户手机号、AI Key、审计 target/detail/IP、完整日志行或敏感配置值；`ops.view` 非 owner 的复制摘要不包含 Audit 分区。
- [ ] 生产环境 500 响应不返回内部路径、SQL、上游错误或 token 细节。
- [ ] 如需运营管理员协助运维，已在角色权限中授予 `查看运维状态`；未授权角色无法访问 `/ops/status`。
- [ ] 如需运营管理员协助账号维护，已单独授予 `用户管理`；不要通过共享 owner 账号完成交接。
- [ ] owner 可以看到最近审计摘要、动作/结果分布和脱敏审计过滤结果，非 owner 不展示审计记录，拥有 `ops.view` 的非 owner 也不能访问 `/audit`，`/ops/status` 也只返回隐藏审计占位。
- [ ] 失败登录会写入 `login.fail` 审计事件；审计查询结果不展示尝试账号、密码、IP、User-Agent 或 detail。
- [ ] 旧版全量同步按钮和备份连接配置仅 owner 可见；非 owner 即使拥有 `sync.manage`，也不通过 `/workspace/sync` 做日常备份。

## 8. CI 和发布门禁

上线前至少跑完：

```bash
npm run format:check
npm run lint
npm run test
npm run check:prod-env
npm run prepare:prod
npm run doctor:prod
npm run build:frontend

cd frontend
npm run test:e2e -- --timeout=60000 --reporter=line
```

GitHub Actions 应通过：

- [ ] Frontend lint / unit test / build。
- [ ] Backend lint / test。
- [ ] Prettier check。
- [ ] Playwright e2e。
- [ ] Production Docker smoke：包含 `doctor:prod`、`docker compose build`、非交互初始化管理员、`docker compose up -d`、`npm run smoke:prod` 和 `docker compose down -v`。
- [ ] `npm run smoke:prod` 在提供 `SMOKE_ACCOUNT`/`SMOKE_PASSWORD` 时会验证登录 Cookie 和 `/api/auth/session`。

如果 CI 失败，先修 CI，不要绕过上线门禁。

## 9. 本地调试验收

本地调试仅用于开发人员排查问题，不作为正式部署方式。

- [ ] Node.js 为 22 或更高版本（推荐与 `.nvmrc` 一致的 Node.js 24）。
- [ ] 根目录、`backend`、`frontend` 依赖已安装。
- [ ] 后端已通过 `node init-admin.js` 创建本地管理员。
- [ ] 后端 `npm run dev` 可启动到 `http://127.0.0.1:3030`。
- [ ] 前端 `npm run dev` 可启动到 `http://localhost:5173/`。
- [ ] 本地登录页同样没有演示账号或快速登录入口。

## 10. CRLF 噪声处理

- [ ] 提交前执行：

```powershell
git diff --ignore-space-at-eol --name-only
```

- [ ] 暂存区只包含真实内容变化。
- [ ] 不把业务修复和大规模行尾归一化混在同一个提交里。
- [ ] 如果旧工作区显示大量未改文件，优先新 clone 一份干净工作区验证。
