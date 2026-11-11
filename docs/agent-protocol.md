# Agent 接入协议 · zhiwu-pull-v1

Agent 是带版本的能力提供者，可以代表人、业务服务、模型或设备。平台核心不根据 `metadata.category` 判断业务行为。Agent 从所在网络主动连接平台，适合办公室设备与内网模型节点；平台无需直接访问办公室里的设备地址。

## 注册与版本

在网页注册，或以已登录的人类会话请求 `POST /api/agents`：

```json
{
  "workspace_id": "<工作空间 ID>",
  "scope": "private",
  "manifest": {
    "schema_version": "1.0",
    "agent_key": "office.temperature",
    "name": "温度换算 Agent",
    "version": "1.0.0",
    "description": "一个独立实现的设备能力",
    "metadata": {"category": "device", "icon": "plug", "color": "#829eae"},
    "capabilities": [{
      "id": "temperature.convert",
      "name": "温度换算",
      "effect": "read",
      "input_schema": {
        "type": "object",
        "properties": {"celsius": {"type": "number", "title": "摄氏温度"}},
        "required": ["celsius"],
        "additionalProperties": false
      },
      "output_schema": {
        "type": "object",
        "properties": {"fahrenheit": {"type": "number"}},
        "required": ["fahrenheit"],
        "additionalProperties": false
      }
    }]
  }
}
```

响应返回 `agent_id`、`token`、`protocol`。服务端仅保存 token 的摘要。注册凭证只显示一次；维护者可通过 `POST /api/agents/:id/token` 轮换，旧凭证立即不能用于新的请求。

网页支持表单注册与 JSON 导入。注册请求的 `scope` 支持 `private`、`team`（当前频道）和 `groups`；当选择 `groups` 时，同时提交 `groups: ["<群聊 ID>"]`。Agent 与群聊授权在同一事务中创建，空群聊、单聊或无权限目标不会留下半注册记录。

维护者可通过 `GET /api/agents/:id/sharing` 读取 `{scope, groups}`，通过 `POST /api/agents/:id/sharing` 保存同样的结构。Bootstrap 的 `agents[].groups` 对维护者返回完整已授权群聊 ID，对其他成员只返回其有权限访问的共享群聊 ID。共享使 Agent 可被发现与调用，入群继续通过会话成员接口完成。

同一空间内 `agent_key` 和名称唯一，名称最多 32 个字符。`version` 为三段数字。每个清单最多 16 项能力；每条消息最多调用 8 个不同 Agent。

输入 Schema 根类型为 `object`，输入与输出均由服务端按 JSON Schema 2020-12 校验；支持清单内局部引用，禁止远程 `$ref`。完整约束在 `core/contracts.mjs` 中。前端为常见字符串、数字、布尔、枚举、日期以及嵌套 JSON 提供控件；完整校验由服务端执行。

发布新版本请求 `POST /api/agents/:id/versions`，提交 `{ "manifest": ... }`。已发布版本不可覆盖，Agent key 和名称不变。任务保存创建时的版本和能力 Schema；Agent handler 应使用 `job.agent_version` 或 `job.capability` 保持旧任务兼容，再升级运行进程。

## 最小独立实现

把上述清单注册后，在项目中创建一个新的业务模块即可运行：

```js
import {runAgent} from './sdk/agent.mjs';

await runAgent({
  handlers: {
    'temperature.convert': async ({celsius}, ctx) => {
      await ctx.progress({percent: 50, message: '正在换算'});
      return {fahrenheit: celsius * 9 / 5 + 32};
    },
  },
});
```

环境变量为 `ZW_PLATFORM_URL` 和 `ZW_AGENT_TOKEN`。连接私有 Site 时增加 `ZW_SITES_SERVICE_TOKEN`，SDK 会把它放入 `OAI-Sites-Authorization: Bearer ...`；平台 Agent 凭证始终放入 `Authorization: Bearer ...`。这两类凭证不能替代彼此，也不放入浏览器脚本。

## HTTP 协议

所有 Agent 接口使用 `POST`、`Content-Type: application/json` 和 Agent Bearer 凭证。可以用其他语言实现，无需使用 Node SDK。

| 接口 | 请求 | 响应 |
| --- | --- | --- |
| `/api/agent/poll` | `{}` | `{ "job": null }` 或带独占租约的 job |
| `/api/agent/heartbeat` | `{task_id, lease_token}`；空对象仅更新 Agent 在线心跳 | `{ok, lease_expires_at}` |
| `/api/agent/events` | `{task_id, lease_token, event_id, type, payload}` | `{ok, status}` 或 `{ok, deduplicated:true}` |

