# Rehab-SCRM

Rehab-SCRM 是面向康复门店、康复治疗诊所和小型连锁机构的客户关系与任务协作系统。它把客户建档、跟进记录、治疗师任务、续费提醒、权限管理和 AI 辅助配置放在同一个后台里，方便老板、运营和治疗师协同工作。

系统默认不内置任何演示账号、演示密码、客户资料、患者信息、手机号或任务数据。第一次部署必须创建你自己的真实管理员账号。

## 推荐部署方式

正式使用请优先采用 Docker Compose 部署。这样前端、后端、数据库文件、HTTPS 反向代理和备份服务都由同一套配置管理，后续更新也更稳定。

本地 Windows 或 macOS 启动只建议用于开发、调试或试运行，放在本文后面的“本地调试”部分。

## 你需要准备什么

| 准备项                   | 用途                             | 建议                                                    |
| ------------------------ | -------------------------------- | ------------------------------------------------------- |
| 一台 Linux 服务器        | 运行系统服务                     | Ubuntu、Debian、Rocky Linux 等常见发行版均可            |
| 域名                     | 让门店人员通过浏览器访问系统     | 例如 `scrm.your-clinic.com`，并把 DNS 指向服务器公网 IP |
| Docker 与 Docker Compose | 启动前端、后端、Caddy 和备份服务 | 建议使用 Docker 官方安装方式                            |
| Git                      | 获取项目代码                     | 服务器上执行 `git clone`                                |
| 一份安全密码             | 创建第一个老板/管理员账号        | 不要使用门店电话、生日或简单连续数字                    |

Node.js 20 只在本地调试或运行辅助检查脚本时需要。生产容器里已经使用 Node 20 镜像。

## 生产部署总览

下面的命令都在服务器上执行。示例假设项目放在 `/opt/rehab-scrm`，你可以换成自己的目录。

完整流程是：

1. 获取代码。
2. 填写生产环境变量。
3. 配置域名和 HTTPS。
4. 创建第一个管理员。
5. 启动服务。
6. 登录并完成基础配置。

## 1. 获取代码

在服务器上选择一个存放项目的目录：

```bash
cd /opt
git clone https://github.com/wirelouis/Rehab-SCRM.git rehab-scrm
cd rehab-scrm
```

成功后，你应该能看到 `docker-compose.prod.yml`、`docker/`、`backend/`、`frontend/` 等文件和目录。

如果提示 `git: command not found`，说明服务器还没有安装 Git，请先通过系统包管理器安装，例如 Ubuntu/Debian 使用：

```bash
sudo apt update
sudo apt install -y git
```

## 2. 填写生产环境变量

复制环境变量模板：

```bash
cp .env.example .env
```

打开 `.env`，至少修改这些内容：

| 变量                | 必须怎么填                                               | 为什么重要                     |
| ------------------- | -------------------------------------------------------- | ------------------------------ |
| `SITE_DOMAIN`       | 只填域名，例如 `scrm.your-clinic.com`，不要带 `https://` | Caddy 用它自动申请 HTTPS 证书  |
| `ACME_EMAIL`        | 填机构负责人或运维邮箱                                   | 接收 Let's Encrypt 证书通知    |
| `CORS_ORIGINS`      | 填你的正式访问地址，例如 `https://scrm.your-clinic.com`  | 后端只允许这个来源的浏览器访问 |
| `ENCRYPTION_KEY`    | 填 64 位 hex 字符串                                      | 用于加密保存 AI API Key        |
| `SESSION_TTL_HOURS` | 通常保留 `24`                                            | 控制登录有效期                 |

生成 `ENCRYPTION_KEY`：

```bash
openssl rand -hex 32
```

如果服务器没有 `openssl`，也可以临时使用 Node.js 生成：

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

如果服务器已经安装 Node.js，可以运行生产环境检查：

```bash
npm run check:prod-env
```

