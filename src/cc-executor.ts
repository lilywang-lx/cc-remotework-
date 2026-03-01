import { query } from '@anthropic-ai/claude-agent-sdk';
import type { SDKMessage, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';

export interface RunQueryOptions {
  prompt: string;
  cwd: string;
  resume?: string;
  abortSignal?: AbortSignal;
  onText: (text: string) => void;
  onToolUse: (tool: string, input: Record<string, unknown>) => void;
  onPermissionRequest: (
    requestId: string,
    tool: string,
    input: Record<string, unknown>,
    decisionReason?: string
  ) => Promise<boolean>;
  onSessionId: (sessionId: string) => void;
  onResult: (result: SDKResultMessage) => void;
}

export async function runQuery(opts: RunQueryOptions): Promise<void> {
  let sessionIdCaptured = false;

  const q = query({
    prompt: opts.prompt,
    options: {
      cwd: opts.cwd,
      resume: opts.resume,
      maxTurns: 30,
      maxBudgetUsd: 1.0,
      permissionMode: 'default',
      tools: { type: 'preset', preset: 'claude_code' },
      abortController: opts.abortSignal ? { signal: opts.abortSignal, abort() {} } as any : undefined,
      canUseTool: async (toolName, input, options) => {
        const requestId = options.toolUseID;
        console.log(`[canUseTool] ${toolName} requestId=${requestId}`);
        const allowed = await opts.onPermissionRequest(
          requestId,
          toolName,
          input,
          options.decisionReason
        );
        if (allowed) {
          return { behavior: 'allow' as const, updatedInput: input, toolUseID: requestId };
        }
        return { behavior: 'deny' as const, message: '用户拒绝了此操作', toolUseID: requestId };
      },
      stderr: (data: string) => {
        const s = data.trim();
        if (s) console.error('[CC stderr]', s.slice(0, 500));
      },
      env: Object.fromEntries(
        Object.entries(process.env).filter(
          ([k]) => !k.startsWith('CLAUDE') && k !== 'CLAUDECODE'
        )
      ),
    },
  });

  for await (const msg of q) {
    // 捕获 session_id
    if (!sessionIdCaptured && 'session_id' in msg && msg.session_id) {
      sessionIdCaptured = true;
      opts.onSessionId(msg.session_id);
    }

    if (msg.type === 'assistant') {
      if (msg.message?.content) {
        for (const block of msg.message.content) {
          if (block.type === 'text') {
            opts.onText(block.text);
          } else if (block.type === 'tool_use') {
            opts.onToolUse(block.name, block.input as Record<string, unknown>);
          }
        }
      }
    } else if (msg.type === 'result') {
      opts.onResult(msg as SDKResultMessage);
    }
  }
}
