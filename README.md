# CC-RemoteWork

> 通过手机 QQ 发指令，在 Web 页面上与 Claude Code 实时交互的远程开发平台

## 项目定位

解决一个核心痛点：**不在电脑前时，也能通过手机完整地使用 Claude Code 进行开发工作**。

不是简单的"发指令-收结果"，而是和现在 SSH 终端里一样的**完整交互体验**：看到实时输出、确认操作、查看代码变更、多轮对话。

## 架构概览

```
┌─────────────────────────────────────────────────────────┐
│  手机端                                                  │
│                                                         │
│  ┌──────────┐         ┌─────────────────────────────┐   │
│  │  QQ 对话  │         │  Web 页面（手机浏览器）       │   │
│  │          │         │                             │   │
│  │ • 发起任务 │ ──链接──→│ • CC 实时输出流              │   │
│  │ • 选择项目 │         │ • 代码高亮 / Diff 展示       │   │
│  │ • 状态通知 │         │ • 确认/拒绝/中断 按钮        │   │
│  │ • 简单确认 │         │ • 多轮对话输入框             │   │
│  └──────────┘         │ • 完整对话历史               │   │
│                       └─────────────────────────────┘   │
└─────────────────────────┬───────────────────────────────┘
                          │
                          │ HTTPS + WebSocket
                          │
┌─────────────────────────┴───────────────────────────────┐
│  服务器 (43.139.13.161)                                  │
│                                                         │
│  ┌───────────────────────────────────────────────────┐  │
│  │              cc-remotework 服务                     │  │
│  │                                                   │  │
│  │  ┌─────────────┐  ┌──────────┐  ┌─────────────┐  │  │
│  │  │ Web Server   │  │ 会话管理  │  │ QQ 通知模块  │  │  │
│  │  │ HTTP + WS    │  │          │  │             │  │  │
│  │  │ • 页面渲染   │  │ • 项目   │  │ • 发链接    │  │  │
│  │  │ • WebSocket  │  │   上下文  │  │ • 发摘要    │  │  │
│  │  │   双向通信   │  │ • 记忆   │  │ • 状态通知  │  │  │
│  │  │ • Token鉴权  │  │   加载   │  │             │  │  │
│  │  └──────┬──────┘  │ • 生命   │  └──────┬──────┘  │  │
│  │         │         │   周期   │         │         │  │
│  │         │         └────┬─────┘         │         │  │
│  │         └──────────────┼───────────────┘         │  │
│  │                        │                          │  │
│  │              ┌─────────┴──────────┐               │  │
│  │              │  Agent SDK 执行层   │               │  │
│  │              │                    │               │  │
│  │              │ • createSession()  │               │  │
│  │              │ • stream() 流式输出 │               │  │
│  │              │ • canUseTool 拦截  │               │  │
│  │              │ • 多轮 send()     │               │  │
│  │              └────────────────────┘               │  │
│  └───────────────────────────────────────────────────┘  │
│                                                         │
│  ┌───────────────────┐                                  │
│  │ OpenClaw + QQ Bot  │ ← cc-remotework 调用其 API 发QQ │
│  │ (已有，独立运行)    │                                  │
│  └───────────────────┘                                  │
└─────────────────────────────────────────────────────────┘
```

## 核心功能

### F1：项目选择与会话创建

用户通过 QQ 发 `/cc`，系统展示可用项目列表（从配置读取），用户选择后：
1. 创建 Agent SDK session，cwd 设为项目目录
2. 加载项目记忆文件（current-task.md、CLAUDE.md 等）作为上下文
3. 生成 Web 页面链接，发回 QQ
4. 用户打开链接，进入完整交互界面

### F2：Web 实时交互页面

核心体验，等同于当前 SSH 终端里的 Claude Code：
- **实时输出流**：CC 的回复逐字/逐块显示（通过 WebSocket 推送 stream 事件）
- **用户输入**：输入框发送消息，等同于在终端里打字
- **工具确认**：CC 要执行操作时，页面弹出确认卡片（工具名、参数、[允许]/[拒绝]）
- **代码展示**：代码块语法高亮，文件变更 Diff 展示
- **对话历史**：完整的多轮对话滚动显示

### F3：QQ 通知与简单交互

QQ 端负责轻量级交互：
- 发起任务 / 选择项目
- 收到状态通知（"任务开始"、"需要确认"、"任务完成"）
- 简单确认（对于不想打开页面的场景）
- 接收结果摘要 + Web 链接

### F4：会话管理

- **按项目隔离**：每个项目独立 session，上下文不串
- **会话持久化**：session ID 持久存储，断连后可恢复（Agent SDK 的 resumeSession）
- **超时策略**：空闲 30 分钟自动挂起（释放 CC 进程），用户回来后自动恢复
- **手动控制**：用户可以"新建对话"/"切换项目"/"结束会话"

### F5：安全

- **Token URL 鉴权**：每个 session 生成唯一 token（`/s/{random}`），知道链接才能访问
- **Token 过期**：24 小时无活动自动失效
- **用户白名单**：只有指定 QQ OpenID 可以使用
- **操作分级**：安全操作（Read/Grep）自动放行，危险操作（Bash/Write/Edit）通过 canUseTool 拦截确认

## 技术栈