成功时会看到“生产环境检查通过”。如果提示 `your-domain.com`、`ENCRYPTION_KEY` 占位值或 localhost，请回到 `.env` 按提示修改。

更完整的生产预检可以运行：

```bash
npm run doctor:prod
```

它会检查 `.env`、域名、CORS、Caddy 环境变量、数据目录、备份目录、Node 版本以及 Docker Compose 配置。失败信息会尽量说明“哪里错了”和“应该怎么改”。

这一步是推荐检查项，不是 Docker 启动前置条件。只安装 Docker 的生产服务器也可以继续后续步骤；GitHub Actions 会在发布前执行同一项检查。

## 3. 配置域名和 HTTPS

项目使用 Caddy 自动申请 HTTPS 证书。正式部署时不要直接修改 `docker/Caddyfile`，只需要在 `.env` 中填写：

```dotenv
SITE_DOMAIN=scrm.your-clinic.com
ACME_EMAIL=admin@your-clinic.com
```

保存后，确认域名 DNS 已经指向这台服务器。否则 Caddy 无法申请证书，浏览器也无法访问。

启动前可以先验证 Docker Compose 配置：

```bash
docker compose --env-file .env -f docker-compose.prod.yml config
```

如果命令能输出完整配置且没有报错，说明 compose 文件、环境变量文件和基础语法都能被 Docker 识别。

## 4. 创建第一个管理员

生产环境空数据不能直接启动。你必须先创建第一个“老板/管理员（owner）”账号。这个账号拥有用户管理、权限配置、系统设置等最高权限。

第一次部署时，先构建后端镜像：

```bash
docker compose -f docker-compose.prod.yml build backend
```

交互式初始化：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node init-admin.js
```

脚本会依次询问：

- 门店编码：用于区分不同门店或工作区。建议格式如 `clinic-shanghai-001`。
- 门店/机构正式名称：填写诊所或门店对外使用的真实名称。
- 分店名称：没有分店可以留空。
- 管理员登录账号：至少 3 个字符。
- 管理员密码：至少 8 个字符，这是基础安全要求；需要输入两次确认。
- 管理员姓名：可选。

最后会显示确认摘要。输入 `yes` 才会写入数据；输入其他内容会取消，不会创建账号。

自动化部署可以使用非交互模式：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps \
  -e INIT_ADMIN_NON_INTERACTIVE=1 \
  -e WORKSPACE_CODE=clinic-shanghai-001 \
  -e CLINIC_NAME='某某康复中心' \
  -e INIT_ADMIN_ACCOUNT=owner \
  -e INIT_ADMIN_PASSWORD='replace-with-a-strong-password' \
  -e INIT_ADMIN_NAME='门店负责人' \
  backend node init-admin.js
```

如果脚本提示“已经存在用户”，说明系统已经初始化过。不要直接删除数据目录，先确认备份策略。

## 5. 启动服务

执行：

```bash
docker compose -f docker-compose.prod.yml up -d --build
```

成功后查看服务状态：

```bash
docker compose -f docker-compose.prod.yml ps
```

你应该看到 `frontend`、`backend`、`caddy`、`backup` 都处于运行状态。`backend` 健康检查通过后，前端才会对外服务。

如果某个服务反复重启，先看日志：

```bash
docker compose -f docker-compose.prod.yml logs -f backend
docker compose -f docker-compose.prod.yml logs -f caddy
```

## 6. 首次登录

在浏览器访问你的域名：

```text
https://scrm.your-clinic.com
```

使用刚才创建的管理员账号和密码登录。登录页不会显示快速登录、演示账号或密码提示。

第一次登录后，工作台会显示“基础配置向导”。建议按向导顺序完成：

