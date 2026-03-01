# CC-RemoteWork

通过手机 QQ 远程控制服务器上的 Claude Code，在 Web 页面实时查看进度、处理权限确认。

## 解决什么问题

**不在电脑前时，也能通过手机完整使用 Claude Code 进行开发工作。**

不是简单的"发指令-收结果"，而是完整的交互体验：实时输出流、权限确认弹窗、多轮对话、断线重连。

## 架构

```
QQ 用户
  │
  │ /cc 你好
  ▼
OpenClaw (nativeSkills: true)
  │ 识别 /cc 命令 → 触发 claude-code Skill
  ▼
claude-code.sh (自定义 Skill 脚本)
  │ POST /api/cc
  ▼
cc-remotework 服务 (Node.js, 端口 8000)
  ├── HTTP Server ── 静态页面 + REST API
  ├── WebSocket ──── 前端实时通信
  ├── Session Manager ── 会话生命周期 + QQ 通知
  ├── CC Executor ── Agent SDK query() 调用
  └── QQ Notifier ── QQ Bot API 消息推送
        │                 ├── 被动回复（首条，带 msg_id）
        ▼                 └── 主动消息（后续，带 msg_seq）
  Claude Code (Agent SDK)
```

## 核心功能

### QQ → Web 会话

- QQ 发 `/cc <指令>` → 创建 Web 会话 → 返回链接
- 带指令时自动开始执行，不带指令创建空会话
- 支持单聊和群聊

### Web 实时交互

- Claude Code 流式输出逐块显示（WebSocket 推送）
- Markdown 渲染 + 代码语法高亮（marked.js v9.1.6 + highlight.js）
- 工具调用权限弹窗：显示工具名、参数、原因，允许/拒绝
- 多轮对话输入框
- 断线自动重连 + 历史记录恢复

### QQ 状态通知

| 事件 | 通知内容 |
|------|----------|
| 需要权限确认 | `⚠️ CC 需要确认: {工具名}` |
| 任务完成 | `✅ CC 完成（{耗时}s，${费用}）` |
| 出错 | `❌ CC 出错: {错误信息}` |

通知目标优先级：Skill 调用者 openid > 配置文件 notifyTarget。
消息策略：首条通知走被动回复（msg_id），后续走主动消息（msg_seq）。

### 断连恢复（Resume）

- QQ 发 `/cc resume` → 自动读取最新 CLI 会话 ID → 创建 Web 会话恢复上下文
- `/cc resume <uuid>` → 恢复指定会话
- 底层通过 Agent SDK 的 `resume` 参数，从 `~/.claude/history.jsonl` 获取 SDK session ID

### 多项目支持

通过 `projects.json` 配置多个项目，每个项目有独立的工作目录（cwd），CC 在对应目录下执行操作。

### QQ 直接对话模式（qqOnly）

通过 `/api/qq-message` 接口，CC 的输出直接通过 QQ 消息返回，不需要打开 Web 页面。适合简单查询场景。

## 目录结构

```
cc-remotework/
├── src/
│   ├── index.ts           # 入口，加载配置并启动服务
│   ├── config.ts          # 配置加载（项目列表 + QQ 配置）
│   ├── server.ts          # HTTP + WebSocket 服务
│   ├── session-manager.ts # 会话管理（状态、历史、权限、QQ 通知）
│   ├── cc-executor.ts     # Agent SDK 调用封装
│   └── qq-notifier.ts     # QQ Bot API（Token 管理 + 消息发送）
├── public/
│   ├── index.html         # Web 页面（暗色主题，手机优先）
│   ├── app.js             # 前端逻辑（WS 通信、Markdown 渲染、权限弹窗）
│   └── style.css          # 样式
├── projects.json          # 项目 + QQ 配置
├── test-api.sh            # API 快速自测脚本
├── TEST-CASES.md          # 完整测试用例
├── package.json
└── tsconfig.json
```

### OpenClaw Skill（独立维护）

```
~/.openclaw/workspace/skills/claude-code/
├── SKILL.md               # Skill 描述 + AI 决策指南 + 命令定义
├── scripts/
│   └── claude-code.sh     # 桥接脚本，curl 调用 /api/cc
└── _meta.json             # Skill 元信息
```

这是我们自行开发的 OpenClaw workspace Skill，不是 OpenClaw 内置的。
内置的 `coding-agent` Skill 是直接通过 PTY 跑 claude CLI，我们的方案走 Web 会话，支持远程交互和 QQ 通知。

**关键配置：** OpenClaw 的 `commands.nativeSkills` 必须设为 `true`（默认 `"auto"` 对 QQ Bot 不生效）。

