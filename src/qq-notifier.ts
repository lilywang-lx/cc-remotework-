/**
 * QQ 消息通知模块
 * 直接调 QQ Bot 官方 HTTP API，独立于 OpenClaw
 */

const API_BASE = 'https://api.sgroup.qq.com';
const TOKEN_URL = 'https://bots.qq.com/app/getAppAccessToken';

// Token 缓存
let cachedToken: { token: string; expiresAt: number } | null = null;

// 主动消息序列号（每个 openid 独立递增）
const msgSeqMap = new Map<string, number>();
function nextMsgSeq(openid: string): number {
  const seq = (msgSeqMap.get(openid) || 0) + 1;
  msgSeqMap.set(openid, seq);
  return seq;
}

export interface QQConfig {
  appId: string;
  clientSecret: string;
  notifyTarget?: string; // openid 或 group openid
  notifyType?: 'c2c' | 'group'; // 默认 c2c
}

/**
 * 获取 AccessToken（带缓存，提前 5 分钟刷新）
 */
async function getAccessToken(appId: string, clientSecret: string): Promise<string> {
  if (cachedToken && Date.now() < cachedToken.expiresAt - 5 * 60 * 1000) {
    return cachedToken.token;
  }

  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appId, clientSecret }),
  });

  const data = await res.json() as { access_token?: string; expires_in?: number };
  if (!data.access_token) {
    throw new Error(`获取 QQ Token 失败: ${JSON.stringify(data)}`);
  }

  cachedToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 7200) * 1000,
  };

  console.log('[QQ] Token 获取成功');
  return cachedToken.token;
}

/**
 * 发送消息（统一底层，支持被动回复和主动消息）
 */
async function sendMessage(
  token: string,
  openid: string,
  text: string,
  type: 'c2c' | 'group',
  msgId?: string
): Promise<void> {
  const url = type === 'group'
    ? `${API_BASE}/v2/groups/${openid}/messages`
    : `${API_BASE}/v2/users/${openid}/messages`;

  const body: Record<string, unknown> = { content: text, msg_type: 0 };

  if (msgId) {
    // 被动回复：带 msg_id
    body.msg_id = msgId;
  } else {
    // 主动消息：需要 msg_seq
    body.msg_seq = nextMsgSeq(openid);
  }

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `QQBot ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    const respBody = await res.text();
    const mode = msgId ? '被动回复' : '主动消息';
    throw new Error(`QQ ${type} ${mode}失败 [${res.status}]: ${respBody}`);
  }
}

/**
 * 发送 QQ 通知（统一入口）
 * @param qqConfig QQ 配置
 * @param text 消息内容
 * @param target 可选覆盖目标 { openid, type, msgId }
 *   msgId: 有值时走被动回复（60分钟有效），无值走主动消息
 */
export async function notify(
  qqConfig: QQConfig,
  text: string,
  target?: { openid: string; type: 'c2c' | 'group'; msgId?: string }
): Promise<boolean> {
  const openid = target?.openid || qqConfig.notifyTarget;
  const type = target?.type || qqConfig.notifyType || 'c2c';

  if (!openid) {
    return false;
  }

  if (!qqConfig.appId || !qqConfig.clientSecret) {
    console.warn('[QQ] 未配置 appId/clientSecret，跳过通知');
    return false;
  }

  try {
    const token = await getAccessToken(qqConfig.appId, qqConfig.clientSecret);
    await sendMessage(token, openid, text, type, target?.msgId);
    const mode = target?.msgId ? '被动回复' : '主动消息';
    console.log(`[QQ] 通知已发送 (${type}:${openid.slice(0, 8)}... ${mode})`);
    return true;
  } catch (err: any) {
    console.error(`[QQ] 通知发送失败:`, err.message);
    return false;
  }
}

/**
 * 发送带回复的消息（用于 Skill 回复，需要 msg_id）
 */
export async function replyMessage(
  qqConfig: QQConfig,
  openid: string,
  text: string,
  msgId: string,
  type: 'c2c' | 'group' = 'c2c'
): Promise<boolean> {
  if (!qqConfig.appId || !qqConfig.clientSecret) return false;

  try {
    const token = await getAccessToken(qqConfig.appId, qqConfig.clientSecret);
    await sendMessage(token, openid, text, type, msgId);
    return true;
  } catch (err: any) {
    console.error(`[QQ] 回复失败:`, err.message);
    return false;
  }
}
