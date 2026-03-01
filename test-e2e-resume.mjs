import WebSocket from 'ws';

const BASE = 'http://localhost:3399';

// Step 1: 创建会话
console.log('=== Step 1: 创建会话 ===');
const createRes = await fetch(`${BASE}/api/cc`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ projectId: 'cc-remotework', openid: 'test-resume' }),
});
const { sessionId, url } = await createRes.json();
console.log(`sessionId: ${sessionId}, url: ${url}`);

// Step 2: 连接 WebSocket 等待完成
console.log('\n=== Step 2: WebSocket 等结果 ===');
const sdkSessionId = await new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://localhost:3399/ws/${sessionId}`);
  let capturedSdkSessionId = null;
  let textBuf = '';

  const timeout = setTimeout(() => {
    ws.close();
    reject(new Error('超时 60s'));
  }, 60000);

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());

    if (msg.type === 'connected') {
      console.log(`  connected, projectName: ${msg.projectName}`);
      // 连接后发消息
      ws.send(JSON.stringify({ type: 'user_message', text: '请回复"测试成功"两个字' }));
    } else if (msg.type === 'assistant_text') {
      textBuf += msg.text;
      process.stdout.write(msg.text);
    } else if (msg.type === 'turn_end') {
      console.log(`\n  turn_end: subtype=${msg.subtype}, cost=$${msg.cost_usd?.toFixed(3)}`);
      clearTimeout(timeout);
      ws.close();
    } else if (msg.type === 'permission_request') {
      console.log(`  permission: ${msg.tool} → auto allow`);
      ws.send(JSON.stringify({ type: 'permission_response', requestId: msg.requestId, allowed: true }));
    } else if (msg.type === 'status') {
      // skip
    } else {
      console.log(`  [${msg.type}]`, JSON.stringify(msg).slice(0, 100));
    }
  });

  ws.on('close', () => {
    // 获取 session 的 sdkSessionId — 通过查看 history.jsonl
    setTimeout(async () => {
      try {
        const fs = await import('fs');
        const os = await import('os');
        const path = await import('path');
        const histPath = path.join(os.homedir(), '.claude', 'history.jsonl');
        const data = fs.readFileSync(histPath, 'utf-8');
        const lines = data.trimEnd().split('\n');
        const last = JSON.parse(lines[lines.length - 1]);
        console.log(`\n  最新 CLI sessionId: ${last.sessionId}`);
        resolve(last.sessionId);
      } catch (e) {
        console.error('读取 history.jsonl 失败:', e.message);
        resolve(null);
      }
    }, 1000);
  });

  ws.on('error', (err) => {
    clearTimeout(timeout);
    reject(err);
  });
});

if (!sdkSessionId) {
  console.error('未获取到 sdkSessionId，无法测试 resume');
  process.exit(1);
}

// Step 3: 用 resume 创建新会话
console.log('\n=== Step 3: Resume 测试 ===');
const resumeRes = await fetch(`${BASE}/api/cc`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    projectId: 'cc-remotework',
    openid: 'test-resume',
    resume: true,  // 自动从 history.jsonl 获取
  }),
});
const resumeData = await resumeRes.json();
console.log('resume API 响应:', resumeData);

if (!resumeData.resumed) {
  console.error('❌ resume 未生效');
  process.exit(1);
}

// Step 4: 连 WS 发消息测试 resume
console.log('\n=== Step 4: 发消息验证 resume ===');
await new Promise((resolve, reject) => {
  const ws = new WebSocket(`ws://localhost:3399/ws/${resumeData.sessionId}`);
  let textBuf = '';

  const timeout = setTimeout(() => {
    ws.close();
    reject(new Error('resume 超时 60s'));
  }, 60000);

  ws.on('open', () => {
    ws.send(JSON.stringify({ type: 'user_message', text: '我刚才让你回复什么？请简短回答' }));
  });

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());

    if (msg.type === 'assistant_text') {
      textBuf += msg.text;
      process.stdout.write(msg.text);
    } else if (msg.type === 'turn_end') {
      console.log(`\n  turn_end: subtype=${msg.subtype}, cost=$${msg.cost_usd?.toFixed(3)}`);
      clearTimeout(timeout);
      ws.close();

      if (msg.subtype === 'success') {
        console.log('\n✅ Resume E2E 测试通过！');
      } else {
        console.log('\n❌ Resume 失败:', msg.subtype);
      }
      resolve();
    } else if (msg.type === 'permission_request') {
      ws.send(JSON.stringify({ type: 'permission_response', requestId: msg.requestId, allowed: true }));
    } else if (msg.type === 'error') {
      console.error('  error:', msg.message);
    }
  });

  ws.on('error', (err) => {
    clearTimeout(timeout);
    reject(err);
  });
});
