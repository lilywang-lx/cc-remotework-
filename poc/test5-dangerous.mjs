/**
 * POC 测试 5：用一个"危险"操作触发 canUseTool
 */
import { query } from "@anthropic-ai/claude-agent-sdk";

console.log("=== 测试 5: 触发 canUseTool ===\n");

let canUseToolCalled = false;
let callCount = 0;

const q = query({
  prompt: "请创建文件 /tmp/cc-poc-test.txt，写入内容 'hello from cc'，然后读取它确认内容正确",
  options: {
    cwd: "/tmp",
    maxTurns: 5,
    maxBudgetUsd: 0.10,
    permissionMode: "default",
    tools: { type: "preset", preset: "claude_code" },
    stderr: (data) => {
      const trimmed = data.trim();
      if (trimmed && trimmed.length > 5) console.error("[STDERR]", trimmed.slice(0, 300));
    },
    canUseTool: async (toolName, input, options) => {
      canUseToolCalled = true;
      callCount++;
      console.log(`\n★★★ canUseTool #${callCount} ★★★`);
      console.log(`  工具: ${toolName}`);
      console.log(`  输入: ${JSON.stringify(input).slice(0, 200)}`);
      console.log(`  原因: ${options.decisionReason || "无"}`);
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
        if (block.type === "text") console.log(`[CC] ${block.text}`);
        if (block.type === "tool_use") console.log(`[工具] ${block.name}`);
      }
    } else if (msg.type === "result") {
      console.log(`\n[完成] ${msg.duration_ms}ms`);
      if (msg.subtype === "success") console.log(`[结果] ${msg.result?.slice(0, 300)}`);
    }
  }
} catch (e) {
  console.error("Error:", e.message);
}

console.log(`\ncanUseTool 调用次数: ${callCount}`);
console.log("=== 测试 5 完成 ===");
