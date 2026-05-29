# Rehab SCRM Frontend

Vite + Vue 3 + TypeScript + Tailwind + Pinia 重写版本，对应仓库根目录原 `assets/` + `*.html` 的功能。

## 快速开始

```powershell
# 1. 安装依赖
cd frontend
npm install

# 2. 启动 Vite 开发服务器（5173）
npm run dev

# 3. 另一个终端启动后端（3030）
cd ..\backend
node server.js
```

打开 http://localhost:5173/ ，在登录页底部点击「门店老板 / 运营主管 / 治疗师」任一快速登录按钮即可。

API Base 默认填 `http://127.0.0.1:3030`，门店编码 `rehab-jingan-001`。

## 目录结构

```
src/
  api/            HTTP client + 端点封装
  composables/    日期、权限等组合式函数
  components/
    ui/           基础组件（Button/Card/Input/Sheet/Badge ...）
    layout/       Sidebar / Topbar / ThemeToggle
    common/       MetricCard / Pill / StageProgress / EmptyState / Toaster
  layouts/        AppLayout（侧栏+顶栏）/ AuthLayout（登录页）
  lib/            纯函数：utils（cn）、markdown、seeds（常量+枚举）
  router/         vue-router + 鉴权守卫
  stores/         Pinia：workspace / auth / ui
  styles/         globals.css（Tailwind + 设计 token）
  views/          各路由页面
```

## 设计 token

设计系统统一靠 CSS 变量驱动，定义在 `src/styles/globals.css`：

- `--background / --foreground / --card / --muted ...` shadcn 标准 token
- `--brand` 项目主色（清爽医疗蓝）
- `--ok / --warn / --danger / --info` 语义色
- `--radius` 统一圆角

切换深色模式只需在 `<html>` 上加 `.dark` class，由 `useUIStore.setThemeMode()` 管理。

## 覆盖范围

✅ Login / Dashboard / Customers / Customer Detail / Tasks 全量重写
✅ 全局 Sidebar / Topbar / ThemeToggle / Toaster
✅ Pinia 三 store + 鉴权守卫 + LocalStorage 持久化
✅ Analytics 经营分析（指标 + chart.js 图表 + 人员权限）
✅ Users 用户管理（列表 / 改密 / 新增 / 删除，按角色 gating）
✅ Settings（权限编辑器 + AI 接入 + 门店同步 + 数据导入导出/重置）
✅ 客户档案 AI 工作台（洞察 / 客户消息 / 团队动作）

老的 `assets/` 和根目录 `*.html` 已删除（迁移到本目录后清理），`brand-logo.png` 已移至 `frontend/public/`。

后续可考虑（第三轮）：客户档案导出 PDF、任务批量操作、移动端响应式细化、e2e 测试。
