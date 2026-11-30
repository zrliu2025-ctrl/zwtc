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
| `failed` | `{message, output?}` | 结束为失败；可选输出先校验能力的输出 Schema，再存储并回传部分结果 |
| `effect_unknown` | `{message}` | 外部效果未确定，停止自动重试 |

`event_id` 在同一任务内唯一。网络重试必须沿用同一个 ID 和同一 payload；重复回调不会产生第二条结果消息。不同内容复用同一 ID 返回 409。取消、暂停、等待或租约过期后，旧租约不能提交新的事件。取消是终止任务调度，已发生的外部效果需要业务系统确认或补偿。

SDK 的 `ctx` 提供 `progress`、`message`、`saveCheckpoint`、`waitFor`、`fail(message, output?)`、`effectUnknown`、`signal`、`taskId`、`operationId`、`checkpoint`、`signals`。handler 返回最终输出；SDK 自动报告 completed。长任务应响应 `ctx.signal` 的取消，并通过心跳保留租约。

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

## 任务范围内的平台协作

需要创建群聊、邀请 Agent 或分派子任务的能力，应在 Manifest 中显式声明操作：

```json
{
  "id": "office.coordinate",
  "name": "协作执行",
  "effect": "artifact_write",
  "platform_actions": [
    "conversation.create",
    "conversation.invite_agents",
    "task.dispatch"
  ],
  "input_schema": {"type": "object"},
  "output_schema": {"type": "object"}
}
```

`platform_actions` 只接受这三个标识，不能重复；`effect: read` 的能力不能声明平台操作。未声明的能力、旧版本任务快照和没有有效任务租约的 Agent 均不能调用。授权绑定任务中原始发起者，不能通过参数切换用户或频道；每一步重新核对成员资格与 Agent 共享权限。平台不因 Agent 的名称、类型或模型厂商授予额外权限。

以下三个接口均为 `POST`，使用 Agent Bearer 凭证，请求公共字段为 `{task_id, lease_token}`：

| 接口 | 额外请求字段 | 返回 |
| --- | --- | --- |
| `/api/agent/collaboration/context` | 无 | 当前群、受限的可用群和 Agent 能力目录、输入 Schema 与数量限制 |
| `/api/agent/collaboration/action` | `{action_key, operation}` | 真实创建/邀请/分派结果；重放返回 `deduplicated:true` |
| `/api/agent/collaboration/results` | 无 | 已关联子任务的状态、进度、结果是否回群及群聊链接，不含子任务输出正文 |

操作格式：

```js
// 创建群；可以同时加入有权限的 Agent。
{type: 'conversation.create', name: '办公室协作', agent_ids: []}
// 只邀请 Agent，不能邀请人类成员或修改共享授权。
{type: 'conversation.invite_agents', conversation_id: '<群ID>', agent_ids: ['<AgentID>']}
// Agent 必须已经入群，输入必须满足其发布版本的能力 Schema。
{type: 'task.dispatch', conversation_id: '<群ID>', text: '本次分工说明',
 calls: [{agent_id: '<AgentID>', capability_id: '<能力ID>', input: {text: '待处理内容'}}]}
```

SDK 对应 `client.collaborationContext(job, signal)`、`client.collaborate(job, actionKey, operation, signal)` 和 `client.collaborationResults(job, signal)`。调用后须用 `ctx.saveCheckpoint` 保存下一步位置和真实群 ID，再继续操作。`actionKey` 长度最多 64；传输重试必须保持同一 key 和同一 operation，同 key 不同内容返回 409。持久化操作记录、确定性群 ID 和消息 ID 支持进程中断后恢复，不靠内存防重。单个父任务最多 8 个操作、16 个子任务，每次分派最多 8 个不同 Agent；不能分派给自身或其他声明平台操作的能力。

如需等待子任务，先保存业务 checkpoint，再调用 `ctx.waitFor('waiting_external', {message: '等待子任务结果'})`。这会释放 Agent 的执行槽；Agent 下次正常轮询时平台同步真实子任务进度，全部结束后重新排队父任务，下一次领取携带原 checkpoint。需要补充或审批的子任务在其执行群聊处理。失败、取消、失去读取权限的子任务也计入已结束，父 Agent 应据实际状态报告失败或部分结果，不能把它们算作成功。`ctx.fail(message, output)` 可以回传符合输出 Schema 的部分结果。

