# Rehab-SCRM 前端开发说明

这是 Rehab-SCRM 的 Vue 前端，使用 Vite、Vue 3、TypeScript、Pinia 和 Tailwind。正式生产部署请先阅读项目根目录的 `README.md`；本文只说明本地开发、构建和前端数据约定。

## 安装依赖

```powershell
cd frontend
npm.cmd install
```

## 本地启动

先启动后端：

```powershell
cd ..\backend
npm.cmd run dev
```

再启动前端：

```powershell
cd ..\frontend
npm.cmd run dev
```

打开：

```text
http://localhost:5173/
```

Vite 开发服务器会把 `/api` 代理到 `http://127.0.0.1:3030`。

登录页不会展示任何演示账号或密码。生产环境请使用后端 `init-admin.js` 创建的真实管理员账号登录。
如果本地数据刚被清空，请先在后端目录运行 `node init-admin.js`，再启动前端登录。

## 常用命令

```powershell
npm.cmd run test:unit
npm.cmd run lint
npm.cmd run build
```

如果 PowerShell 拦截 `npm.ps1`，请使用 `npm.cmd`。

## 目录结构

```text
src/
  api/          后端接口封装
  components/   UI、布局和通用组件
  composables/  日期、权限、PDF 等组合函数
  layouts/      应用布局和登录布局
  lib/          工具函数、图表、Markdown、常量
  router/       路由和守卫
  stores/       Pinia 状态
  views/        页面
```

## 会话与数据

- 登录成功后，后端只下发 HttpOnly Cookie。
- 前端启动时会先恢复本地用户提示信息，再调用 `/auth/session` 校验 Cookie。
- 前端不保存 token、密码或明文 AI Key。
- 远程模式下，启动同步使用 `/workspace/meta`、`/workspace/ai`、`/workspace/permissions`、`/customers`、`/tasks`、`/activities` 等细粒度接口。
- 客户、任务、用户列表通过后端分页/筛选接口加载，Pinia 只保留缓存和派生计算。