| 组件 | 技术 | 说明 |
|------|------|------|
| 运行时 | Node.js 22 | 和 Claude Code 一致 |
| CC 驱动 | @anthropic-ai/claude-agent-sdk | POC 已验证 |
| Web 服务 | 原生 HTTP + ws 库 | 轻量，不引入框架 |
| 前端页面 | 纯 HTML + CSS + JS | 手机优先，不用框架 |
| 代码高亮 | highlight.js | 轻量级语法高亮 |
| Markdown | marked | Markdown → HTML |
| QQ 通知 | 调用 OpenClaw Gateway API | 复用现有 QQ Bot 通道 |
| 进程管理 | pm2 | 守护进程 + 日志 |

## 项目配置（projects.json）

```json
{
  "projects": [
    {
      "id": "cc-remotework",
      "name": "CC-RemoteWork",
      "cwd": "/root/cc-remotework",
      "description": "QQ→CC 远程开发平台",
      "memoryFiles": ["current-task.md"]
    },
    {
      "id": "invest-research",
      "name": "投研分析系统",
      "cwd": "/root/invest-research",
      "description": "AI 投资研究分析"
    },
    {
      "id": "qqbot",
      "name": "QQ Bot 插件",
      "cwd": "/root/.openclaw/extensions/qqbot",
      "description": "OpenClaw QQ Bot"
    }
  ],
  "security": {
    "allowedOpenIds": ["你的QQ OpenID"],
    "tokenExpireHours": 24,
    "sessionIdleMinutes": 30
  },
  "server": {
    "port": 3399,
    "host": "0.0.0.0"
  }
}
```

## 用户流程

### 流程 1：发起新任务

```
1. QQ: /cc
2. QQ Bot → cc-remotework API: 创建会话请求
3. cc-remotework → QQ:
   "选择项目：
    [1] CC-RemoteWork（进行中：架构设计）
    [2] 投研分析系统
    [3] QQ Bot 插件"
4. 用户: 1
5. cc-remotework:
   - 创建 Agent SDK session（cwd=/root/cc-remotework）
   - 注入项目上下文和记忆
   - 生成 token URL
6. cc-remotework → QQ:
   "已进入 CC-RemoteWork 项目
    上次进度：Agent SDK POC 验证通过
    👉 打开工作台: http://43.139.13.161:3399/s/a1b2c3..."
7. 用户打开链接 → Web 页面加载，WebSocket 连接
8. 用户在 Web 页面输入需求，开始交互
```

### 流程 2：断连恢复

```
1. 用户关闭了页面（或网络断开）
2. cc-remotework: session 保持活跃（30分钟内）
3. 用户重新打开链接 → 恢复对话历史 + WebSocket 重连
4. 或: QQ 发 /cc → 检测到活跃 session → 直接发送链接
```

### 流程 3：canUseTool 确认

```
1. CC 准备写文件 → canUseTool 触发
2. cc-remotework → Web 页面(WebSocket):
   {
     type: "permission_request",
     tool: "Write",
     input: { file_path: "/root/xx/src/app.ts", content: "..." },
     requestId: "xxx"
   }
3. Web 页面显示确认卡片:
   ┌─────────────────────────────┐
   │ ⚠️ CC 请求写入文件            │
   │ 📄 /root/xx/src/app.ts      │
   │ [查看内容变更]               │
   │                             │
   │   [✅ 允许]    [❌ 拒绝]     │
   └─────────────────────────────┘
4. 用户点击 → WebSocket 回传 → canUseTool resolve
5. 同时可选 → QQ 也发一条通知（用户可在 QQ 里快速确认）
```

## 目录结构

```
cc-remotework/
├── README.md              ← 本文件
├── package.json
├── projects.json           ← 项目配置
├── src/
│   ├── index.ts            ← 入口，启动服务
│   ├── server.ts           ← HTTP + WebSocket 服务
│   ├── session-manager.ts  ← 会话生命周期管理
│   ├── cc-executor.ts      ← Agent SDK 封装
│   ├── qq-notifier.ts      ← QQ 消息通知（调 OpenClaw API）
│   └── auth.ts             ← Token 鉴权
├── public/
│   ├── index.html          ← Web 交互页面
│   ├── style.css           ← 样式（手机优先）
│   └── app.js              ← 前端 WebSocket + UI 逻辑
└── poc/                    ← 已验证的 POC 代码
    ├── test2-canuse.mjs
    ├── test5-dangerous.mjs
    └── test6-session.mjs
```

## 实施计划

### Phase 1：核心链路（先跑通）
1. Web 服务 + WebSocket 基础通信
2. Agent SDK session 管理（创建/stream/send）
3. Web 页面：对话输入 + 实时输出显示
4. canUseTool → WebSocket → 页面确认按钮 → 回传

### Phase 2：QQ 集成
5. QQ 通知模块（调 OpenClaw API 发消息）
6. `/cc` 命令入口 → 项目选择 → 生成链接

### Phase 3：体验完善
7. 代码高亮 + Markdown 渲染
8. 断连恢复 + 会话持久化
9. 会话超时自动挂起/恢复

### Phase 4：生产化
10. Token 鉴权 + 安全加固
11. pm2 部署 + 日志
12. 错误处理 + 边界情况