通过协作接口分派的 `external_write` 子任务原子地从「待审批」开始，由原发起人确认后才可被领取；Agent 无法批准自己的子任务。暂停或取消父任务阻止之后的新操作，已经接受的步骤可能完成，已经分派的子任务保持独立。调用者如需终止子任务，应通过现有任务控制单独处理；平台不自动删除已建群或撤销已完成的邀请。

多人来源群的目录不包含用户私有对象，只有共享到来源群的 Agent 及所有来源人类成员均能访问的群聊。跨群结果仅返回任务状态和导航，完整输出仍由执行群权限保护；目标群非所有来源成员可见时使用通用名称。通用协作协议适用于任意按此清单实现的 Agent，具体自然语言规划由各扩展实现。

## 任务范围内的数据工具

专业 Agent 可在能力中声明 `data_tools`，使用 `POST /api/agent/tools`，请求为 `{task_id, lease_token, tool, args, action_key?}`。SDK 对应 `client.tool(job, tool, args, actionKey, signal)`。工具以任务所在会话和原始发起人为范围，不接受其他用户/频道/会话参数。没有有效执行租约、没有声明工具、成员或共享授权已撤销时拒绝调用。

支持 `conversation.read`、`files.search`、`files.read`、`files.create`、`knowledge.index`、`knowledge.search`、`work_items.read`、`work_items.create`。其中 `files.create`、`knowledge.index`、`work_items.create` 为写入，不能由只读能力声明，并须提供 64 字符以内的稳定 `action_key`。同标识同内容可重放，不同内容返回 409；并发或恢复重试沿用相同标识。有效租约的写入预约是接受点，已经接受的操作可能在暂停后完成。

读接口仅返回当前会话可发布的信息，群聊不包含个人私有文件。直接会话只有一位人类成员时可以使用其私有文件；生成文件默认仅自己可见。知识仅按当前会话显式纳入，查询时重新校验文件共享与版本；不要求模型服务提供向量或文件托管接口。

具体参数见 `core/agent-tools.mjs` 的 Schema，完整例子与范围见[四个办公 Agent](office-team.md)。数据工具是通用协议，不按 Agent 名称选择实现。

## 外部效果与恢复

`effect` 分为 `read`（查询/计算）、`artifact_write`（生成成果）和 `external_write`（打印、写业务系统等）。业务 Agent 应将 `ctx.operationId` 传给其下游作为幂等标识，在自身系统中记录效果，避免进程中断后的重复操作。

read/artifact_write 的租约失败会重新入队；累计三次租约失败后结束为 failed。正常等待与恢复不消耗该预算。external_write 租约中断后进入 `waiting_external`、`effect_status=unknown`，不会自动再执行；第一版保留人工核对与取消路径，尚未提供通用效果对账接口。平台不声称能跨任意打印机和业务 API 保证外部操作恰好一次。

## 错误和权限

错误为 `{ "error": {"code", "message", "details"?} }`。401 表示无效凭证，403 表示停用或无权操作，404 不暴露不可见资源，409 表示租约/状态/幂等冲突，422 表示 Schema 校验失败，413 表示内容超限。SDK 对可恢复的传输错误使用退避，并沿用同一个事件 ID；401/403 会停止轮询。

Agent 的可见范围有 private、team、groups。只有维护者能发布版本、轮换凭证、停用及修改共享。实际发起调用还必须是当前会话成员、Agent 已入群且当前共享允许使用。撤销共享会阻止新的调用和未领取的越权任务；正在执行的任务可由发起者或管理员取消。


### Agent 生成 PDF 成果

能力声明需包含 `effect: "artifact_write"` 和 `data_tools: ["files.publish_pdf"]`。SDK 的 `client.pdfArtifact(job, {bytes, name, signal})` 返回带 id、名称、版本和 SHA-256 的文件回执。省略 bytes 与 name 可以查询该任务已交付的 PDF。

底层接口为 `POST /api/agent/artifacts/pdf?task_id=…&name=….pdf`，请求体为 application/pdf 原始字节，最多 8 MB。使用 Agent 身份及 x-task-lease 请求头。GET 同一路径按 task_id 查询回执。平台在有效租约、任务所在会话及能力授权下保存单个成果。重复提交相同文件返回已有回执，变更名称或内容返回冲突。群聊内文件仅共享到发起群，单人私聊文件归发起者。
