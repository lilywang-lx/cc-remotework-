import { EventEmitter } from 'events';
import type { WebSocket } from 'ws';
import { runQuery } from './cc-executor.js';
import { notify, type QQConfig } from './qq-notifier.js';

export interface HistoryEntry {
  role: 'user' | 'assistant' | 'tool' | 'system';
  content: string;
  timestamp: number;
  meta?: Record<string, unknown>;
}

interface PendingPermission {
  resolve: (allowed: boolean) => void;
  tool: string;
  input: Record<string, unknown>;
}

export class Session extends EventEmitter {
  id: string;
  projectId: string;
  projectCwd: string;
  sdkSessionId: string | null = null;
  status: 'idle' | 'running' | 'waiting_permission' = 'idle';
  ws: WebSocket | null = null;
  history: HistoryEntry[] = [];
  qqConfig: QQConfig | null = null;
  qqSource: { openid: string; type: 'c2c' | 'group'; msgId?: string } | null = null;
  /** QQ 直接对话模式：不走 WebSocket，结果通过 QQ 发送 */
  qqOnly: boolean = false;
  /** QQ 模式下权限处理策略：auto-allow | auto-deny | ask（默认 auto-allow） */
  qqPermissionStrategy: 'auto-allow' | 'auto-deny' = 'auto-allow';
  /** 累积的文本输出（用于 QQ 模式） */
  private qqBuffer: string = '';
  private pendingPermissions = new Map<string, PendingPermission>();
  private queryAbort: AbortController | null = null;

  constructor(id: string, projectId: string, projectCwd: string, qqConfig?: QQConfig) {
    super();
    this.id = id;
    this.projectId = projectId;
    this.projectCwd = projectCwd;
    this.qqConfig = qqConfig || null;
  }

  attachWebSocket(ws: WebSocket) {
    this.ws = ws;
    this.send({ type: 'connected', sessionId: this.id, projectName: this.projectId });
    this.send({ type: 'status', status: this.status });
    // 发送历史记录供断线重连恢复
    if (this.history.length > 0) {
      this.send({ type: 'history', entries: this.history });
    }
  }

  detachWebSocket() {
    this.ws = null;
  }

