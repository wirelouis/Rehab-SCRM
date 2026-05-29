# Rehab SCRM

面向康复治疗门店的客户关系管理系统。覆盖客户建档、跟进记录、任务调度、续费预警、经营分析全流程，支持门店老板 / 运营 / 治疗师三种角色协作。

## 快速开始

```bash
# 1. 克隆仓库
git clone https://github.com/wirelouis/Rehab-SCRM.git
cd Rehab-SCRM

# 2. 启动后端（端口 3030）
cd backend
npm install
node server.js

# 3. 另一个终端，启动前端（端口 5173）
cd frontend
npm install
npm run dev
```

打开 http://localhost:5173 ，使用预置账号登录：

| 角色 | 账号 | 密码 |
|------|------|------|
| 门店老板 | boss | boss123456 |
| 运营主管 | ops | ops123456 |
| 治疗师 | therapist | therapist123 |

## 项目结构

```
Rehab-SCRM/
├── frontend/          Vite + Vue 3 + TypeScript + Tailwind + Pinia
│   ├── src/
│   │   ├── views/     7 个页面（Dashboard / Customers / Detail / Tasks / Analytics / Users / Settings）
│   │   ├── stores/    Pinia 状态管理（workspace / auth / ui）
│   │   ├── components/  UI 原件 + 布局 + 通用组件
│   │   ├── api/       后端 client + AI client
│   │   └── ...
│   └── tests/e2e/     Playwright 端到端测试
├── backend/           Node.js 原生 HTTP 服务 + JSON 文件存储
│   ├── server.js      入口 + 路由注册
│   ├── lib/           模块：store / auth / router / logger / validators
│   ├── seed.js        种子数据
│   └── data/          workspace.json + 快照备份
└── README.md
```

## 功能概览

### 前端

- **Dashboard** — 今日任务、指标卡片、阶段漏斗、活动流、高风险客户
- **客户管理** — 列表筛选、新建、详情档案、跟进时间线、PDF 导出
- **任务中心** — 优先级看板、多选批量完成/顺延、自动生成下一任务
- **经营分析** — 阶段柱状图、30 天趋势线、任务完成率、人员权限概览（owner 限定）
- **用户管理** — 成员列表、改密码、新增/删除账号（按角色权限控制）
- **系统设置** — 角色权限编辑器、AI 接入配置、门店同步、数据导入导出/重置
- **AI 工作台** — 客户详情页内生成运营洞察 / 客户消息 / 团队动作（OpenAI 兼容接口）
- **响应式** — 移动端 off-canvas 侧栏 + 表格横向滚动，375px 起可用
- **主题** — 亮色（默认）/ 深色 / 跟随系统，一键切换

### 后端

- **安全** — bcrypt 密码哈希（启动时自动迁移明文）、Session 24h 过期、登录限流（10次/5分钟/IP）、CORS 白名单、输入校验
- **性能** — 内存缓存 + dirty flag 合并写入、原子性文件持久化（.tmp → rename）、graceful shutdown
- **API** — 完整 CRUD：分页查询（customers/tasks/activities）、PATCH 局部更新、workspace 全量同步
- **快照** — 每次 sync 自动备份，保留最近 10 份，支持列出 + 回滚
- **日志** — 每条请求记录方法/路径/状态码/耗时

## 技术栈

| 层 | 技术 |
|----|------|
| 前端框架 | Vue 3 + TypeScript + Vite |
| 样式 | Tailwind CSS + CSS 变量设计系统 |
| 状态 | Pinia + localStorage 持久化 |
| 图表 | chart.js + vue-chartjs |
| PDF | jsPDF + html2canvas |
| 测试 | Playwright (e2e) |
| 后端 | Node.js 原生 HTTP（无框架） |
| 存储 | JSON 文件（适合门店部署，<1000 客户） |
| 密码 | bcryptjs |

## API 端点

| 方法 | 路径 | 说明 |
|------|------|------|
| GET | /health | 健康检查 |
| POST | /auth/login | 登录 |
| GET | /auth/session | 验证会话 |
| POST | /auth/logout | 登出 |
| POST | /auth/verify-password | 验证当前密码 |
| GET | /workspace | 获取完整工作区 |
| POST | /workspace/sync | 全量同步 |
| GET | /workspace/snapshots | 列出快照 |
| POST | /workspace/restore/:id | 回滚快照 |
| GET | /customers?page&pageSize&search&stage&status | 分页查询客户 |
| GET | /tasks?page&pageSize&filter | 分页查询任务 |
| GET | /activities?page&pageSize | 分页查询活动 |
| PATCH | /customers/:id | 局部更新客户 |
| PATCH | /tasks/:id | 局部更新任务 |
| PATCH | /workspace/meta | 更新门店信息 |
| PATCH | /workspace/ai | 更新 AI 配置 |

## 环境变量

后端支持以下环境变量（均有默认值，开箱即用）：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| PORT | 3030 | 监听端口 |
| HOST | 127.0.0.1 | 监听地址 |
| SESSION_TTL_HOURS | 24 | Session 有效期（小时） |
| CORS_ORIGINS | localhost:5173,localhost:3030 | 允许的跨域来源（逗号分隔） |
| LOG_LEVEL | info | 日志级别（debug/info/warn/error） |

## 运行测试

```bash
cd frontend
npm run test:e2e    # Playwright 核心流程测试
npm run build       # TypeScript 类型检查 + 生产构建
```

## License

MIT
