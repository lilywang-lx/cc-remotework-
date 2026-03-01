# CC-RemoteWork 完整测试用例

> 服务地址：http://43.139.13.161:8000
> 测试前确认：cc-remotework（端口 8000）和 OpenClaw gateway（端口 18789）都在运行

---

## 一、基础 API 测试（curl 命令行）

### 1.1 健康检查
```bash
curl http://localhost:8000/
```
**预期：** `{"status":"ok","service":"cc-remotework"}`

### 1.2 项目列表
```bash
curl http://localhost:8000/api/projects
```
**预期：** `[{"id":"cc-remotework","name":"CC-RemoteWork"}]`

### 1.3 创建 Web 会话
```bash
curl -X POST http://localhost:8000/api/sessions \
  -H "Content-Type: application/json" \
  -d '{"projectId":"cc-remotework"}'
```
**预期：** 返回 `{"sessionId":"xxxxx","projectId":"cc-remotework","url":"/s/xxxxx"}`

### 1.4 创建 Web 会话 - 无效项目
```bash
curl -X POST http://localhost:8000/api/sessions \
  -H "Content-Type: application/json" \
  -d '{"projectId":"nonexistent"}'
```
**预期：** 400 错误，`{"error":"项目不存在: nonexistent"}`

### 1.5 QQ Skill 创建会话（/api/cc）
```bash
curl -X POST http://localhost:8000/api/cc \
  -H "Content-Type: application/json" \
  -d '{"openid":"test-user-001","type":"c2c"}'
```
**预期：** 返回 `{"sessionId":"xxx","url":"http://43.139.13.161:8000/s/xxx","projectId":"cc-remotework"}`

### 1.6 QQ Skill 创建会话 - 缺少 openid
```bash
curl -X POST http://localhost:8000/api/cc \
  -H "Content-Type: application/json" \
  -d '{}'
```
**预期：** 400 错误，`{"error":"缺少 openid"}`

### 1.7 QQ Skill 带 prompt 创建会话
```bash
curl -X POST http://localhost:8000/api/cc \
  -H "Content-Type: application/json" \
  -d '{"openid":"test-user-001","type":"c2c","prompt":"你好"}'
```
**预期：** 返回会话信息，后台自动执行 prompt

### 1.8 QQ 直接消息接口（/api/qq-message）
```bash
curl -X POST http://localhost:8000/api/qq-message \
  -H "Content-Type: application/json" \
  -d '{"openid":"test-user-001","text":"查看当前目录","type":"c2c"}'
```
**预期：** 返回 `{"sessionId":"xxx","continued":false}`

### 1.9 QQ 直接消息 - 缺少参数
```bash
curl -X POST http://localhost:8000/api/qq-message \
  -H "Content-Type: application/json" \
  -d '{"openid":"test-user-001"}'
```
**预期：** 400 错误，`{"error":"缺少 openid 或 text"}`

---

## 二、浏览器前端测试

### 2.1 打开会话页面
1. 先通过 API 创建会话，获取 sessionId
2. 浏览器打开 `http://43.139.13.161:8000/s/{sessionId}`

**预期：**
- [x] 页面正常加载，显示 "CC" logo 和 "RemoteWork" 标题
- [x] 状态显示"空闲"（绿色）
- [x] 底部有输入框和发送按钮

### 2.2 发送消息 - 简单问答
1. 在输入框输入：`1+1等于几？`
2. 点击发送

**预期：**
- [x] 状态变为"运行中"（蓝色闪烁）
- [x] 页面显示用户消息和助手回复
- [x] Markdown 正常渲染（加粗、代码块等）
- [x] 完成后状态回到"空闲"

### 2.3 发送消息 - 工具调用
1. 输入：`查看当前目录下有哪些文件`

**预期：**
- [x] 助手调用 Bash/Read 等工具
- [x] 工具调用显示在页面上（工具名 + 参数）
- [x] 返回文件列表结果

### 2.4 权限弹窗测试
1. 输入一个需要权限的操作，如：`在 /tmp 创建一个 test-cc.txt 文件，内容写 hello`

**预期：**
- [x] 状态变为"等待确认"（橙色）
- [x] 弹出权限请求弹窗，显示工具名和参数
- [x] 点击"允许"后继续执行
- [x] 点击"拒绝"后显示拒绝提示

### 2.5 多轮对话
1. 发送：`请定义一个变量 x=42`
2. 再发送：`x 的值是多少？`

**预期：**
- [x] 第二次回答能引用第一次的上下文
- [x] 历史消息正常显示

### 2.6 页面刷新恢复
1. 发送一条消息，等回复完成
2. 刷新页面（F5）

**预期：**
- [x] 刷新后历史消息恢复显示
- [x] WebSocket 重连成功
- [x] 可以继续发消息

---

## 三、QQ Bot Skill 触发测试

> 需要在 QQ 客户端操作

### 3.1 基本 /cc 命令
QQ 发送：`/cc`

**预期：**
- [x] OpenClaw 识别 `/cc` 命令并触发 claude-code Skill
- [x] Skill 调用 `claude-code.sh` 脚本
- [x] 返回 CC 会话链接

