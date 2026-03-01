// --- State ---
let ws = null;
let sessionId = null;
let currentAssistantBubble = null;
let currentAssistantText = '';
let pendingRequestId = null;
let reconnectTimer = null;

// --- DOM ---
const messagesEl = document.getElementById('messages');
const inputEl = document.getElementById('input');
const btnSend = document.getElementById('btn-send');
const statusBadge = document.getElementById('status-badge');
const projectName = document.getElementById('project-name');
const permissionModal = document.getElementById('permission-modal');
const permToolEl = document.getElementById('permission-tool');
const permInputEl = document.getElementById('permission-input');
const permReasonEl = document.getElementById('permission-reason');
const btnAllow = document.getElementById('btn-allow');
const btnDeny = document.getElementById('btn-deny');

// --- Init ---
sessionId = location.pathname.split('/s/')[1];
if (!sessionId) {
  sessionId = crypto.randomUUID().slice(0, 8);
  history.replaceState(null, '', '/s/' + sessionId);
}

// --- Markdown ---
marked.setOptions({ breaks: true });

// --- WebSocket ---
function connect() {
  if (ws && ws.readyState <= 1) return;
  clearTimeout(reconnectTimer);

  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  ws = new WebSocket(`${proto}//${location.host}/ws/${sessionId}`);

  ws.onopen = () => {
    console.log('WS connected');
  };

  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    handleMessage(msg);
  };

  ws.onclose = () => {
    console.log('WS disconnected, reconnecting in 3s...');
    reconnectTimer = setTimeout(connect, 3000);
  };

  ws.onerror = () => {};
}

function sendWs(data) {
  if (ws && ws.readyState === 1) {
    ws.send(JSON.stringify(data));
  }
}

// --- Message handlers ---
function handleMessage(msg) {
  switch (msg.type) {
    case 'connected':
      if (msg.projectName) projectName.textContent = msg.projectName;
      break;

    case 'status':
      updateStatus(msg.status);
      break;

    case 'assistant_text':
      appendAssistantText(msg.text);
      break;

    case 'tool_use':
      finalizeAssistantBubble();
      appendToolCard(msg.tool, msg.input);
      break;

    case 'permission_request':
      showPermission(msg);
      break;

    case 'turn_end':
      finalizeAssistantBubble();
      appendTurnEnd(msg);
      break;

    case 'error':
      appendError(msg.message);
      break;

    case 'history':
      restoreHistory(msg.entries);
      break;
  }
}

function updateStatus(status) {
  const labels = { idle: '空闲', running: '运行中', waiting_permission: '等待确认' };
  statusBadge.textContent = labels[status] || status;
  statusBadge.className = 'badge ' + status;
  btnSend.disabled = status === 'running';
}

// --- Render ---
function appendUserMessage(text) {
  const div = document.createElement('div');
  div.className = 'msg msg-user';
  div.innerHTML = `<div class="msg-bubble">${escapeHtml(text)}</div>`;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function appendAssistantText(text) {
  currentAssistantText += text;

  if (!currentAssistantBubble) {
    const div = document.createElement('div');
    div.className = 'msg msg-assistant';
    div.innerHTML = '<div class="msg-bubble"></div>';
    messagesEl.appendChild(div);
    currentAssistantBubble = div.querySelector('.msg-bubble');
  }

  currentAssistantBubble.innerHTML = marked.parse(currentAssistantText);
  currentAssistantBubble.querySelectorAll('pre code').forEach(el => hljs.highlightElement(el));
  scrollToBottom();
}

function finalizeAssistantBubble() {
  if (currentAssistantBubble) {
    // Re-highlight all code blocks
    currentAssistantBubble.querySelectorAll('pre code').forEach(el => {
      hljs.highlightElement(el);
    });
  }
  currentAssistantBubble = null;
  currentAssistantText = '';
}

function appendToolCard(tool, input) {
  const div = document.createElement('div');
  div.className = 'tool-card';
  const inputStr = typeof input === 'string' ? input : JSON.stringify(input, null, 2);
  const truncated = inputStr.length > 300 ? inputStr.slice(0, 300) + '...' : inputStr;
  div.innerHTML = `<div class="tool-name">${escapeHtml(tool)}</div><div class="tool-input">${escapeHtml(truncated)}</div>`;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function appendTurnEnd(msg) {
  const parts = [];
  if (msg.duration_ms) parts.push(`${(msg.duration_ms / 1000).toFixed(1)}s`);
  if (msg.cost_usd) parts.push(`$${msg.cost_usd.toFixed(4)}`);
  if (parts.length === 0) return;

  const div = document.createElement('div');
  div.className = 'turn-end';
  div.textContent = parts.join(' · ');
  messagesEl.appendChild(div);
  scrollToBottom();
}

function appendError(message) {
  const div = document.createElement('div');
  div.className = 'msg msg-assistant';
  div.innerHTML = `<div class="msg-bubble" style="border-color: var(--red); color: var(--red);">错误: ${escapeHtml(message)}</div>`;
  messagesEl.appendChild(div);
  scrollToBottom();
}

function restoreHistory(entries) {
  messagesEl.innerHTML = '';
  for (const entry of entries) {
    if (entry.role === 'user') {
      appendUserMessage(entry.content);
    } else if (entry.role === 'assistant') {
      const div = document.createElement('div');
      div.className = 'msg msg-assistant';
      div.innerHTML = `<div class="msg-bubble">${marked.parse(entry.content)}</div>`;
      div.querySelectorAll('pre code').forEach(el => hljs.highlightElement(el));
      messagesEl.appendChild(div);
    } else if (entry.role === 'tool' && entry.meta) {
      appendToolCard(entry.meta.tool, entry.meta.input);
    }
  }
  scrollToBottom();
}

// --- Permission ---
function showPermission(msg) {
  pendingRequestId = msg.requestId;
  permToolEl.textContent = msg.tool;
  permInputEl.textContent = JSON.stringify(msg.input, null, 2);
  permReasonEl.textContent = msg.reason || '';
  permissionModal.classList.remove('hidden');
}

function hidePermission() {
  permissionModal.classList.add('hidden');
  pendingRequestId = null;
}

btnAllow.onclick = () => {
  if (pendingRequestId) {
    sendWs({ type: 'permission_response', requestId: pendingRequestId, allowed: true });
    hidePermission();
  }
};

btnDeny.onclick = () => {
  if (pendingRequestId) {
    sendWs({ type: 'permission_response', requestId: pendingRequestId, allowed: false });
    hidePermission();
  }
};

// --- Input ---
function sendMessage() {
  const text = inputEl.value.trim();
  if (!text) return;

  appendUserMessage(text);
  sendWs({ type: 'user_message', text });
  inputEl.value = '';
  autoResize();
}

btnSend.onclick = sendMessage;

inputEl.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    sendMessage();
  }
});

inputEl.addEventListener('input', () => {
  btnSend.disabled = !inputEl.value.trim();
  autoResize();
});

function autoResize() {
  inputEl.style.height = 'auto';
  inputEl.style.height = Math.min(inputEl.scrollHeight, 120) + 'px';
}

// --- Helpers ---
function escapeHtml(s) {
  const div = document.createElement('div');
  div.textContent = s;
  return div.innerHTML;
}

function scrollToBottom() {
  requestAnimationFrame(() => {
    messagesEl.scrollTop = messagesEl.scrollHeight;
  });
}

// --- Start ---
connect();
