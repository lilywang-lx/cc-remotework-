import WebSocket from 'ws';

const sessionId = '8bb5bde0';
const ws = new WebSocket(`ws://localhost:3399/ws/${sessionId}`);
let fullText = '';
let done = false;

ws.on('open', () => {
  console.log('[WS] 已连接');
});

ws.on('message', (raw) => {
  const msg = JSON.parse(raw.toString());
  
  if (msg.type === 'connected') {
    console.log(`[WS] 会话就绪: ${msg.sessionId}`);
    // 发送测试消息
    console.log('[WS] 发送: "我们刚才在做什么任务？简短回答"');
    ws.send(JSON.stringify({ type: 'user_message', text: '我们刚才在做什么任务？简短回答' }));
  } else if (msg.type === 'assistant_text') {
    fullText += msg.text;
    process.stdout.write(msg.text);
  } else if (msg.type === 'turn_end') {
    console.log('\n\n[WS] === 回复结束 ===');
    console.log(`[WS] subtype: ${msg.subtype}`);
    console.log(`[WS] cost: $${msg.cost_usd?.toFixed(3) || '?'}`);
    done = true;
    ws.close();
  } else if (msg.type === 'tool_use') {
    console.log(`[WS] 工具调用: ${msg.tool}`);
  } else if (msg.type === 'error') {
    console.error(`[WS] 错误: ${msg.message}`);
    ws.close();
  } else if (msg.type === 'permission_request') {
    console.log(`[WS] 权限请求: ${msg.tool} → 自动允许`);
    ws.send(JSON.stringify({ type: 'permission_response', requestId: msg.requestId, allowed: true }));
  } else if (msg.type !== 'status' && msg.type !== 'history') {
    console.log(`[WS] ${msg.type}:`, JSON.stringify(msg).slice(0, 100));
  }
});

ws.on('close', () => {
  console.log('[WS] 连接关闭');
  process.exit(done ? 0 : 1);
});

ws.on('error', (err) => {
  console.error('[WS] 连接错误:', err.message);
  process.exit(1);
});

// 5分钟超时
setTimeout(() => {
  console.log('\n[WS] 超时退出');
  ws.close();
  process.exit(1);
}, 300000);