## 快速开始

### 前置条件

- Node.js >= 22
- Claude Code CLI 已安装并登录（`claude` 命令可用）
- QQ Bot appId + clientSecret（可选，用于 QQ 通知推送）
- OpenClaw 已安装且 gateway 运行中（可选，用于 QQ Skill 触发）

### 部署步骤

```bash
# 1. 克隆代码
git clone https://github.com/lilywang-lx/cc-remotework-.git
cd cc-remotework-

# 2. 安装依赖
npm install

# 3. 创建配置文件（从示例复制，修改为自己的配置）
cp projects.example.json projects.json
# 编辑 projects.json：
#   - projects: 修改为你服务器上的项目路径
#   - qq: 填入 QQ Bot 凭证（不需要 QQ 通知可以留空）

# 4. 编译 + 启动
npm start

# 5. 验证
curl http://localhost:8000/
# 返回 {"status":"ok","service":"cc-remotework"} 即成功
```

### 保持后台运行

```bash
# 方式 1：tmux
tmux new -s cc-work
npm start
# Ctrl+B D 退出 tmux

# 方式 2：systemd（推荐生产环境）
cat > /etc/systemd/system/cc-remotework.service << 'EOF'
[Unit]
Description=CC-RemoteWork Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/path/to/cc-remotework-
ExecStart=/usr/bin/npm start
Restart=on-failure
RestartSec=5
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
EOF

systemctl enable --now cc-remotework
```

### 环境变量

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `8000` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `BASE_URL` | `http://<你的IP>:8000` | 返回给用户的链接前缀 |

### 验证

```bash
# 健康检查
curl http://localhost:8000/

# API 快速自测（12 项）
bash test-api.sh

# 浏览器访问会话页面
http://<你的IP>:8000/s/{sessionId}
```

## 配置说明

`projects.json` 格式：

```json
{
  "projects": [
    {
      "id": "server",
      "name": "服务器（根目录）",
      "cwd": "/root"
    },
    {
      "id": "invest-research",
      "name": "投资研究分析",
      "cwd": "/root/invest-research"
    },
    {
      "id": "cc-remotework",
      "name": "CC-RemoteWork",
      "cwd": "/root/cc-remotework"
    }
  ],
  "qq": {
    "appId": "QQ Bot appId",
    "clientSecret": "QQ Bot clientSecret",
    "notifyTarget": "用户 openid（留空则不推送）",
    "notifyType": "c2c"
  }
}
```

| 字段 | 说明 |
|------|------|
| `projects[].id` | 项目唯一标识，API 中使用 |
| `projects[].name` | 显示名称 |
| `projects[].cwd` | Claude Code 工作目录 |
| `qq.appId` | QQ Bot 应用 ID |
| `qq.clientSecret` | QQ Bot 密钥 |
| `qq.notifyTarget` | 默认通知目标 openid，留空跳过 |
| `qq.notifyType` | `c2c`（单聊）或 `group`（群聊） |

环境变量（可选覆盖）：

| 变量 | 默认值 | 说明 |
|------|--------|------|
| `PORT` | `8000` | 监听端口 |
| `HOST` | `0.0.0.0` | 监听地址 |
| `BASE_URL` | `http://43.139.13.161:8000` | 返回给用户的链接前缀 |

## API 接口

### GET /

健康检查。返回 `{ "status": "ok", "service": "cc-remotework" }`

### GET /api/projects

项目列表。返回 `[{ "id": "...", "name": "..." }]`

### POST /api/sessions

Web 端创建会话。

```json
// 请求
{ "projectId": "cc-remotework" }

// 响应
{ "sessionId": "abc123", "projectId": "cc-remotework", "url": "/s/abc123" }
```

### POST /api/cc

QQ Skill 创建会话（核心接口）。

```json
// 请求
{
  "openid": "用户 QQ openid",       // 必填
  "prompt": "用户指令",              // 可选，不填创建空会话
  "projectId": "项目ID",            // 可选，默认第一个项目
  "type": "c2c",                    // 可选，c2c 或 group
  "msgId": "消息ID",                // 可选，有值则首条通知走被动回复
  "resume": true                    // 可选，true=自动获取最新会话，"uuid"=指定会话
}

// 响应
{
  "sessionId": "abc123",
  "url": "http://43.139.13.161:8000/s/abc123",
  "projectId": "cc-remotework",
  "resumed": "sdk-session-id"       // 仅 resume 时返回
}
```

### POST /api/qq-message

QQ 直接消息（结果通过 QQ 返回，不需要 Web）。