  send(data: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === 1) {
      this.ws.send(JSON.stringify(data));
    }
  }

  addHistory(entry: HistoryEntry) {
    this.history.push(entry);
  }

  setStatus(status: 'idle' | 'running' | 'waiting_permission') {
    this.status = status;
    this.send({ type: 'status', status });
  }

  /** QQ 通知的目标：优先用 qqSource（来自 Skill 的调用者），否则用全局配置 */
  private getQQTarget(): { openid: string; type: 'c2c' | 'group' } | undefined {
    if (this.qqSource) {
      return { openid: this.qqSource.openid, type: this.qqSource.type };
    }
    if (this.qqConfig?.notifyTarget) {
      return { openid: this.qqConfig.notifyTarget, type: this.qqConfig.notifyType || 'c2c' };
    }
    return undefined;
  }

  /** 发送 QQ 通知（静默失败）
   *  第一次发送时优先用 msgId（被动回复，60分钟有效），用完后走主动消息
   */
  private qqNotify(text: string) {
    if (!this.qqConfig) return;
    const target = this.getQQTarget();
    if (!target) return;
    // 附带 msgId 用于被动回复
    const msgId = this.qqSource?.msgId;
    notify(this.qqConfig, text, { ...target, msgId }).catch(() => {});
    // 被动回复的 msgId 只能用一次（后续走主动消息）
    if (msgId && this.qqSource) {
      this.qqSource.msgId = undefined;
    }
  }

  async sendMessage(text: string) {
    if (this.status === 'running') {
      this.send({ type: 'error', message: '上一条消息还在处理中' });
      return;
    }

    this.addHistory({ role: 'user', content: text, timestamp: Date.now() });
    this.setStatus('running');
    const startTime = Date.now();

    try {
      const abort = new AbortController();
      this.queryAbort = abort;

      // QQ 模式：重置缓冲区
      if (this.qqOnly) {
        this.qqBuffer = '';
        if (text.length > 100) {
          this.qqNotify(`🤖 CC 正在处理: ${text.slice(0, 50)}...`);
        } else {
          this.qqNotify(`🤖 CC 正在处理: ${text}`);
        }
      }

      await runQuery({
        prompt: text,
        cwd: this.projectCwd,
        resume: this.sdkSessionId || undefined,
        abortSignal: abort.signal,
        onText: (text) => {
          // WebSocket 模式
          if (!this.qqOnly) {
            this.send({ type: 'assistant_text', text });
          } else {
            // QQ 模式：累积到缓冲区
            this.qqBuffer += text;
            // 超过一定长度分片发送
            if (this.qqBuffer.length > 500) {
              this.qqNotify(`📝 ${this.qqBuffer.slice(0, 500)}`);
              this.qqBuffer = this.qqBuffer.slice(500);
            }
          }
        },
        onToolUse: (tool, input) => {
          this.send({ type: 'tool_use', tool, input });
          this.addHistory({
            role: 'tool',
            content: `${tool}: ${JSON.stringify(input).slice(0, 200)}`,
            timestamp: Date.now(),
            meta: { tool, input },
          });
          // QQ 模式：通知工具调用
          if (this.qqOnly) {
            this.qqNotify(`🔧 执行: ${tool}`);
          }
        },
        onPermissionRequest: async (requestId, tool, input, decisionReason) => {
          // QQ 模式：根据策略自动处理权限
          if (this.qqOnly) {
            const allowed = this.qqPermissionStrategy === 'auto-allow';
            this.qqNotify(`⚠️ ${allowed ? '自动允许' : '自动拒绝'}: ${tool}`);
            return allowed;
          }
          return this.requestPermission(requestId, tool, input, decisionReason);
        },
        onSessionId: (sessionId) => {
          if (!this.sdkSessionId) {
            this.sdkSessionId = sessionId;
          }
        },
        onResult: (result) => {
          const durationSec = ((Date.now() - startTime) / 1000).toFixed(1);
          const costStr = result.total_cost_usd != null ? `$${result.total_cost_usd.toFixed(2)}` : '';

          this.send({
            type: 'turn_end',
            subtype: result.subtype,
            result: result.subtype === 'success' ? result.result : undefined,
            cost_usd: result.total_cost_usd,
            duration_ms: result.duration_ms,
          });

          if (result.subtype === 'success' && result.result) {
            this.addHistory({
              role: 'assistant',
              content: result.result,
              timestamp: Date.now(),
              meta: { cost_usd: result.total_cost_usd, duration_ms: result.duration_ms },
            });

            // QQ 模式：发送完整结果
            if (this.qqOnly) {
              // 先发缓冲区剩余内容
              if (this.qqBuffer) {
                this.qqNotify(`📝 ${this.qqBuffer}`);
                this.qqBuffer = '';
              }
              // 发最终结果（截断过长内容）
              const resultText = result.result.length > 1500 
                ? result.result.slice(0, 1500) + '...\n(结果过长已截断)'
                : result.result;
              this.qqNotify(`✅ 完成（${durationSec}s${costStr ? '，' + costStr : ''}）\n\n${resultText}`);
            } else {
              // WebSocket 模式
              this.qqNotify(`✅ CC 完成（${durationSec}s${costStr ? '，' + costStr : ''}）`);
            }
          } else if (result.subtype !== 'success') {
            // QQ 通知：出错
            this.qqNotify(`❌ CC 出错`);
          }
        },
      });
    } catch (err: any) {
      console.error(`[Session ${this.id}] 错误:`, err.message || err);
      this.send({ type: 'error', message: err.message || 'Unknown error' });
      if (this.qqOnly) {
        this.qqNotify(`❌ CC 出错: ${(err.message || '').slice(0, 100)}`);
      } else {
        this.qqNotify(`❌ CC 出错: ${(err.message || '').slice(0, 50)}`);
      }
    } finally {
      this.queryAbort = null;
      this.setStatus('idle');
    }
  }

  private requestPermission(
    requestId: string,
    tool: string,
    input: Record<string, unknown>,
    decisionReason?: string
  ): Promise<boolean> {
    return new Promise((resolve) => {
      this.pendingPermissions.set(requestId, { resolve, tool, input });
      this.setStatus('waiting_permission');
      this.send({
        type: 'permission_request',
        requestId,
        tool,
        input,
        reason: decisionReason,
      });
      // QQ 通知：需要权限确认
      this.qqNotify(`⚠️ CC 需要确认: ${tool}`);
    });
  }

  resolvePermission(requestId: string, allowed: boolean) {
    const pending = this.pendingPermissions.get(requestId);
    if (pending) {
      this.pendingPermissions.delete(requestId);
      if (this.pendingPermissions.size === 0) {
        this.setStatus('running');
      }
      pending.resolve(allowed);
    }
  }
}

// 全局会话存储
const sessions = new Map<string, Session>();

export function createSession(id: string, projectId: string, projectCwd: string, qqConfig?: QQConfig, sdkSessionId?: string): Session {
  const session = new Session(id, projectId, projectCwd, qqConfig);
  if (sdkSessionId) {
    session.sdkSessionId = sdkSessionId;
  }
  sessions.set(id, session);
  return session;
}

export function getSession(id: string): Session | undefined {
  return sessions.get(id);
}

export function getAllSessions(): Session[] {
  return Array.from(sessions.values());
}
