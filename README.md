# Rehab-SCRM

Rehab-SCRM 是一个面向康复门店的客户关系与任务协作系统，包含 Vue 前端和 Node.js 后端。

## 当前状态

- 前端：Vue 3、Vite、TypeScript、Pinia、Tailwind。
- 后端：Node.js 原生 HTTP 服务，SQLite 作为主数据源。
- 会话：登录只下发 HttpOnly Cookie，前端不保存 token。
- 数据：生产环境通过初始化脚本创建真实管理员账号；默认代码不再内置客户、任务、随访、活动或患者样例数据。

## 本地启动

首次运行或清空 `backend/data` 后，先在后端目录创建管理员账号：

```powershell
cd D:\download\Rehab-SCRM\backend
node init-admin.js
```

先启动后端：

```powershell
cd D:\download\Rehab-SCRM\backend
npm.cmd run dev
```

再启动前端：

```powershell
cd D:\download\Rehab-SCRM\frontend
npm.cmd run dev
```

打开：

```text
http://localhost:5173/
```

前端开发服务器会把 `/api` 代理到 `http://127.0.0.1:3030`。

## 生产初始化

生产环境不要使用演示账号。首次部署前，在后端目录运行：

```powershell
node init-admin.js
```

脚本会交互式创建第一个 `owner` 管理员账号，并写入空业务数据工作区。

## 常用命令

后端：

```powershell
cd backend
npm.cmd test
npm.cmd run lint
npm.cmd run dev
```

前端：

```powershell
cd frontend
npm.cmd run test:unit
npm.cmd run lint
npm.cmd run build
npm.cmd run dev
```

如果你在 PowerShell 里遇到 `npm.ps1` 执行策略问题，请使用 `npm.cmd`。

## 目录结构

```text
backend/
  lib/          数据库、仓储、校验、认证、AI 代理等后端模块
  tests/        后端测试
  tools/        JSON 导入导出工具
  server.js     后端入口

frontend/
  src/api/      前端 API 封装
  src/stores/   Pinia 状态
  src/views/    页面
  src/components/
```

## 数据说明

后端默认使用：

```text
backend/data/workspace.db
backend/data/workspace.json
```

其中 SQLite 是主数据源，JSON 是镜像和兼容导入导出用途。`backend/data/*` 已被 `.gitignore` 忽略，避免敏感业务数据进入仓库。

测试会使用临时 `DATA_DIR` / `DB_FILE`，不会污染本地业务数据。

## 环境变量

常用后端变量：

| 变量                | 说明                                  |
| ------------------- | ------------------------------------- |
| `NODE_ENV`          | 生产环境设置为 `production`           |
| `PORT`              | 后端端口，默认 `3030`                 |
| `HOST`              | 监听地址，Docker 中通常设为 `0.0.0.0` |
| `DATA_DIR`          | 数据目录                              |
| `DB_FILE`           | SQLite 文件路径                       |
| `SESSION_TTL_HOURS` | 会话有效期小时数                      |
| `CORS_ORIGINS`      | 允许跨域来源，逗号分隔                |
| `ENCRYPTION_KEY`    | AI API Key 加密主密钥                 |

常用前端变量：

| 变量            | 说明                      |
| --------------- | ------------------------- |
| `VITE_API_BASE` | API 前缀，本地默认 `/api` |
| `VITE_APP_NAME` | 应用名称                  |

## 安全约定

- 登录响应不返回 token，只设置 HttpOnly Cookie。
- 前端不保存密码、token 或明文 AI Key。
- AI Key 由后端加密保存，接口响应只返回掩码。
- 生产环境应通过 `init-admin.js` 创建真实管理员账号。
- 不要把 `backend/data`、`.env`、日志或备份文件提交到仓库。
