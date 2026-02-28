/**
 * POC 测试 6：多轮会话 - unstable_v2_createSession
 * 模拟 QQ 用户连续发多条消息
 */
import { unstable_v2_createSession } from "@anthropic-ai/claude-agent-sdk";

console.log("=== 测试 6: 多轮会话 ===\n");

const session = unstable_v2_createSession({
  cwd: "/tmp",
  maxTurns: 3,
  maxBudgetUsd: 0.10,
  tools: { type: "preset", preset: "claude_code" },
  canUseTool: async (toolName, input, options) => {
    console.log(`  [权限] ${toolName} → 允许`);
    return { behavior: "allow" };
  },
  stderr: (data) => {},
  env: {
    ...process.env,
    CLAUDECODE: undefined,
    CLAUDE_CODE_ENTRYPOINT: undefined,
  },
});

try {
  // 第一轮：发指令
  console.log(">>> 用户(轮1): 记住数字 42");
  await session.send("记住数字 42，我后面会问你这个数字是什么");

  for await (const msg of session.stream()) {
    if (msg.type === "assistant" && msg.message?.content) {
      for (const block of msg.message.content) {
        if (block.type === "text") console.log(`[CC轮1] ${block.text}`);
      }
    } else if (msg.type === "result") {
      console.log(`[轮1完成] ${msg.duration_ms}ms`);
      if (msg.subtype === "success") console.log(`[轮1结果] ${msg.result?.slice(0, 200)}`);
      break;
    }
  }

  console.log("\n--- 等待 2 秒（模拟用户思考）---\n");
  await new Promise(r => setTimeout(r, 2000));

  // 第二轮：追问
  console.log(">>> 用户(轮2): 我之前让你记住的数字是什么？");
  await session.send("我之前让你记住的数字是什么？");

  for await (const msg of session.stream()) {
    if (msg.type === "assistant" && msg.message?.content) {
      for (const block of msg.message.content) {
        if (block.type === "text") console.log(`[CC轮2] ${block.text}`);
      }
    } else if (msg.type === "result") {
      console.log(`[轮2完成] ${msg.duration_ms}ms`);
      if (msg.subtype === "success") console.log(`[轮2结果] ${msg.result?.slice(0, 200)}`);
      break;
    }
  }

  console.log(`\nSession ID: ${session.sessionId}`);
} catch (e) {
  console.error("Error:", e.message);
} finally {
  session.close();
}

console.log("\n=== 测试 6 完成 ===");
