import { query } from '@anthropic-ai/claude-agent-sdk';

// 用已结束的旧会话
const sessionId = 'e2e8687c-1b54-461c-aaf4-a448facaf123';
console.log(`测试 resume sessionId: ${sessionId}`);

try {
  const q = query({
    prompt: '我们刚才在做什么？简短回答',
    options: {
      cwd: '/root/cc-remotework',
      resume: sessionId,
      maxTurns: 3,
      maxBudgetUsd: 0.5,
      permissionMode: 'default',
      tools: { type: 'preset', preset: 'claude_code' },
    },
  });

  for await (const msg of q) {
    if ('session_id' in msg && msg.session_id) {
      console.log(`[session_id captured: ${msg.session_id}]`);
    }
    if (msg.type === 'assistant' && msg.message?.content) {
      for (const block of msg.message.content) {
        if (block.type === 'text') {
          process.stdout.write(block.text);
        }
      }
    } else if (msg.type === 'result') {
      console.log('\n\n=== Result ===');
      console.log('subtype:', msg.subtype);
      if (msg.result) console.log('result:', msg.result.slice(0, 300));
    }
  }
} catch (err) {
  console.error('Error:', err.message);
}