### 3.2 /cc 带指令
QQ 发送：`/cc 你好，请介绍一下你自己`

**预期：**
- [x] 创建会话并自动执行 prompt
- [x] 返回 Web 链接
- [x] 打开链接能看到 CC 正在处理

### 3.3 /cc resume
QQ 发送：`/cc resume`

**预期：**
- [x] Skill 调用带 `--resume` 参数
- [x] 成功获取最近 CLI 会话 ID
- [x] 返回恢复链接

### 3.4 Skill 未触发排查
如果 `/cc` 没触发 Skill：
- 检查 `openclaw config get commands.nativeSkills` 是否为 `true`
- 检查 `openclaw skills check` 中 claude-code 状态
- 检查 OpenClaw 日志 `openclaw logs`

---

## 四、QQ 通知测试

### 4.1 被动回复（首条通知）
1. QQ 发 `/cc 你好` → OpenClaw 调用 API 时带 `msgId`
2. CC 执行完毕后发送通知

**预期：**
- [x] 第一条通知走被动回复（带 msg_id），QQ 收到通知
- [x] 日志显示 `[QQ] 通知已发送 (c2c:xxx... 被动回复)`

### 4.2 主动消息（后续通知）
1. 同一会话内 CC 执行过程中多条通知

**预期：**
- [x] 第二条及之后的通知走主动消息（带 msg_seq）
- [x] 日志显示 `[QQ] 通知已发送 (c2c:xxx... 主动消息)`

### 4.3 通知内容检查
CC 执行一个有工具调用的任务

**预期：**
- [x] QQ 收到"正在处理"通知
- [x] QQ 收到"执行: 工具名"通知（qqOnly 模式）
- [x] QQ 收到"完成（耗时 + 费用）"通知

### 4.4 手动测试 QQ 通知 API
```bash
# 测试 Token 获取
curl -s -X POST https://bots.qq.com/app/getAppAccessToken \
  -H "Content-Type: application/json" \
  -d '{"appId":"102850744","clientSecret":"xKh5TsHh7YzRtMpJnIoKrOwU3cCmNyaC"}'
```
**预期：** 返回 `{"access_token":"...","expires_in":7200}`

---

## 五、Resume 断连恢复测试

### 5.1 Web Resume
1. 通过浏览器创建会话，发几条消息
2. 记下 sessionId
3. 新开浏览器标签，访问同一个 `/s/{sessionId}`

**预期：**
- [x] 新标签页看到历史消息
- [x] 可以继续对话

### 5.2 API Resume
```bash
# 先创建带 resume 的会话
curl -X POST http://localhost:8000/api/cc \
  -H "Content-Type: application/json" \
  -d '{"openid":"test","type":"c2c","resume":true}'
```
**预期：** 返回包含 `resumed` 字段的 JSON

### 5.3 Resume 无 CLI 历史
```bash
# 在没有 CLI 历史的情况下
# 如果 ~/.claude/history.jsonl 不存在或为空
curl -X POST http://localhost:8000/api/cc \
  -H "Content-Type: application/json" \
  -d '{"openid":"test","type":"c2c","resume":true}'
```
**预期：** 返回 400 错误，`{"error":"无法获取 CLI 会话 ID..."}`

---

## 六、边界情况 / 异常测试

### 6.1 cc-remotework 未启动时调用 Skill
1. 停掉 cc-remotework 服务
2. QQ 发 `/cc`

**预期：** 返回 `CC-RemoteWork 服务不可用，请确认服务已启动`

### 6.2 并发消息
1. 打开浏览器会话
2. 发一条消息，在处理过程中再发一条

**预期：** 第二条显示 `上一条消息还在处理中`

### 6.3 静态文件
```bash
curl -s http://localhost:8000/style.css | head -5
```
**预期：** 返回 CSS 内容

### 6.4 404 页面
```bash
curl -s http://localhost:8000/nonexistent
```
**预期：** 返回 `Not Found`

---

## 快速自测脚本

一键跑完所有 API 测试：

```bash
#!/bin/bash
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

# 7. QQ 直接消息
R=$(curl -s -X POST $BASE/api/qq-message -H "Content-Type: application/json" -d '{"openid":"test001","text":"hello","type":"c2c"}')
check "QQ 直接消息" '"sessionId"' "$R"

# 8. QQ 直接消息缺参数
R=$(curl -s -X POST $BASE/api/qq-message -H "Content-Type: application/json" -d '{"openid":"test001"}')
check "QQ 消息缺 text" '缺少' "$R"

# 9. 会话页面
R=$(curl -s -o /dev/null -w "%{http_code}" $BASE/s/$SID)
check "会话页面 200" '200' "$R"

# 10. 静态文件
R=$(curl -s -o /dev/null -w "%{http_code}" $BASE/style.css)
check "静态文件" '200' "$R"

# 11. 404
R=$(curl -s -o /dev/null -w "%{http_code}" $BASE/nonexistent)
check "404 页面" '404' "$R"

echo ""
echo "=== 结果: $PASS 通过 / $FAIL 失败 ==="
```

保存为 `test-api.sh`，运行 `bash test-api.sh` 即可。
