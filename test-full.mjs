/**
 * CC-RemoteWork 正式测试
 * 覆盖: 健康检查、项目列表、创建会话、WebSocket 通信、Resume、前端页面
 */
import WebSocket from 'ws';

const BASE = 'http://localhost:3399';
let passed = 0;
let failed = 0;

function ok(name) { passed++; console.log(`  ✅ ${name}`); }
function fail(name, reason) { failed++; console.error(`  ❌ ${name}: ${reason}`); }

async function fetchJson(path, opts) {
  const res = await fetch(`${BASE}${path}`, opts);
  return { status: res.status, data: await res.json() };
}

// ═══════════════ 1. API 基础测试 ═══════════════
console.log('\n═══ 1. API 基础测试 ═══');

// 1.1 健康检查
{
  const { status, data } = await fetchJson('/');
  status === 200 && data.status === 'ok' ? ok('健康检查') : fail('健康检查', JSON.stringify(data));
}

// 1.2 项目列表
{
  const { data } = await fetchJson('/api/projects');
  Array.isArray(data) && data.length > 0 && data[0].id
    ? ok('项目列表')
    : fail('项目列表', JSON.stringify(data));
}

// 1.3 创建会话 - Web 方式
{
  const { status, data } = await fetchJson('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: 'cc-remotework' }),
  });
  status === 200 && data.sessionId
    ? ok('创建会话(Web)')
    : fail('创建会话(Web)', JSON.stringify(data));
}

// 1.4 创建会话 - QQ 方式
{
  const { status, data } = await fetchJson('/api/cc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: 'cc-remotework', openid: 'test-formal' }),
  });
  status === 200 && data.sessionId && data.url
    ? ok('创建会话(QQ)')
    : fail('创建会话(QQ)', JSON.stringify(data));
}

// 1.5 参数校验 - 缺少 openid
{
  const { status, data } = await fetchJson('/api/cc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: 'cc-remotework' }),
  });
  status === 400 && data.error
    ? ok('参数校验(缺 openid)')
    : fail('参数校验(缺 openid)', JSON.stringify(data));
}

// 1.6 参数校验 - 无效项目
{
  const { status, data } = await fetchJson('/api/cc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: 'nonexistent', openid: 'test' }),
  });
  status === 400 && data.error
    ? ok('参数校验(无效项目)')
    : fail('参数校验(无效项目)', JSON.stringify(data));
}

// ═══════════════ 2. 前端页面测试 ═══════════════
console.log('\n═══ 2. 前端页面测试 ═══');

{
  const res = await fetch(`${BASE}/s/test-session`);
  res.status === 200 && (await res.text()).includes('<html')
    ? ok('会话页面可访问')
    : fail('会话页面', `status=${res.status}`);
}

// ═══════════════ 3. WebSocket + CC 完整流程 ═══════════════
console.log('\n═══ 3. WebSocket + Claude Code 完整流程 ═══');

const wsSessionId = await (async () => {
  // 创建会话
  const { data } = await fetchJson('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: 'cc-remotework' }),
  });
  return data.sessionId;
})();

const ccResult = await new Promise((resolve) => {
  const ws = new WebSocket(`ws://localhost:3399/ws/${wsSessionId}`);
  const result = { connected: false, gotText: false, gotEnd: false, text: '', subtype: '', cost: 0 };

  const timeout = setTimeout(() => {
    ws.close();
    resolve({ ...result, error: '超时 90s' });
  }, 90000);

  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());

    if (msg.type === 'connected') {
      result.connected = true;
      // 发一条简单消息
      ws.send(JSON.stringify({ type: 'user_message', text: '请直接回复数字 42，不要任何其他文字' }));
    } else if (msg.type === 'assistant_text') {
      result.gotText = true;
      result.text += msg.text;
    } else if (msg.type === 'turn_end') {
      result.gotEnd = true;
      result.subtype = msg.subtype;
      result.cost = msg.cost_usd;
      clearTimeout(timeout);
      ws.close();
      resolve(result);
    } else if (msg.type === 'error') {
      clearTimeout(timeout);
      ws.close();
      resolve({ ...result, error: msg.message });
    } else if (msg.type === 'permission_request') {
      ws.send(JSON.stringify({ type: 'permission_response', requestId: msg.requestId, allowed: true }));
    }
  });

  ws.on('error', (err) => {
    clearTimeout(timeout);
    resolve({ ...result, error: err.message });
  });
});

if (ccResult.error) {
  fail('WebSocket 通信', ccResult.error);
} else {
  ccResult.connected ? ok('WebSocket 连接') : fail('WebSocket 连接', '未收到 connected');
  ccResult.gotText ? ok('CC 文本输出') : fail('CC 文本输出', '未收到文本');
  ccResult.subtype === 'success' ? ok('CC 执行成功') : fail('CC 执行', `subtype=${ccResult.subtype}`);
  ccResult.text.includes('42') ? ok('CC 回复正确(含42)') : fail('CC 回复内容', `text="${ccResult.text}"`);
  ccResult.cost > 0 ? ok('费用统计') : fail('费用统计', `cost=${ccResult.cost}`);
  console.log(`    回复: "${ccResult.text.trim()}", 费用: $${ccResult.cost?.toFixed(4)}`);
}

// ═══════════════ 4. Resume 测试 ═══════════════
console.log('\n═══ 4. Resume(断连恢复)测试 ═══');

