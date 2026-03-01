import { query } from '@anthropic-ai/claude-agent-sdk';

const sessionId = 'eb05692a-d397-4e9b-9901-683684ee054c';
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
    if (msg.type === 'assistant' && msg.message?.content) {
      for (const block of msg.message.content) {
        if (block.type === 'text') {
          process.stdout.write(block.text);
        }
      }
    } else if (msg.type === 'result') {
      console.log('\n\n=== Result ===');
      console.log('subtype:', msg.subtype);
      if (msg.result) console.log('result:', msg.result.slice(0, 200));
    }
  }
} catch (err) {
  console.error('Error:', err.message);
  console.error('Stack:', err.stack?.split('\n').slice(0, 5).join('\n'));
}
