#!/bin/bash
# CC-RemoteWork API 快速自测
BASE="http://localhost:8000"
PASS=0; FAIL=0

check() {
  local name="$1" expect="$2" actual="$3"
  if echo "$actual" | grep -q "$expect"; then
    echo "  ✅ $name"
    ((PASS++))
  else
    echo "  ❌ $name (期望包含: $expect)"
    echo "     实际: $actual"
    ((FAIL++))
  fi
}

echo "=== CC-RemoteWork API 测试 ==="

# 1. 健康检查
R=$(curl -s $BASE/)
check "健康检查" '"status":"ok"' "$R"

# 2. 项目列表
R=$(curl -s $BASE/api/projects)
check "项目列表" '"id":"cc-remotework"' "$R"

# 3. 创建 Web 会话
R=$(curl -s -X POST $BASE/api/sessions -H "Content-Type: application/json" -d '{"projectId":"cc-remotework"}')
check "创建 Web 会话" '"sessionId"' "$R"
SID=$(echo "$R" | jq -r '.sessionId')

# 4. 无效项目
R=$(curl -s -X POST $BASE/api/sessions -H "Content-Type: application/json" -d '{"projectId":"bad"}')
check "无效项目 400" '项目不存在' "$R"

# 5. QQ Skill 创建会话
R=$(curl -s -X POST $BASE/api/cc -H "Content-Type: application/json" -d '{"openid":"test001","type":"c2c"}')
check "QQ Skill 会话" '"url"' "$R"

# 6. QQ Skill 缺 openid
R=$(curl -s -X POST $BASE/api/cc -H "Content-Type: application/json" -d '{}')
check "缺 openid 400" '缺少 openid' "$R"

# 7. QQ Skill 带 prompt
R=$(curl -s -X POST $BASE/api/cc -H "Content-Type: application/json" -d '{"openid":"test001","type":"c2c","prompt":"hello"}')
check "QQ Skill 带 prompt" '"sessionId"' "$R"

# 8. QQ 直接消息
R=$(curl -s -X POST $BASE/api/qq-message -H "Content-Type: application/json" -d '{"openid":"test001","text":"hello","type":"c2c"}')
check "QQ 直接消息" '"sessionId"' "$R"

# 9. QQ 直接消息缺参数
R=$(curl -s -X POST $BASE/api/qq-message -H "Content-Type: application/json" -d '{"openid":"test001"}')
check "QQ 消息缺 text" '缺少' "$R"

# 10. 会话页面
R=$(curl -s -o /dev/null -w "%{http_code}" $BASE/s/$SID)
check "会话页面 200" '200' "$R"

# 11. 静态文件
R=$(curl -s -o /dev/null -w "%{http_code}" $BASE/style.css)
check "静态文件" '200' "$R"

# 12. 404
R=$(curl -s -o /dev/null -w "%{http_code}" $BASE/nonexistent)
check "404 页面" '404' "$R"

echo ""
echo "=== 结果: $PASS 通过 / $FAIL 失败 ==="