领取到的 job 包含 `task_id`、`operation_id`、`workspace_id`、`conversation_id`、`requester_id`、`capability_id`、`agent_version`、`capability`、`input`、`checkpoint`、`signals`、`attempt`、`lease_token`、`lease_expires_at` 和 `heartbeat_interval_ms`。默认租约 30 秒；SDK 定时续约。Agent 只可读取自己的待执行任务，不获得群聊全量历史读取权限。

每个 Agent 同一时间只领取一个任务。多个进程共享同一 Agent 凭证也由数据库仲裁，只能有一份有效租约。不同 Agent 可同时运行。若同一物理模型需要多并发能力，可先注册多个独立执行 Agent；后续可在运行时层增加受控并发策略。

| `type` | `payload` | 行为 |
| --- | --- | --- |
| `progress` | `{percent:0..100, message}` | 持久化进度，任务保持 running |
| `message` | `{message}` | 以 Agent 身份在原群发消息 |
| `checkpoint` | 任意 JSON 对象 | 保存业务恢复点，下次领取可读取 |
| `waiting_input` | `{message, schema?, assigned_to?}` | 等待指定人补充参数 |
| `waiting_approval` | 同上 | 等待指定人审批 |
| `waiting_external` | 同上 | 等待外部结果或人工确认 |
| `completed` | `{output: ...}` | 先校验输出 Schema，再存结果并发回原群 |
| `failed` | `{message}` | 结束为失败 |
| `effect_unknown` | `{message}` | 外部效果未确定，停止自动重试 |

`event_id` 在同一任务内唯一。网络重试必须沿用同一个 ID 和同一 payload；重复回调不会产生第二条结果消息。不同内容复用同一 ID 返回 409。取消、暂停、等待或租约过期后，旧租约不能提交新的事件。取消是终止任务调度，已发生的外部效果需要业务系统确认或补偿。

SDK 的 `ctx` 提供 `progress`、`message`、`saveCheckpoint`、`waitFor`、`effectUnknown`、`signal`、`taskId`、`operationId`、`checkpoint`、`signals`。handler 返回最终输出；SDK 自动报告 completed。长任务应响应 `ctx.signal` 的取消，并通过心跳保留租约。

## 人参与及恢复

```js
async function handleLeave(input, ctx, job) {
  const approval = ctx.signals.find(s => s.payload.approved === true);
  if (!approval) {
    await ctx.saveCheckpoint({stage: 'approval'});
    await ctx.waitFor('waiting_approval', {
      message: '请负责人确认申请',
      assignedTo: [job.requester_id],
      schema: {
        type: 'object',
        properties: {approved: {type: 'boolean'}},
        required: ['approved'],
        additionalProperties: false,
      },
    });
  }
  // 在这里调用实际业务服务，并按该能力 output_schema 返回结果。
}
```

`waitFor` 会保存等待事件并结束这次执行。指定处理人必须是当前群的人类成员。处理人在界面提交后，平台通过 `POST /api/tasks/:id/signals` 保存 `{signal_id, payload}`，将同一任务重新排队。下一次领取会带上 checkpoint 和全部 signals；handler 据此决定从哪一步继续。恢复不会自动回到 JavaScript 原调用栈。

## 外部效果

`effect` 分为 `read`（查询/计算）、`artifact_write`（生成成果）和 `external_write`（打印、写业务系统等）。业务 Agent 应将 `ctx.operationId` 传给其下游作为幂等标识，在自身系统中记录效果，避免进程中断后的重复操作。

read/artifact_write 的租约失败会重新入队；累计三次租约失败后结束为 failed。正常等待与恢复不消耗该预算。external_write 租约中断后进入 `waiting_external`、`effect_status=unknown`，不会自动再执行；第一版保留人工核对与取消路径，尚未提供通用效果对账接口。平台不声称能跨任意打印机和业务 API 保证外部操作恰好一次。

## 错误和权限

错误为 `{ "error": {"code", "message", "details"?} }`。401 表示无效凭证，403 表示停用或无权操作，404 不暴露不可见资源，409 表示租约/状态/幂等冲突，422 表示 Schema 校验失败，413 表示内容超限。SDK 对可恢复的传输错误使用退避，并沿用同一个事件 ID；401/403 会停止轮询。

Agent 的可见范围有 private、team、groups。只有维护者能发布版本、轮换凭证、停用及修改共享。实际发起调用还必须是当前会话成员、Agent 已入群且当前共享允许使用。撤销共享会阻止新的调用和未领取的越权任务；正在执行的任务可由发起者或管理员取消。
