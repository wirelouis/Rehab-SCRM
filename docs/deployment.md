# Rehab-SCRM 部署与运维

[返回产品介绍](../README.md) · [Windows 本机体验](#windows-本机体验) · [容器镜像](#容器镜像) · [生产部署总览](#生产部署总览) · [本地调试](#本地调试) · [常见问题](#常见问题)

Rehab-SCRM 是面向康复门店、康复治疗诊所和小型连锁机构的客户关系与任务协作系统。它把客户建档、跟进记录、治疗师任务、续费提醒、权限管理和 AI 辅助配置放在同一个后台里，方便老板、运营和治疗师协同工作。

系统默认不内置任何演示账号、演示密码、客户资料、患者信息、手机号或任务数据。第一次部署必须创建你自己的真实管理员账号。

## Windows 本机体验

如已拿到 `Rehab-SCRM-Windows-x64.zip`，将其完整解压到可写的新目录，双击 `启动系统.cmd`。首次启动会打开工作区创建页，请填写机构名称并设置管理员账号和密码。未自动打开时，复制启动窗口中显示的完整地址。使用期间保留启动窗口，结束时先退出登录，再关闭窗口。

体验版仅监听 `127.0.0.1:18674`。每份解压副本的数据存放在各自的 `local-workspace` 目录中，请勿录入真实患者资料或转发使用过的目录。首次配置用的本机页面仅由单机启动器提供，常规服务器部署仍使用下文的管理员初始化流程。

重新打包时，在 Windows x64 上使用同一版本的 Node 安装前后端依赖并执行 `npm run build:frontend`，再用 PowerShell 7 运行 `./scripts/portable/package.ps1 -NodeLicense <对应版本的Node许可证路径>`。脚本将当前 Node 运行时、SQLite 原生模块、应用和使用说明打包至 `output/`。请用新解压的副本测试，保留原始压缩包供分发。

## 推荐部署方式

正式使用请优先采用 Docker Compose 部署。`docker-compose.yml` 定义了前端 nginx、后端、数据目录和备份服务。公网域名、HTTPS 证书和默认端口由服务器已有的 Nginx、Caddy、宝塔、1Panel 或云负载均衡处理。

默认情况下，应用只监听宿主机本机端口 `127.0.0.1:18080`。外层反向代理把 `https://你的域名` 转发到 `http://127.0.0.1:18080`，浏览器仍然通过同源 `/api` 访问后端。

本地 Windows 或 macOS 启动只建议用于开发、调试或试运行，放在本文后面的“本地调试”部分。

## 容器镜像

默认部署脚本从源码构建。如果需要使用已经过 CI 验证的 Linux amd64 镜像，可加上 [镜像配置](../docker-compose.images.yml)。前端使用 `ghcr.io/wirelouis/rehab-scrm-frontend`，后端和备份服务共用 `ghcr.io/wirelouis/rehab-scrm-backend`。

1. 按下文第 1 至 4 节准备代码、`.env`、反向代理和数据目录。更新现有工作区时先执行 `npm run backup:prod` 并确认备份成功。
2. 在项目根目录执行下列命令，替代源码构建和第 5 节的 `deploy:prod`。私有包需要先用有读取权限的账号执行 `docker login ghcr.io`。

```bash
export COMPOSE_FILE=docker-compose.yml:docker-compose.images.yml
export IMAGE_TAG=latest
docker compose pull
# 仅新工作区执行下一行，已有管理员时跳过
docker compose run --rm --no-deps backend node init-admin.js
docker compose up -d --no-build
npm run smoke:prod
docker compose ps
```

正式环境建议将 `IMAGE_TAG` 设为 `sha-<完整的 Git 提交 SHA>`，固定前后端版本。后续运维请沿用同一组 Compose 文件及标签。手动启动不会写入部署脚本的 `current.json`。

维护者在推送到 `main` 的最后一条提交消息里加入 `[publish-images]` 即可触发发布。所有检查通过后，工作流推送经过冒烟测试的两份镜像，核对主分支版本，再更新并校验 `latest`。普通提交和拉取请求只运行检查。

## 你需要准备什么

| 准备项                   | 用途                           | 建议                                                    |
| ------------------------ | ------------------------------ | ------------------------------------------------------- |
| 一台 Linux 服务器        | 运行系统服务                   | Ubuntu、Debian、Rocky Linux 等常见发行版均可            |
| 域名                     | 让门店人员通过浏览器访问系统   | 例如 `scrm.your-clinic.com`，并把 DNS 指向服务器公网 IP |
| 外层反向代理             | 统一处理 HTTPS、证书和公网端口 | 使用已有 Nginx、Caddy、宝塔、1Panel 或云负载均衡        |
| Docker 与 Docker Compose | 启动前端、后端和备份服务       | 建议使用 Docker 官方安装方式                            |
| Git                      | 获取项目代码                   | 服务器上执行 `git clone`                                |
| 一份安全密码             | 创建第一个老板/管理员账号      | 不要使用门店电话、生日或简单连续数字                    |

开发和打包建议使用与 `.nvmrc` 一致的 Node.js 24。前端要求 Node.js 22 或以上。Docker 构建和后端运行环境使用 Node.js 24，宿主机运行 npm 辅助脚本时也需要安装 Node.js。

## 运行方式分层

| 方式        | 入口                       | 访问方式                 | 适合场景                   |
| ----------- | -------------------------- | ------------------------ | -------------------------- |
| 本地调试    | `npm run dev`              | `http://localhost:5173`  | 开发、排查前后端代码       |
| Docker 部署 | `docker-compose.yml`       | `http://localhost:18080` | 本机验证、容器化运行       |
| 前置反代    | 外层 Nginx/Caddy → `18080` | `https://你的域名`       | 正式上线、证书、备份和域名 |
| 直接高端口  | `APP_BIND_ADDRESS=0.0.0.0` | `http://服务器IP:18080`  | 临时内网或公网高端口访问   |

## 部署验收视角

小门店部署可以按“能登录、能录客户、能备份、能恢复”的标准验收：完成 `prepare:prod`、管理员初始化、`deploy:prod`、`status:prod`，再确认老板账号可以登录并创建客户和任务。

大企业单机部署在同一套 Compose 上增加运维验收：owner 进入“系统设置 → 部署与运维”，确认 `/api/ready`、SQLite quick_check、最近成功备份、磁盘空间、release 记录、错误日志摘要、审计摘要、数据质量和权限确认状态都可见。需要把运维查看权交给运营管理员时，在“角色权限”里给对应角色勾选 `查看运维状态`；运营管理员只能看运维状态和数据质量，不能查看审计记录或复制含审计摘要的诊断报告。需要委派账号管理时，单独授予 `用户管理`，不要共享 owner 账号。旧版全量同步入口只保留给 owner 做迁移或应急兜底，不作为运营管理员日常备份方式。

## 生产部署总览

下面的命令都在服务器上执行。示例假设项目放在 `/opt/rehab-scrm`，你可以换成自己的目录。

完整流程是：

1. 获取代码。
2. 填写生产环境变量。
3. 配置外层反向代理。
4. 准备数据目录并创建第一个管理员。
5. 执行生产发布脚本。
6. 查看状态并登录完成基础配置。

## 1. 获取代码

在服务器上选择一个存放项目的目录：

```bash
cd /opt
git clone https://github.com/wirelouis/Rehab-SCRM.git rehab-scrm
cd rehab-scrm
```

成功后，你应该能看到 `docker-compose.yml`、`docker/`、`backend/`、`frontend/` 等文件和目录。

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

| 变量                        | 必须怎么填                                                | 为什么重要                     |
| --------------------------- | --------------------------------------------------------- | ------------------------------ |
| `APP_BIND_ADDRESS`          | 默认 `127.0.0.1`；需要 IP 直连时改为 `0.0.0.0`            | 控制应用高端口是否暴露到公网   |
| `APP_HOST_PORT`             | 默认 `18080`                                              | 外层反代转发到这个宿主机端口   |
| `APP_UID` / `APP_GID`       | Linux 上填部署用户的 `id -u` / `id -g`                    | 让非 root 容器能写入 `./data`  |
| `PUBLIC_ORIGIN`             | 填浏览器最终访问地址，例如 `https://scrm.your-clinic.com` | 用于部署检查和排查             |
| `CORS_ORIGINS`              | 通常与 `PUBLIC_ORIGIN` 一致                               | 后端只允许这个来源的浏览器访问 |
| `ENCRYPTION_KEY`            | 填 64 位 hex 字符串                                       | 用于加密保存 AI API Key        |
| `SESSION_TTL_HOURS`         | 通常保留 `24`                                             | 控制登录有效期                 |
| `REMEMBER_SESSION_TTL_DAYS` | 通常保留 `30`                                             | 控制“记住此设备”有效期         |
| `LOG_TO_FILE`               | 生产保持 `1`，`LOG_RETENTION_DAYS` 大于 0                 | 让诊断脚本能读取错误摘要       |
| `BACKUP_RETENTION_DAYS`     | 通常保留 `7`                                              | 控制自动备份保留天数           |
| `BACKUP_MAX_AGE_HOURS`      | 通常保留 `48`                                             | 判断最近成功备份是否过期       |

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

成功时会看到“生产环境检查通过”。如果提示 `your-clinic.com`、`ENCRYPTION_KEY` 占位值或 localhost，请回到 `.env` 按提示修改。

`PUBLIC_ORIGIN` 和 `CORS_ORIGINS` 都必须是 origin，不要带路径、查询参数或 `#`。正式域名建议使用 HTTPS；只有 `localhost`、`127.0.0.1` 和 `[::1]` 会被视为本机 HTTP 试跑。`status:prod` 和“部署与运维”的 Security 分区也会检查占位值、无效 origin、`CORS_ORIGINS` 未包含 `PUBLIC_ORIGIN` 等问题，但不会输出具体域名或密钥值。

正式部署前建议先准备数据目录并检查写入权限：

```bash
npm run prepare:prod
```

如果服务器不安装 Node.js，也可以手动创建 `data/workspace`、`data/logs`、`data/snapshots`、`data/backups`、`data/releases` 和 `secrets`，并确保 `.env` 中的 `APP_UID`/`APP_GID` 对这些目录有写权限。

更完整的生产预检可以运行：

```bash
npm run doctor:prod
```

它会只读检查 `.env`、访问地址、CORS、数据目录、备份目录、`.dockerignore`、Node 版本以及 Docker Compose 配置，不会创建目录或修改生产数据。失败信息会尽量说明“哪里错了”和“应该怎么改”。

这一步是推荐检查项，不是 Docker 启动前置条件。只安装 Docker 的生产服务器也可以继续后续步骤；GitHub Actions 会在发布前执行同一项检查。

## 3. 配置外层反向代理

Compose 内部不再抢占公网 `80` 或 `443`。正式部署时，让服务器已有反向代理把你的域名转发到应用入口：

```text
http://127.0.0.1:18080
```

Nginx 示例：

```nginx
server {
    listen 443 ssl http2;
    server_name scrm.your-clinic.com;

    ssl_certificate /path/to/fullchain.pem;
    ssl_certificate_key /path/to/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:18080;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}

server {
    listen 80;
    server_name scrm.your-clinic.com;
    return 301 https://$host$request_uri;
}
```

Caddy 示例：

```caddyfile
scrm.your-clinic.com {
    reverse_proxy 127.0.0.1:18080
}
```

宝塔、1Panel 或云负载均衡里也按同一个原则配置：公网域名负责 HTTPS，转发目标填 `http://127.0.0.1:18080`，并传递 `Host`、`X-Forwarded-For`、`X-Forwarded-Proto`。外层是 HTTPS 时，后端会根据 `X-Forwarded-Proto: https` 给登录 Cookie 加 `Secure`；直接 HTTP 高端口访问时不会误加。

如果外层反向代理或负载均衡需要健康检查，检查路径使用：

```text
http://127.0.0.1:18080/api/ready
```

不要把外层健康检查配置成 `/health`。前端 nginx 只把 `/api/*` 转发到后端，`/health` 会落到前端 SPA。

后端健康路径分层如下：

- `/api/live` 只表示后端进程存活。
- `/api/ready` 检查数据库可读、生产关键配置有效、系统已完成首次初始化。
- `/api/health` 仅保留兼容旧探针，不返回门店编码、数据摘要或 readiness 细节。

如果只是内网或公网高端口临时访问，可以在 `.env` 中改成：

```dotenv
APP_BIND_ADDRESS=0.0.0.0
PUBLIC_ORIGIN=http://服务器IP:18080
CORS_ORIGINS=http://服务器IP:18080
```

直连模式只建议用于临时验证或可信内网。公网长期运行请使用外层反向代理，并把 `APP_BIND_ADDRESS` 保持为 `127.0.0.1`。

启动前可以先验证 Docker Compose 配置：

```bash
docker compose --env-file .env config --quiet
```

如果命令没有报错，说明 compose 文件、环境变量文件和基础语法都能被 Docker 识别。不要在交付日志里输出完整合成配置，避免把环境变量带出去。

## 4. 准备数据目录并创建第一个管理员

生产环境空数据不能直接启动。你必须先创建第一个“老板/管理员（owner）”账号。这个账号拥有用户管理、权限配置、系统设置等最高权限。

先确保数据目录存在且可写：

```bash
npm run prepare:prod
```

`prepare:prod` 会读取 `.env` 中的 `APP_UID`/`APP_GID`。Linux 上如果用 root 执行，它会按这组 UID/GID 调整目录归属；如果用普通部署用户执行，它会检查这组容器用户是否能写入 `data/*` 和 `secrets`，避免启动后才发现 SQLite 或备份目录权限错误。

第一次部署时，先构建后端镜像：

```bash
docker compose build backend
```

交互式初始化：

```bash
docker compose run --rm --no-deps backend node init-admin.js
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
docker compose run --rm --no-deps \
  -e INIT_ADMIN_NON_INTERACTIVE=1 \
  -e WORKSPACE_CODE=clinic-shanghai-001 \
  -e CLINIC_NAME='某某康复中心' \
  -e INIT_ADMIN_ACCOUNT=owner \
  -e INIT_ADMIN_PASSWORD='replace-with-a-strong-password' \
  -e INIT_ADMIN_NAME='门店负责人' \
  backend node init-admin.js
```

如果脚本提示“已经存在用户”，说明系统已经初始化过。不要直接删除数据目录，先确认备份策略。

## 5. 执行生产发布

推荐使用发布脚本启动或更新生产栈：

```bash
npm run deploy:prod
```

它会依次执行生产目录检查、环境变量检查、只读生产预检、预部署备份、`docker compose config --quiet`、镜像构建、启动服务、冒烟检查，并把当前发布信息写入 `data/releases/current.json`。冒烟检查会验证首页、`/api/live`、`/api/ready`；如果提供 `SMOKE_ACCOUNT` 和 `SMOKE_PASSWORD`，还会登录并用返回的 Cookie 验证 `/api/auth/session`。

如果你正在初始化一个全新环境，必须先完成上一节的管理员初始化。`deploy:prod` 会在 `data/workspace` 已有数据时先备份再升级；如果这是首部署且目录仍为空，会跳过预部署备份并继续启动，避免生成没有业务价值的空备份。首部署完成后，请确认 backup 服务或 `npm run backup:prod` 已产生第一次成功备份。

发布后查看状态：

```bash
npm run status:prod
```

输出会包含 compose 状态、`/api/ready` 响应、当前 release、最近备份状态、数据盘剩余空间、DataQuality 数据质量检查、最近后端错误计数与摘要、Audit 摘要、Security 配置检查和 Recommendations 建议汇总；DataQuality 会覆盖账号数量、登录可观测性、密码存储、权限、客户/任务/活动引用、JSON、AI/onboarding、AI Key 加密状态、业务数据容量和日志/审计容量。Security 会检查生产模式、加密密钥、日志落盘、绑定地址、`PUBLIC_ORIGIN`、`CORS_ORIGINS` 和 HTTPS/本机试跑口径。备份路径、错误、origin、密钥和日志会按可复制诊断摘要口径脱敏。Logs 只读取日志尾部窗口，并输出稳定的 `recentErrorCount`；Audit 摘要使用流式聚合，不会把完整日志或完整审计明细输出给交付人员。Backup 或 Release 显示 `invalid` 时，表示对应 JSON 状态文件存在但已损坏，需要先修复或重新生成后再继续验收。

企业交付诊断建议按同一套顺序留痕：

1. 运行 `npm run status:prod`，确认 Ready、Database、Backup、Release、Storage、DataQuality、Logs、Audit、Security 和 Recommendations 分区都可读。
2. 用 owner 登录“系统设置 → 部署与运维”，确认服务就绪、备份新鲜度、数据质量、最近错误、审计摘要和审计过滤可用。
3. 点击“复制摘要”，把脱敏诊断摘要发给交付或运维团队；摘要只包含状态、数量和建议，不包含客户手机号、AI Key、审计 target/detail/IP 或完整日志。owner 摘要会显示审计总数、近期非成功数、动作/结果聚合和无法解析的审计行数量。
4. 如需运营管理员日常巡检，只授予 `查看运维状态`；如需委派账号管理，再单独授予 `用户管理`，不要共享 owner 账号。

你也可以直接查看 compose 状态：

```bash
docker compose ps
```

你应该看到 `frontend`、`backend`、`backup` 都处于运行状态。`backend` 的健康检查使用 `/ready`，只有数据库、配置和首次初始化都满足时才会通过。

如果某个服务反复重启，先看日志：

```bash
docker compose logs -f backend
docker compose logs -f frontend
docker compose logs -f backup
```

## 6. 首次登录

在浏览器访问你的域名：

```text
https://scrm.your-clinic.com
```

本机验证可以访问：

```text
http://localhost:18080
```

使用刚才创建的管理员账号和密码登录。登录页不会显示快速登录、演示账号或密码提示；“记住此设备 30 天”只会延长后端 HttpOnly Cookie 会话，不会把密码保存到前端或后端。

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

| 宿主机目录         | 容器目录              | 内容                        |
| ------------------ | --------------------- | --------------------------- |
| `./data/workspace` | `/app/data`           | SQLite、JSON 镜像和审计日志 |
| `./data/logs`      | `/app/data/logs`      | 后端日志                    |
| `./data/snapshots` | `/app/data/snapshots` | 应用快照                    |
| `./data/backups`   | `/backups`            | 每日压缩备份                |

`backup` 服务会每天先用 SQLite 原生备份 API 生成一致性的 `workspace.db` 副本，再把 `workspace` 和 `snapshots` 打包到 `data/backups`，默认保留 7 天。这样后端运行在 WAL 模式时，也不会直接压缩正在写入的数据库文件；`workspace` 中的 `audit.log` 会随业务数据一起备份。

每次备份尝试都会写入 `data/backups/.backup-status.json`，记录最近尝试时间、最近成功/失败时间、备份包路径、脱敏错误摘要和是否使用 SQLite 原生备份。备份必须包含 `workspace/` 数据；只有 snapshots 的异常包会被备份和恢复脚本拒绝。`backup` 容器的 healthcheck 会根据 `BACKUP_MAX_AGE_HOURS` 判断最近成功备份是否过期。

手动备份：

```bash
npm run backup:prod
```

脚本和自动备份服务使用同一套逻辑：先生成一致性的 SQLite 副本，再把 `data/workspace` 和 `data/snapshots` 打包到 `data/backups`，并提示备份文件路径。重要备份请同步到服务器以外的位置。

如果系统尚未初始化、数据目录里没有任何内容，脚本会直接失败，避免生成看似成功但没有实际数据的空备份。

恢复前请先停服务：

```bash
docker compose down
```

然后执行恢复。恢复脚本必须追加 `--confirm`，并会先校验压缩包内容，只允许 `workspace/` 和 `snapshots/`，拒绝绝对路径、`..`、符号链接、硬链接、特殊文件和其他异常条目。恢复时会先解压到 staging；如果发现 `workspace.db`，会执行 SQLite `PRAGMA integrity_check`，通过后才替换当前数据目录。替换前，当前 `workspace` 和 `snapshots` 会复制到 `data/pre-restore-时间戳`；如果替换阶段失败，脚本会尝试从这份安全副本自动回滚。即使备份包里没有 `snapshots/`，恢复后也会保留标准 `workspace` 和 `snapshots` 目录。如果脚本由 root 执行，恢复后的 `workspace` 和 `snapshots` 会按 `.env` 中的 `APP_UID`/`APP_GID` 调整归属，避免非 root 后端容器无法写入 SQLite 或审计日志：

```bash
npm run restore:prod -- data/backups/rehab-scrm-20260605-120000.tar.gz --confirm
```

恢复后重新启动：

```bash
docker compose up -d
```

## 8. 更新系统

推荐更新流程：

```bash
git pull
npm run deploy:prod
npm run status:prod
```

如果你只想手动拆开执行，已有生产数据时先备份、再预检和重建：

```bash
npm run backup:prod
npm run doctor:prod
docker compose up -d --build
```

更新后也建议查看：

```bash
docker compose ps
docker compose logs --tail=100 backend
```

## 部署完成检查清单

- [ ] 域名已经解析到外层反向代理所在服务器。
- [ ] 外层反向代理已经转发到 `http://127.0.0.1:18080`。
- [ ] 外层健康检查使用 `http://127.0.0.1:18080/api/ready`。
- [ ] `.env` 中 `PUBLIC_ORIGIN` 是浏览器最终访问地址。
- [ ] `.env` 中 `CORS_ORIGINS` 包含 `PUBLIC_ORIGIN`。
- [ ] `.env` 中 `ENCRYPTION_KEY` 已替换为 64 位 hex 字符串。
- [ ] `.env` 中 `APP_UID`/`APP_GID` 对 `data/*` 目录有写权限。
- [ ] `npm run prepare:prod` 已成功完成。
- [ ] `npm run doctor:prod` 没有失败项。
- [ ] `docker compose run --rm --no-deps backend node init-admin.js` 已成功创建第一个管理员。
- [ ] `npm run deploy:prod` 已成功完成。
- [ ] `npm run status:prod` 显示 `/api/ready` 通过。
- [ ] `docker compose ps` 中服务都在运行。
- [ ] “系统设置 → 部署与运维”中服务就绪、数据库、备份、磁盘、发布、安全配置和数据质量都可见。
- [ ] 大企业交付时，已确认是否需要给运营管理员授权 `查看运维状态`。
- [ ] 浏览器可以访问 HTTPS 地址。
- [ ] 管理员可以登录，刷新页面后会话仍有效。
- [ ] 登录页没有快速登录、演示账号或密码提示。
- [ ] 工作台“基础配置向导”可见，并能按步骤进入对应页面。
- [ ] 已在“系统设置”点击“确认角色权限已检查”。
- [ ] 可以创建用户、客户和任务。
- [ ] owner 可查看最近审计摘要、动作/结果分布和脱敏审计过滤结果，非 owner 只能在授权后查看运维状态和数据质量。
- [ ] `data/backups/.backup-status.json` 显示最近成功备份，备份服务没有报错。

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
npm run prepare:prod
npm run doctor:prod
npm run backup:prod
npm run status:prod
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
- “记住此设备”是长期 HttpOnly Cookie 会话，退出登录或修改密码会撤销对应会话；系统不保存明文密码，也不把密码写入 localStorage/sessionStorage。
- 前端不会保存密码或明文 AI Key；浏览器原生密码管理器可以按用户选择保存和回填账号密码。
- AI Key 由后端加密保存；生产环境缺少有效 `ENCRYPTION_KEY` 时不能保存 AI Key，DataQuality 也会提示已启用 AI 但 Key 仍是明文的异常状态。
- 旧版 `GET /workspace`、`POST /workspace/sync` 和 `POST /workspace/restore/:id` 会暴露或覆盖全工作区，仅保留给 owner 做迁移或应急兜底。
- 普通前端启动使用 `/auth/session`、`/workspace/meta`、`/workspace/ai`、`/workspace/permissions`、`/customers`、`/tasks`、`/activities` 等细粒度接口。
- 不要提交 `.env`、`backend/data`、`data`、日志、快照或备份文件。

## 常见问题

### backend 容器启动后退出

最常见原因是生产数据为空但还没有初始化管理员。运行：

```bash
docker compose run --rm --no-deps backend node init-admin.js
```

如果提示已经存在用户，请查看后端日志，不要重复初始化。

### 浏览器打不开域名

依次检查：

- 域名 DNS 是否指向服务器公网 IP。
- 外层反向代理是否已经配置 HTTPS 证书。
- 外层反向代理是否转发到 `http://127.0.0.1:18080`。
- 外层健康检查是否使用 `/api/ready`。
- 外层反向代理是否传递 `Host`、`X-Forwarded-For`、`X-Forwarded-Proto`。
- `docker compose ps` 中 `frontend`、`backend`、`backup` 是否运行。

### 登录失败

先确认你使用的是初始化时创建的真实账号。然后检查：

- `backend` 是否健康。
- 浏览器访问地址是否与 `.env` 的 `CORS_ORIGINS` 一致。
- 是否刚修改过密码或删除过账号。

### 保存 AI Key 失败

生产环境必须配置有效的 64 位 hex `ENCRYPTION_KEY`。修改 `.env` 后重启后端：

```bash
docker compose restart backend
```

### Docker 端口冲突

Docker 默认使用 `APP_HOST_PORT=18080`，并只绑定 `127.0.0.1`。如果端口被占用，改 `.env` 后重新执行：

```bash
docker compose up -d --build
```

如果需要让服务器 IP 或局域网直接访问，把 `.env` 改为 `APP_BIND_ADDRESS=0.0.0.0`，并确认防火墙只开放给可信网络。公网长期使用时应放回外层反向代理后面，避免任何客户端直接伪造代理头。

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

上线前建议按 [生产上线验收清单](production-checklist.md) 逐项检查。这个清单覆盖 Docker 配置、生产体验、备份、权限和 CI 验证。
