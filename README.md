# weixin-bot-standalone

一个不依赖 OpenClaw 的微信 Bot 最小 SDK/CLI，抽离自 `openclaw-weixin`。

已支持能力：
- 扫码登录：`loginWithQrStart` / `loginWithQrWait`
- 账号拉起：`startAccount`（长轮询收消息）
- 发送消息：`sendMessage`（文本）
- 本地账号管理：`list/delete`

## 1. 安装与运行

```bash
bun install
```

常用命令：

```bash
# 扫码登录
bun run cli login

# 查看本地账号
bun run cli list

# 拉起所有已登录账号
bun run cli run

# 仅拉起一个账号
bun run cli run --account <accountId>

# 发送文本
bun run cli send --account <accountId> --to <userId> --text "hello"

# 删除账号
bun run cli delete --account <accountId>
```

## 2. 项目结构

```text
weixin-bot-standalone/
  src/
    account-store.ts      # 账号/索引/sync 游标文件读写
    context-token-store.ts# context_token 内存+落盘缓存
    login-qr.ts           # 扫码登录 start/wait
    weixin-api.ts         # HTTP API 封装（getupdates/sendmessage）
    start-account.ts      # 长轮询收消息，触发 onMessage
    send-message.ts       # 文本发送（自动取 context_token）
    cli.ts                # 命令行入口
    index.ts              # SDK 导出入口
    example.ts            # 最小示例
  package.json
  tsconfig.json
```

## 3. 本地数据目录

默认目录：`~/.weixin-bot/weixin-bot`

可通过环境变量覆盖：`WEIXIN_BOT_STATE_DIR`

文件说明：
- `accounts.json`：已登录账号 ID 列表
- `accounts/{accountId}.json`：账号 token/baseUrl/userId
- `accounts/{accountId}.sync.json`：`get_updates_buf` 游标
- `contexts/{accountId}.json`：`from_user_id -> context_token` 映射

## 4. CLI 详解

### 4.1 `login`

```bash
bun run cli login
```

行为：
- 调 `loginWithQrStart` 获取二维码
- 调 `loginWithQrWait` 等待确认
- 登录成功后输出：`accountId`、`rawAccountId`、`userId`
- 同时输出本地存储文件路径

### 4.2 `run`

```bash
bun run cli run [--account <accountId>] [--echo]
```

参数：
- `--account`：只拉起指定账号；不传则拉起本地所有账号
- `--echo`：收到文本后自动回一条 `收到: <原文>`

说明：
- `Ctrl+C` 会触发优雅停止
- 现在停止信号会中断当前长轮询请求，不会再卡住等待超时

### 4.3 `list`

```bash
bun run cli list
```

输出每个账号的：`accountId` / `userId` / `baseUrl` / `token` 是否存在。

### 4.4 `send`

```bash
bun run cli send --account <accountId> --to <userId> --text "hello" [--contextToken <token>]
```

参数：
- `--account`：账号 ID（必填）
- `--to`：目标用户 ID（必填）
- `--text`：文本内容（必填）
- `--contextToken`：可选；不传时自动从本地 `contexts` 读取

注意：
- `sendmessage` 返回 HTTP 200 不代表成功，SDK 会校验响应里的 `ret/errcode`
- 若 `ret != 0` 会直接抛错（例如 `ret=-2`）

### 4.5 `delete`

```bash
bun run cli delete --account <accountId>
```

会删除：
- 账号文件 `accounts/{accountId}.json`
- 游标文件 `accounts/{accountId}.sync.json`
- 上下文文件 `contexts/{accountId}.json`
- 索引 `accounts.json` 中该账号项

## 5. SDK 使用

### 5.1 登录

```ts
import { loginWithQrStart, loginWithQrWait } from "./src";

const start = await loginWithQrStart();
console.log(start.qrDataUrl);

const wait = await loginWithQrWait({ sessionKey: start.sessionKey });
if (!wait.connected) throw new Error(wait.message);

console.log(wait.normalizedAccountId, wait.userId);
```

### 5.2 拉起监听

```ts
import { startAccount } from "./src";

const handle = startAccount({
  accountId: "<accountId>",
  onMessage: async (event) => {
    console.log(event.message.from_user_id, event.text, event.contextToken);
  },
  onError: (err) => console.error(err),
});

process.once("SIGINT", () => handle.stop());
await handle.done;
```

### 5.3 发送文本

```ts
import { sendMessage } from "./src";

await sendMessage({
  accountId: "<accountId>",
  toUserId: "<userId>",
  text: "hello",
  // contextToken 可选；不传会尝试从 contexts 缓存读取
});
```

## 6. API 参数说明

### 6.1 `loginWithQrStart(params)`

参数：
- `accountId?: string`：重登可传
- `baseUrl?: string`：默认 `https://ilinkai.weixin.qq.com`
- `botType?: string`：默认 `"3"`
- `force?: boolean`：是否强制刷新二维码
- `stateDir?: string`：覆盖状态目录
- `routeTag?: string`：可选路由标签

返回：
- `sessionKey: string`
- `qrDataUrl?: string`
- `message: string`

### 6.2 `loginWithQrWait(params)`

参数：
- `sessionKey?: string`（与 `accountId` 二选一至少一个）
- `accountId?: string`
- `timeoutMs?: number`（默认 480000）
- `baseUrl?: string`
- `stateDir?: string`
- `routeTag?: string`

返回：
- `connected: boolean`
- `accountId?: string`（原始 ID）
- `normalizedAccountId?: string`
- `userId?: string`
- `message: string`

### 6.3 `startAccount(params)`

参数：
- `accountId: string`（必填）
- `baseUrl?: string`
- `token?: string`
- `longPollTimeoutMs?: number`
- `stateDir?: string`
- `routeTag?: string`
- `fromUserAllowList?: string[]`
- `onMessage(event)`（必填）
- `onError?(error)`
- `signal?: AbortSignal`

返回：
- `accountId: string`
- `stop(): void`
- `done: Promise<void>`

### 6.4 `sendMessage(params)`

参数：
- `accountId: string`（必填）
- `toUserId: string`（必填）
- `text: string`（必填）
- `contextToken?: string`
- `autoResolveContextToken?: boolean`（默认 `true`）
- `token?: string`
- `baseUrl?: string`
- `timeoutMs?: number`
- `routeTag?: string`
- `stateDir?: string`

返回：
- `messageId: string`

## 7. 关于敏感信息

已做处理：
- 仓库中不再保留硬编码 token/context_token 示例值
- SDK 默认不打印 `Authorization`/token

建议：
- 不要把账号文件提交到 Git
- 线上通过环境变量注入配置
- 排查问题时只打印 `ret/errcode`，避免输出完整 token