1. 确认机构信息：检查机构名称、分店名称和门店编码是否真实。
2. 创建团队账号：至少创建一个运营或治疗师账号，不要多人共用管理员账号。
3. 确认角色权限：在“系统设置”里查看老板/管理员、运营、治疗师三类角色的权限，并点击“确认角色权限已检查”。
4. 创建第一个真实客户：用真实业务资料开始客户档案管理。
5. 创建第一条任务：为客户安排客户跟进、客户回访或治疗记录复盘。
6. 完成基础配置：前面几步完成后，回到工作台点击“完成基础配置”，向导会自动收起。

用户创建时，“角色”决定系统权限；“岗位/称呼”只用于列表展示，不影响权限。密码至少 8 位，系统内可以生成临时密码，创建后请安全告知员工，并提醒对方首次登录后修改。

## 7. 数据目录、备份和恢复

生产数据默认保存在项目目录下的 `data/` 中：

| 宿主机目录         | 容器目录              | 内容                      |
| ------------------ | --------------------- | ------------------------- |
| `./data/workspace` | `/app/data`           | SQLite 数据库和 JSON 镜像 |
| `./data/logs`      | `/app/data/logs`      | 后端日志                  |
| `./data/snapshots` | `/app/data/snapshots` | 应用快照                  |
| `./data/backups`   | `/backups`            | 每日压缩备份              |

`backup` 服务会每天把 `workspace` 和 `snapshots` 打包到 `data/backups`，默认保留 7 天。

手动备份：

```bash
npm run backup:prod
```

脚本会把 `data/workspace` 和 `data/snapshots` 打包到 `data/backups`，并提示备份文件路径。重要备份请同步到服务器以外的位置。

如果系统尚未初始化、数据目录里没有任何内容，脚本会直接失败，避免生成看似成功但没有实际数据的空备份。

恢复前请先停服务：

```bash
docker compose -f docker-compose.prod.yml down
```

然后执行恢复。恢复脚本必须追加 `--confirm`，并会先把当前 `workspace` 和 `snapshots` 复制到 `data/pre-restore-时间戳`：

```bash
npm run restore:prod -- data/backups/rehab-scrm-20260605-120000.tar.gz --confirm
```

恢复后重新启动：

```bash
docker compose -f docker-compose.prod.yml up -d
```

## 8. 更新系统

更新前先备份：

```bash
npm run backup:prod
```

拉取新代码并重建：

```bash
git pull
npm run doctor:prod
docker compose -f docker-compose.prod.yml up -d --build
```

更新后检查：

```bash
docker compose -f docker-compose.prod.yml ps
docker compose -f docker-compose.prod.yml logs --tail=100 backend
```

## 部署完成检查清单

- [ ] 域名已经解析到服务器公网 IP。
- [ ] `.env` 中 `SITE_DOMAIN` 是真实域名，且不带 `https://`。
- [ ] `.env` 中 `ACME_EMAIL` 是真实邮箱。
- [ ] `.env` 中 `CORS_ORIGINS` 是真实 HTTPS 域名。
- [ ] `.env` 中 `ENCRYPTION_KEY` 已替换为 64 位 hex 字符串。
- [ ] `npm run doctor:prod` 没有失败项。
- [ ] `docker compose -f docker-compose.prod.yml run --rm --no-deps backend node init-admin.js` 已成功创建第一个管理员。
- [ ] `docker compose -f docker-compose.prod.yml ps` 中服务都在运行。
- [ ] 浏览器可以访问 HTTPS 地址。
- [ ] 管理员可以登录，刷新页面后会话仍有效。
- [ ] 登录页没有快速登录、演示账号或密码提示。
- [ ] 工作台“基础配置向导”可见，并能按步骤进入对应页面。
- [ ] 已在“系统设置”点击“确认角色权限已检查”。
- [ ] 可以创建用户、客户和任务。
- [ ] `data/backups` 目录存在，备份服务没有报错。

## 本地调试

本地调试适合开发人员排查问题，不建议作为正式部署方式。

### 通用步骤

进入项目目录后安装依赖：

```bash
npm install
cd frontend
npm install
cd ../backend
npm install
```

