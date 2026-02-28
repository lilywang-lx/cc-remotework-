/**
 * POC 测试 2：用 canUseTool 回调替代 bypassPermissions
 * 这也正是我们需要的核心能力 —— 拦截工具调用，决定是否允许
 */
import { query } from "@anthropic-ai/claude-agent-sdk";

console.log("=== 测试 2: canUseTool 回调 ===\n");

const q = query({
  prompt: "请回答：1+1等于几？只回答数字即可，不需要使用任何工具。",
  options: {
    cwd: "/tmp",
    maxTurns: 1,
    maxBudgetUsd: 0.02,
    tools: ["Bash", "Read"],
    stderr: (data) => console.error("[STDERR]", data),
    canUseTool: async (toolName, input, options) => {
      console.log(`\n>>> canUseTool 被调用!`);
      console.log(`    工具: ${toolName}`);
      console.log(`    输入: ${JSON.stringify(input).slice(0, 200)}`);
      console.log(`    原因: ${options.decisionReason || "无"}`);

      // 模拟"通过 QQ 询问用户确认"的场景
      console.log(`    [模拟] 发送到 QQ: "CC 想执行 ${toolName}，是否允许？"`);
      console.log(`    [模拟] 用户回复: 允许`);

      return { behavior: "allow" };
    },
    env: {
      ...process.env,
      CLAUDECODE: undefined,
      CLAUDE_CODE_ENTRYPOINT: undefined,
    },
  },
});

try {
  for await (const msg of q) {
    if (msg.type === "assistant" && msg.message?.content) {
      for (const block of msg.message.content) {
        if (block.type === "text") {
          console.log(`[assistant text] ${block.text}`);
        } else if (block.type === "tool_use") {
          console.log(`[tool_use] ${block.name}: ${JSON.stringify(block.input).slice(0, 200)}`);
        }
      }
    } else if (msg.type === "result") {
      console.log(`\n[result] cost=$${msg.cost_usd?.toFixed(4)}, duration=${msg.duration_ms}ms`);
      if (msg.subtype === "success") {
        console.log(`[result text] ${msg.result}`);
      } else {
        console.log(`[result error] ${msg.error}`);
      }
    } else {
      // 其他消息类型，简短输出
      console.log(`[${msg.type}]`);
    }
  }
} catch (e) {
  console.error("Error:", e.message);
}

console.log("\n=== 测试 2 完成 ===");
