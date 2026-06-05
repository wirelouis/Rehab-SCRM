# Rehab-SCRM 生产上线验收清单

这份清单用于正式交付或上线前的最后检查。建议在一台干净服务器、干净 clone 或 CI runner 中执行，避免被旧工作区缓存、测试数据或 Windows 行尾噪声干扰。

根 README 是完整部署手册；这份文件只做逐项验收。

## 1. 服务器和代码

- [ ] 服务器是正式环境，不是个人办公电脑。
- [ ] Docker 和 Docker Compose 已安装，`docker --version`、`docker compose version` 能正常输出版本。
- [ ] 域名 DNS 已指向服务器公网 IP。
- [ ] 服务器防火墙或云安全组已开放 80 和 443。
- [ ] 项目代码位于通用部署目录，例如 `/opt/rehab-scrm` 或运维团队指定目录。
- [ ] 当前代码来自干净 clone 或已确认 `git diff --ignore-space-at-eol --name-only` 只包含真实改动。

## 2. 生产环境变量

- [ ] 已从 `.env.example` 复制生成 `.env`。
- [ ] `NODE_ENV=production`。
- [ ] `SITE_DOMAIN` 是真实访问域名，例如 `scrm.your-clinic.com`，没有带 `https://`、路径或本地地址。
- [ ] `ACME_EMAIL` 是真实邮箱，不是示例占位值。
- [ ] `CORS_ORIGINS` 是真实 HTTPS 访问地址，例如 `https://scrm.your-clinic.com`。
- [ ] `CORS_ORIGINS` 不包含 `localhost`、`127.0.0.1` 或 `your-domain.com`。
- [ ] `CORS_ORIGINS` 包含 `https://` + `SITE_DOMAIN`。
- [ ] `ENCRYPTION_KEY` 已替换为 `openssl rand -hex 32` 生成的 64 位 hex 字符串。
- [ ] `SESSION_TTL_HOURS` 是大于 0 的数字。
- [ ] 如服务器安装了 Node.js，可执行 `npm run check:prod-env` 并看到“生产环境检查通过”。
- [ ] 如服务器安装了 Node.js，可执行 `npm run doctor:prod` 并确认没有失败项。
- [ ] 即使服务器不安装 Node.js，CI 中的 `production-validation` 也应通过同一项检查。

## 3. 域名和 HTTPS

- [ ] `docker/Caddyfile` 保持使用 `{$SITE_DOMAIN}` 和 `{$ACME_EMAIL}`，不再手写具体域名和邮箱。
- [ ] `docker-compose.prod.yml` 已把 `.env` 注入给 Caddy。
- [ ] `docker compose --env-file .env -f docker-compose.prod.yml config` 能成功输出合成后的配置。
- [ ] Caddy 日志中没有 DNS、证书申请或端口占用错误。

## 4. 首次管理员初始化

- [ ] 初始化前确认生产数据目录是空环境或目标新环境，不是误指向旧生产数据。
- [ ] 首次执行容器内初始化前，已构建后端镜像：

```bash
docker compose -f docker-compose.prod.yml build backend
```

- [ ] 已执行交互式初始化：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node init-admin.js
```

- [ ] 门店编码由部署人员明确输入，例如 `clinic-city-001`，不是历史演示编码。
- [ ] 门店/机构名称是真实机构名称，不是项目名或样例名称。
- [ ] 第一个账号固定创建为老板/管理员 `owner`，没有让用户自由输入角色。
- [ ] 密码至少 8 个字符，并经过二次确认。
- [ ] 初始化脚本显示确认摘要，只有输入 `yes`、`y` 或 `是` 才写入数据。
- [ ] 已验证重复执行初始化脚本会拒绝覆盖已有用户。

自动化部署可使用非交互模式，但必须显式提供真实变量：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps \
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
docker compose -f docker-compose.prod.yml up -d --build
```

- [ ] `docker compose -f docker-compose.prod.yml ps` 中 `backend`、`frontend`、`caddy`、`backup` 均为运行状态。
- [ ] `backend` 健康检查通过，日志中没有生产环境空数据、数据库初始化或加密配置错误。
- [ ] 浏览器可以通过 HTTPS 域名访问系统。
- [ ] 刷新页面后登录状态仍然有效，说明 HttpOnly Cookie 会话恢复正常。

## 6. 数据目录和备份

- [ ] `data/workspace` 存在并包含 `workspace.db` 与 `workspace.json` 镜像。
- [ ] `data/logs` 存在并可写。
- [ ] `data/snapshots` 存在并可写。
- [ ] `data/backups` 存在并可写。
- [ ] `backup` 服务日志没有权限错误。
- [ ] 已执行一次手动备份演练：

```bash
npm run backup:prod
```

- [ ] 如果系统尚未初始化，`npm run backup:prod` 会失败并提示没有可备份的数据文件。
- [ ] 备份文件已经复制到服务器以外的位置。
- [ ] 恢复流程已在测试环境演练过，不直接拿生产数据做第一次恢复实验。
- [ ] 恢复前会先停服务，并使用带确认参数的脚本：

```bash
npm run restore:prod -- data/backups/rehab-scrm-YYYYMMDD-HHMMSS.tar.gz --confirm
```

## 7. 前端生产体验

- [ ] 登录页没有快速登录入口。
- [ ] 登录页没有展示任何账号、密码或演示说明。
- [ ] 首次登录使用初始化时创建的真实管理员账号。
- [ ] 用户管理可以创建运营和治疗师账号，创建后列表可见。
- [ ] 用户列表支持搜索、角色筛选和分页。
- [ ] 客户列表使用后端分页、搜索和筛选；新增客户后刷新仍可见。
- [ ] 任务列表使用后端分页和筛选；创建、完成任务后刷新仍可见。
- [ ] 设置页 AI Key 未改动时保持 masked 状态，不会把 `******abcd` 当作明文保存。
- [ ] 输入新的明文 AI Key 后，测试连接使用最新配置。
- [ ] owner 可以看到用户管理和系统设置；运营、治疗师只看到自己权限范围内的入口。

## 8. CI 和发布门禁

上线前至少跑完：

```powershell
npm.cmd run format:check
npm.cmd run lint
npm.cmd run test
npm.cmd run check:prod-env
npm.cmd run doctor:prod

cd frontend
npm.cmd run build
npm.cmd run test:e2e -- --timeout=60000 --reporter=line
```

GitHub Actions 应通过：

- [ ] Frontend lint / unit test / build。
- [ ] Backend lint / test。
- [ ] Prettier check。
- [ ] Playwright e2e。
- [ ] Production env and Docker config。

如果 CI 失败，先修 CI，不要绕过上线门禁。

## 9. 本地调试验收

本地调试仅用于开发人员排查问题，不作为正式部署方式。

- [ ] Node.js 为 20 或更高版本。
- [ ] 根目录、`backend`、`frontend` 依赖已安装。
- [ ] 后端已通过 `node init-admin.js` 创建本地管理员。
- [ ] 后端 `npm.cmd run dev` 可启动到 `http://127.0.0.1:3030`。
- [ ] 前端 `npm.cmd run dev` 可启动到 `http://localhost:5173/`。
- [ ] 本地登录页同样没有演示账号或快速登录入口。

## 10. CRLF 噪声处理

- [ ] 提交前执行：

```powershell
git diff --ignore-space-at-eol --name-only
```

- [ ] 暂存区只包含真实内容变化。
- [ ] 不把业务修复和大规模行尾归一化混在同一个提交里。
- [ ] 如果旧工作区显示大量未改文件，优先新 clone 一份干净工作区验证。