复制环境变量：

```bash
cd ..
cp .env.example .env
```

初始化管理员：

```bash
cd backend
node init-admin.js
```

启动后端：

```bash
npm run dev
```

另开一个终端启动前端：

```bash
cd frontend
npm run dev
```

浏览器打开：

```text
http://localhost:5173/
```

### Windows PowerShell 提示

如果 PowerShell 拦截 `npm.ps1`，把命令里的 `npm` 换成 `npm.cmd`：

```powershell
npm.cmd install
npm.cmd run dev
```

不要把当前电脑上的绝对路径写入文档或配置。文档里只需要写“进入项目目录”或使用 `/opt/rehab-scrm`、`~/rehab-scrm` 这样的通用示例。

## 常用维护命令

在项目根目录运行：

```bash
npm run check:prod-env
npm run doctor:prod
npm run backup:prod
npm run format:check
npm run lint
npm run test
```

前端构建：

```bash
cd frontend
npm run build
```

端到端测试：

```bash
cd frontend
npm run test:e2e -- --timeout=60000 --reporter=line
```

## 安全约定

- 登录只使用 HttpOnly Cookie，前端不保存 token。
- 前端不会保存密码或明文 AI Key。
- AI Key 由后端加密保存；生产环境缺少有效 `ENCRYPTION_KEY` 时不能保存 AI Key。
- 旧版 `GET /workspace` 和 `POST /workspace/sync` 仅保留给 owner 或具备 `sync.manage` 的迁移场景使用。
- 普通前端启动使用 `/auth/session`、`/workspace/meta`、`/workspace/ai`、`/workspace/permissions`、`/customers`、`/tasks`、`/activities` 等细粒度接口。
- 不要提交 `.env`、`backend/data`、`data`、日志、快照或备份文件。

## 常见问题

### backend 容器启动后退出

最常见原因是生产数据为空但还没有初始化管理员。运行：

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps backend node init-admin.js
```

如果提示已经存在用户，请查看后端日志，不要重复初始化。

### 浏览器打不开域名

依次检查：

- 域名 DNS 是否指向服务器公网 IP。
- 服务器安全组或防火墙是否开放 80 和 443。
- `docker compose -f docker-compose.prod.yml ps` 中 `caddy` 是否运行。
- `docker compose -f docker-compose.prod.yml logs -f caddy` 是否有证书申请失败。

### 登录失败

先确认你使用的是初始化时创建的真实账号。然后检查：

- `backend` 是否健康。
- 浏览器访问地址是否与 `.env` 的 `CORS_ORIGINS` 一致。
- 是否刚修改过密码或删除过账号。

### 保存 AI Key 失败

生产环境必须配置有效的 64 位 hex `ENCRYPTION_KEY`。修改 `.env` 后重启后端：

```bash
docker compose -f docker-compose.prod.yml restart backend
```

### Docker 端口冲突

如果 80 或 443 已被其他服务占用，`caddy` 会启动失败。先查看占用服务，停掉冲突进程，或把 Caddy 放到已有反向代理后面。

### 需要重新初始化

如果已经有用户，初始化脚本会拒绝覆盖。正确做法是：

1. 先备份 `data/`。
2. 确认要重建的是新环境，不是正在使用的生产环境。
3. 停服务后清理对应数据目录。
4. 重新运行初始化脚本。

### Git 显示大量未修改文件

仓库通过 `.gitattributes` 固定文本行尾为 LF。旧工作区如果出现行尾噪声，先运行：

```bash
git diff --ignore-space-at-eol --name-only
```

如果没有输出，说明没有真实内容改动。最稳妥的处理方式是重新 clone 一份干净工作区。

## 更多生产检查

上线前建议按 [生产上线验收清单](docs/production-checklist.md) 逐项检查。这个清单覆盖 Docker 配置、生产体验、备份、权限和 CI 验证。