```json
// 请求
{
  "openid": "用户 openid",          // 必填
  "text": "查看磁盘",               // 必填
  "type": "c2c",                    // 可选
  "msgId": "消息ID",                // 可选
  "sessionId": "已有会话ID",         // 可选，有则继续会话
  "resume": true                    // 可选
}

// 响应
{ "sessionId": "abc123", "continued": false }
```

### WebSocket /ws/{sessionId}

实时双向通信。

**客户端 → 服务端：**

```json
{ "type": "user_message", "text": "你好" }
{ "type": "permission_response", "requestId": "xxx", "allowed": true }
```

**服务端 → 客户端：**

```json
{ "type": "connected", "sessionId": "...", "projectName": "..." }
{ "type": "status", "status": "idle | running | waiting_permission" }
{ "type": "assistant_text", "text": "..." }
{ "type": "tool_use", "tool": "Bash", "input": {...} }
{ "type": "permission_request", "requestId": "...", "tool": "...", "input": {...}, "reason": "..." }
{ "type": "turn_end", "subtype": "success", "result": "...", "cost_usd": 0.01, "duration_ms": 2500 }
{ "type": "history", "entries": [...] }
{ "type": "error", "message": "..." }
```

## QQ Skill 使用

Skill 位置：`~/.openclaw/workspace/skills/claude-code/`

```bash
# QQ 发送
/cc 查看磁盘使用情况    # 带指令，自动执行
/cc                     # 不带指令，创建空会话
/cc resume              # 恢复最近 CLI 断连会话
/cc resume <uuid>       # 恢复指定会话
```

## 用户流程

### 发起任务

```
1. QQ 发 /cc 你好
2. OpenClaw 识别 /cc → 触发 claude-code Skill
3. Skill 脚本调 POST /api/cc
4. 创建 Web 会话 + 自动开始执行
5. QQ 收到回复：🤖 CC 已收到指令... 📎 查看详情: http://...
6. 打开链接 → Web 页面实时显示 CC 输出
7. CC 需要权限时 → 页面弹窗 + QQ 收 ⚠️ 通知
8. CC 完成时 → QQ 收 ✅ 通知
```

### 权限确认

```
1. CC 执行到需要确认的工具（如 Bash、Write）
2. Web 页面弹出确认卡片：工具名 + 参数 + 原因
3. QQ 推送 ⚠️ 通知提醒打开页面
4. 用户点击 允许/拒绝
5. CC 继续执行或终止
```

### 断连恢复

```
1. SSH 断连，出门在外
2. QQ 发 /cc resume → 自动恢复最近 CLI 会话
3. 打开链接 → 发消息时 CC 以 resume 模式恢复上下文
```

## 技术栈

| 组件 | 技术 | 说明 |
|------|------|------|
| 运行时 | Node.js 22 + TypeScript 5.7 | strict 模式 |
| CC 驱动 | `@anthropic-ai/claude-agent-sdk` | query() 流式调用 |
| 通信 | `ws` | WebSocket 双向通信 |
| QQ 通知 | QQ Bot 官方 HTTP API v2 | 被动回复 + 主动消息，独立 Token 管理 |
| 前端 | 原生 HTML/CSS/JS | 手机优先，暗色主题 |
| Markdown | marked.js v9.1.6 | v17 API 不兼容，锁定 v9 |
| 代码高亮 | highlight.js 11.9.0 | 语法高亮 |

## 已知限制

- QQ 主动消息每月每用户限 4 条，超额发送失败
- 被动回复 60 分钟有效，超时后降级为主动消息
- 用户可在 QQ 客户端关闭机器人主动消息推送
- marked.js 必须锁定 v9.1.6（v17 API 不兼容导致页面空白）

## 开发进度

- [x] **Phase 1：核心链路** — Web ↔ CC 完整交互（对话、权限弹窗、多轮会话、断线重连）
- [x] **Phase 2：QQ 集成** — `/cc` 创建会话 → Web 链接 → QQ 状态通知
- [x] **Resume：断连恢复** — SDK session ID 捕获 + CLI history 读取
- [x] **多项目支持** — projects.json 配置多项目，CC 按项目切换工作目录
- [x] **QQ 通知修复** — 被动回复（msg_id）+ 主动消息（msg_seq）
- [x] **OpenClaw Skill 修复** — nativeSkills 启用 + Skill 触发正常
- [ ] **Phase 3：体验完善** — 会话超时回收、前端项目选择、结果摘要
- [ ] **Phase 4：生产化** — Token 鉴权、pm2 守护、日志持久化、安全加固
