# Rehab SCRM Backend

本目录提供一个可本地直接运行的 Node 后端原型，用来承接前端里的“在线同步 / 后端连接”能力。

## 能做什么

- 提供真实的健康检查接口
- 提供登录接口，返回会话 token
- 提供会话校验接口，便于前端恢复登录态
- 提供工作区读取接口
- 提供工作区同步接口
- 把用户、客户、任务、活动数据持久化到 `backend/data/workspace.json`

## 启动方式

Windows PowerShell:

```powershell
.\backend\start-server.ps1
```

默认地址：

```text
http://127.0.0.1:3030
```

## 预置账号

- 老板：`boss / boss123456`
- 运营：`ops / ops123456`
- 治疗师：`therapist / therapist123`

## 接口

- `GET /health`
- `POST /auth/login`
- `GET /auth/session`
- `POST /auth/logout`
- `GET /workspace`
- `POST /workspace/sync`

## 前端如何接

在系统设置里填写：

- 同步接口地址：`http://127.0.0.1:3030`
- 工作区编码：`rehab-jingan-001`

然后检测连接、切换为在线同步，再使用账号登录或手动同步。

首次启动时，后端会先使用 `backend/data/workspace.json` 中的服务端数据；如果你希望后端和当前前端演示数据完全一致，登录后点击“推送到后端”即可把当前工作区写入服务端。
