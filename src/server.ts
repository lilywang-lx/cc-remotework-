import { createServer, IncomingMessage, ServerResponse, request as httpRequest } from 'http';
import { readFileSync, existsSync } from 'fs';
import { resolve, extname } from 'path';
import { randomUUID } from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import type { AppConfig } from './config.js';
import { createSession, getSession, getAllSessions } from './session-manager.js';
import { notify } from './qq-notifier.js';

const INVEST_BACKEND = 'http://localhost:8001';

/** 获取最近一个有 sdkSessionId 的会话 ID（用于 resume） */
function getLatestSdkSessionId(): string | null {
  const sessions = getAllSessions();
  // 按历史记录最后时间倒序，找到最近有 sdkSessionId 的
  let latest: { sdkSessionId: string; timestamp: number } | null = null;
  for (const s of sessions) {
    if (s.sdkSessionId && s.history.length > 0) {
      const lastTs = s.history[s.history.length - 1].timestamp;
      if (!latest || lastTs > latest.timestamp) {
        latest = { sdkSessionId: s.sdkSessionId, timestamp: lastTs };
      }
    }
  }
  return latest?.sdkSessionId || null;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

function sendJson(res: ServerResponse, status: number, data: unknown) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function sendFile(res: ServerResponse, filePath: string) {
  if (!existsSync(filePath)) {
    res.writeHead(404);
    res.end('Not Found');
    return;
  }
  const ext = extname(filePath);
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  res.writeHead(200, { 'Content-Type': mime });
  res.end(readFileSync(filePath));
}

export function startServer(config: AppConfig) {
  const publicDir = resolve(process.cwd(), 'public');

  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const path = url.pathname;

    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    // 健康检查
    if (path === '/' && req.method === 'GET') {
      sendJson(res, 200, { status: 'ok', service: 'cc-remotework' });
      return;
    }

    // 项目列表
    if (path === '/api/projects' && req.method === 'GET') {
      sendJson(res, 200, config.projects.map(p => ({ id: p.id, name: p.name })));
      return;
    }

    // 创建会话（from Web）
    if (path === '/api/sessions' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', () => {
        try {
          const { projectId } = JSON.parse(body || '{}');
          const project = config.projects.find(p => p.id === projectId);
          if (!project) {
            sendJson(res, 400, { error: `项目不存在: ${projectId}` });
            return;
          }
          const sessionId = randomUUID().slice(0, 8);
          createSession(sessionId, project.id, project.cwd, config.qq);
          sendJson(res, 200, { sessionId, projectId: project.id, url: `/s/${sessionId}` });
        } catch {
          sendJson(res, 400, { error: '无效请求' });
        }
      });
      return;
    }

    // 创建会话（from QQ Skill）
    // 参数: { openid, prompt?, projectId?, type?: "c2c"|"group", msgId?, resume?: true|string }
    // resume: true → 从 CLI history 读取最新 sessionId
    // resume: "uuid" → 使用指定 sessionId
    // 返回: { sessionId, url, resumed? }
    if (path === '/api/cc' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', async () => {
        try {
          const { openid, prompt, projectId, type, msgId, resume } = JSON.parse(body || '{}');
          if (!openid) {
            sendJson(res, 400, { error: '缺少 openid' });
            return;
          }

          const project = projectId
            ? config.projects.find(p => p.id === projectId)
            : config.projects[0];
          if (!project) {
            sendJson(res, 400, { error: '无可用项目' });
            return;
          }

          // 解析 resume 参数，获取要恢复的 SDK sessionId
          let sdkSessionId: string | undefined;
          if (resume) {
            if (typeof resume === 'string') {
              sdkSessionId = resume;
            } else {
              const cliId = getLatestSdkSessionId();
              if (!cliId) {
                sendJson(res, 400, { error: '无法获取 CLI 会话 ID，history.jsonl 不存在或为空' });
                return;
              }
              sdkSessionId = cliId;
            }
          }

          const sessionId = randomUUID().slice(0, 8);
          const session = createSession(sessionId, project.id, project.cwd, config.qq, sdkSessionId);

          // 记录来源信息
          session.qqSource = { openid, type: type || 'c2c', msgId };

          const url = `${config.baseUrl}/s/${sessionId}`;
          sendJson(res, 200, {
            sessionId,
            url,
            projectId: project.id,
            ...(sdkSessionId ? { resumed: sdkSessionId } : {}),
          });

          // 如果有 prompt，自动发送给 CC（异步，不阻塞响应）
          if (prompt) {
            setImmediate(() => session.sendMessage(prompt));
          }
        } catch {
          sendJson(res, 400, { error: '无效请求' });
        }
      });
      return;
    }

    // QQ 直接消息接口（无需 WebSocket，结果通过 QQ 返回）
    // 参数: { openid, text, type?, msgId?, sessionId?, projectId?, resume?: true|string }
    // sessionId: 可选，提供则继续已有会话，否则创建新会话
    // 返回: { sessionId, continued?: true }
    if (path === '/api/qq-message' && req.method === 'POST') {
      let body = '';
      req.on('data', chunk => body += chunk);
      req.on('end', async () => {
        try {
          const { openid, text, type, msgId, sessionId: providedSessionId, projectId, resume } = JSON.parse(body || '{}');
          if (!openid || !text) {
            sendJson(res, 400, { error: '缺少 openid 或 text' });
            return;
          }

          const project = projectId
            ? config.projects.find(p => p.id === projectId)
            : config.projects[0];
          if (!project) {
            sendJson(res, 400, { error: '无可用项目' });
            return;
          }

          // 查找或创建会话
          let session = providedSessionId ? getSession(providedSessionId) : undefined;
          let isNewSession = false;

          if (!session) {
            // 解析 resume 参数
            let sdkSessionId: string | undefined;
            if (resume) {
              if (typeof resume === 'string') {
                sdkSessionId = resume;
              } else {
                const cliId = getLatestSdkSessionId();
                if (cliId) {
                  sdkSessionId = cliId;
                }
              }
            }

            const newSessionId = providedSessionId || randomUUID().slice(0, 8);
            session = createSession(newSessionId, project.id, project.cwd, config.qq, sdkSessionId);
            isNewSession = true;
          }

          // 设置 QQ 模式
          session.qqOnly = true;
          session.qqSource = { openid, type: type || 'c2c', msgId };

          sendJson(res, 200, { 
            sessionId: session.id, 
            continued: !isNewSession,
          });

          // 异步发送消息给 CC
          setImmediate(() => session!.sendMessage(text));
        } catch {
          sendJson(res, 400, { error: '无效请求' });
        }
      });
      return;
    }

    // invest-research 反向代理
    // /invest → 首页，/api/stock/** /api/reports/** /api/frameworks/** /api/research/** → API
    const isInvestPage = path === '/invest' || path.startsWith('/invest/');
    const isInvestApi = path.startsWith('/api/stock/') || path.startsWith('/api/reports')
      || path.startsWith('/api/frameworks') || path.startsWith('/api/research');

    if (isInvestPage || isInvestApi) {
      const targetPath = isInvestPage
        ? (path === '/invest' ? '/' : path.slice('/invest'.length))
        : path;
      const targetUrl = new URL(targetPath + url.search, INVEST_BACKEND);

      const proxyReq = httpRequest(targetUrl, {
        method: req.method,
        headers: { ...req.headers, host: targetUrl.host },
      }, (proxyRes) => {
        res.writeHead(proxyRes.statusCode || 500, proxyRes.headers);
        proxyRes.pipe(res);
      });

      proxyReq.on('error', () => {
        sendJson(res, 502, { error: 'invest-research 服务不可用' });
      });

      req.pipe(proxyReq);
      return;
    }

    // 会话页面
    if (path.startsWith('/s/')) {
      sendFile(res, resolve(publicDir, 'index.html'));
      return;
    }

    // 静态文件
    const staticPath = resolve(publicDir, path.slice(1));
    if (staticPath.startsWith(publicDir)) {
      sendFile(res, staticPath);
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  // WebSocket
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url || '/', `http://${req.headers.host}`);
    const match = url.pathname.match(/^\/ws\/(.+)$/);
    if (!match) {
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      const sessionId = match[1];
      handleWebSocket(ws, sessionId, config);
    });
  });

  server.listen(config.port, config.host, () => {
    console.log(`CC-RemoteWork 服务启动: http://${config.host}:${config.port}`);
  });

  return server;
}

function handleWebSocket(ws: WebSocket, sessionId: string, config: AppConfig) {
  console.log(`[WS] 连接: ${sessionId}`);
  let session = getSession(sessionId);

  // 如果会话不存在，用默认项目创建
  if (!session) {
    const defaultProject = config.projects[0];
    if (defaultProject) {
      session = createSession(sessionId, defaultProject.id, defaultProject.cwd, config.qq);
    } else {
      ws.send(JSON.stringify({ type: 'error', message: '没有可用项目' }));
      ws.close();
      return;
    }
  }

  session.attachWebSocket(ws);

  ws.on('message', (raw) => {
    try {
      const msg = JSON.parse(raw.toString());

      if (msg.type === 'user_message' && msg.text) {
        console.log(`[WS] 收到消息: ${msg.text.slice(0, 50)}`);
        session!.sendMessage(msg.text);
      } else if (msg.type === 'permission_response') {
        console.log(`[WS] 权限响应: ${msg.requestId} allowed=${msg.allowed}`);
        session!.resolvePermission(msg.requestId, msg.allowed);
      }
    } catch {
      // ignore invalid messages
    }
  });

  ws.on('close', () => {
    console.log(`[WS] 断开: ${sessionId}`);
    session!.detachWebSocket();
  });
}