// 4.1 resume: true 从内存获取最新 sdkSessionId
{
  const { status, data } = await fetchJson('/api/cc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: 'cc-remotework', openid: 'test-resume', resume: true }),
  });

  if (status === 200 && data.resumed) {
    ok(`Resume API(auto): resumed=${data.resumed.slice(0, 12)}...`);

    // 4.2 实际发消息验证上下文保持
    const resumeResult = await new Promise((resolve) => {
      const ws = new WebSocket(`ws://localhost:3399/ws/${data.sessionId}`);
      const r = { text: '', subtype: '' };

      const timeout = setTimeout(() => { ws.close(); resolve({ ...r, error: '超时 90s' }); }, 90000);

      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'user_message', text: '我上一条消息让你回复什么数字？只回复数字' }));
      });

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'assistant_text') r.text += msg.text;
        else if (msg.type === 'turn_end') {
          r.subtype = msg.subtype;
          clearTimeout(timeout);
          ws.close();
          resolve(r);
        } else if (msg.type === 'permission_request') {
          ws.send(JSON.stringify({ type: 'permission_response', requestId: msg.requestId, allowed: true }));
        } else if (msg.type === 'error') {
          clearTimeout(timeout);
          ws.close();
          resolve({ ...r, error: msg.message });
        }
      });

      ws.on('error', (err) => { clearTimeout(timeout); resolve({ ...r, error: err.message }); });
    });

    if (resumeResult.error) {
      fail('Resume 执行', resumeResult.error);
    } else if (resumeResult.subtype === 'success') {
      resumeResult.text.includes('42')
        ? ok(`Resume 上下文保持(回复含42): "${resumeResult.text.trim()}"`)
        : fail('Resume 上下文', `CC 未记住，回复: "${resumeResult.text.trim()}"`);
    } else {
      fail('Resume 执行', `subtype=${resumeResult.subtype}`);
    }
  } else {
    fail('Resume API(auto)', JSON.stringify(data));
  }
}

// ═══════════════ 5. 多轮对话测试 ═══════════════
console.log('\n═══ 5. 多轮对话(同会话)测试 ═══');

{
  const { data } = await fetchJson('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ projectId: 'cc-remotework' }),
  });

  async function sendAndWait(sessionId, text, timeoutMs = 90000) {
    return new Promise((resolve) => {
      const ws = new WebSocket(`ws://localhost:3399/ws/${sessionId}`);
      const r = { text: '', subtype: '', history: null };
      const timeout = setTimeout(() => { ws.close(); resolve({ ...r, error: '超时' }); }, timeoutMs);

      ws.on('message', (raw) => {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'connected') {
          ws.send(JSON.stringify({ type: 'user_message', text }));
        } else if (msg.type === 'history') {
          r.history = msg.entries;
        } else if (msg.type === 'assistant_text') {
          r.text += msg.text;
        } else if (msg.type === 'turn_end') {
          r.subtype = msg.subtype;
          clearTimeout(timeout);
          ws.close();
          resolve(r);
        } else if (msg.type === 'permission_request') {
          ws.send(JSON.stringify({ type: 'permission_response', requestId: msg.requestId, allowed: true }));
        } else if (msg.type === 'error') {
          clearTimeout(timeout);
          ws.close();
          resolve({ ...r, error: msg.message });
        }
      });

      ws.on('error', (err) => { clearTimeout(timeout); resolve({ ...r, error: err.message }); });
    });
  }

  // 第一轮
  const r1 = await sendAndWait(data.sessionId, '记住密码是 APPLE，请回复"已记住"');
  if (r1.error) {
    fail('多轮-第1轮', r1.error);
  } else {
    r1.subtype === 'success' ? ok('多轮-第1轮发送成功') : fail('多轮-第1轮', r1.subtype);
  }

  // 第二轮（同会话，验证上下文）
  const r2 = await sendAndWait(data.sessionId, '密码是什么？只回复密码');
  if (r2.error) {
    fail('多轮-第2轮', r2.error);
  } else {
    r2.subtype === 'success' ? ok('多轮-第2轮执行成功') : fail('多轮-第2轮', r2.subtype);
    r2.text.includes('APPLE')
      ? ok(`多轮-上下文保持: "${r2.text.trim()}"`)
      : fail('多轮-上下文', `回复: "${r2.text.trim()}"`);
    // 断线重连应有历史记录
    r2.history && r2.history.length > 0
      ? ok(`断线重连历史(${r2.history.length}条)`)
      : fail('断线重连历史', '无历史');
  }
}

// ═══════════════ 6. QQ 消息接口测试 ═══════════════
console.log('\n═══ 6. QQ 消息接口测试 ═══');

// 6.1 /api/qq-message 基础
{
  const { status, data } = await fetchJson('/api/qq-message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ openid: 'qq-test', text: '你好' }),
  });
  status === 200 && data.sessionId
    ? ok('QQ 消息接口')
    : fail('QQ 消息接口', JSON.stringify(data));
}

// 6.2 参数校验
{
  const { status, data } = await fetchJson('/api/qq-message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ openid: 'qq-test' }),
  });
  status === 400 ? ok('QQ 参数校验(缺 text)') : fail('QQ 参数校验', JSON.stringify(data));
}

// ═══════════════ 汇总 ═══════════════
console.log(`\n${'═'.repeat(40)}`);
console.log(`总计: ${passed + failed} 项 | ✅ ${passed} 通过 | ❌ ${failed} 失败`);
console.log(`${'═'.repeat(40)}\n`);

process.exit(failed > 0 ? 1 : 0);
