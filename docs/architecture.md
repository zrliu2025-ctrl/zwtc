# 架构与运行约定

## 频道与网络

界面中的一个频道对应一个独立网络。现有工作空间记录直接作为网络使用，内部继续保留 `workspace_id`，以兼容已经注册的 Agent 和任务协议。点击顶部名称可以切换、新建或加入频道。切换时重新读取该网络的成员、群聊、Agent 和任务，并重建对应的 SSE 订阅；旧网络的迟到响应不会覆盖新网络的界面。

`POST /api/workspaces` 接受 `{name}`，创建拥有者管理的新网络和默认协作群。`GET /api/workspaces` 只列出已加入的网络，以及成员数和当前用户可见的 Agent 数。邀请成员仅授予对应网络的成员身份。

## 通用核心与业务扩展

```mermaid
flowchart LR
  UI[浏览器：人和 Agent 群聊] --> API[身份与授权 / 消息 API]
  API --> DB[(SQLite / D1)]
  API --> Q[持久任务队列与租约]
  Q --> SDK[独立 Agent SDK / HTTP 协议]
  SDK --> A[模型 / 业务服务 / 设备驱动]
  A --> E[进度 / 等待 / 完成事件]
  E --> DB
  DB --> SSE[SSE 变更通知]
  SSE --> UI
```

`core/` 使用标准 Web Request/Response 和 D1 风格参数化数据库接口。Node 适配器将它连接到文件 SQLite；Worker 适配器连接 D1。业务清单和 handler 位于 `extensions/` 或独立进程中，核心不知道打印机、报销、请假和模型服务的具体调用方式。

当前协议是平台自有的 `zhiwu-pull-v1`。未来 MCP、A2A、不同模型 API、设备协议通过适配 Agent 接入，不必让群聊和任务核心识别每种上游协议。

## 数据流与一致性

发送消息必须携带客户端生成的 `client_id` 和结构化 `calls`。`@` 由前端选择能力并转为 calls，服务端独立检查身份、会话成员、Agent 的共享范围、启用状态与输入契约。消息、任务、初始事件、变更日志在同一批事务中写入；重试同一消息不会生成第二个任务。

任务领取采用单条条件更新和返回值，带独占租约与 revision。回调在同一事务内比较 revision、租约和截止时间，然后记录事件和结果消息。旧执行者不能覆盖新状态。任务创建时固定能力版本，升级 Agent 清单不会改变已排队任务的输入输出契约。

浏览器通过 SSE 接收带递增游标的变更，再向服务端读取有权限的最新视图。游标在读取视图之前截取，以保证并发更新仍会被后续事件覆盖。断线后 EventSource 使用 Last-Event-ID 重连，失联时辅以定时刷新。SSE 连接每 25 秒结束并自动重连，服务端每秒检查变更。群聊历史有分页 API，默认读取每群最近 150 条消息和最近 200 个任务。

内置参考扩展在运行时层执行，也经过相同的任务服务与 Schema 校验。Node 有轻量运行循环；Worker 在 API 请求后通过 waitUntil 处理这些有界计算。耗时或长时间等待的真实业务应在外部 Agent 进程运行，获得持续心跳与独立生命周期。

## 人与 Agent 的边界

平台内人类成员、Agent 均有统一 principal；人类账号才持有工作空间成员资格。Agent 的 Bearer 凭证只允许领取自身任务和回传事件。工作空间、群聊与能力共享的权限由平台强制执行；业务操作的具体权限和业务校验仍由业务 Agent 及其所调用的系统执行。

一个模型节点上的 Agent 可以调用本节点模型；打印 Agent 可以调用当地打印服务；报销 Agent 可以与财务系统对接。它们只需实现相同的任务接口。模型服务密钥、设备驱动权限等保留在各 Agent 运行环境中。

## 人类 API 索引

人类写请求使用登录会话及 `x-zhiwu-client: web`，浏览器来源必须与服务同源。Agent 接口只用各自的 Bearer 凭证。

| 接口 | 用途 |
| --- | --- |
| `GET /api/session` | 查询当前登录方式与身份 |
| `POST /api/auth/register,login,logout` | 本地 Node 账号会话 |
| `GET /api/bootstrap?workspace_id=...` | 当前成员可见的消息、Agent、任务视图 |
| `GET /api/events?workspace_id=...&cursor=...` | SSE 变更流 |
| `GET/POST /api/workspaces` | 列出已加入的网络 / 创建新频道 |
| `POST /api/invitations`、`/api/workspaces/join` | 生成邀请码与加入空间 |
| `POST /api/conversations` | 创建群聊或直接会话 |
| `GET/POST /api/conversations/:id/messages` | 分页历史 / 发消息与创建任务 |
| `POST /api/conversations/:id/members,read` | 入群与已读位置 |
| `POST /api/agents/validate`、`/api/agents` | 校验 / 注册能力清单 |
| `POST /api/agents/:id/versions,sharing,enabled,token,install` | 能力发布、共享、启停、凭证和个人安装 |
| `POST /api/tasks/:id/control` | 发起者或管理员 pause/resume/cancel |
| `POST /api/tasks/:id/signals` | 指定处理人提交补充或审批 |

## 迁移与部署

`db/schema.ts` 为 Schema 来源，`npm run db:generate` 生成追加迁移。已应用迁移保持不变。Node 启动时应用剩余 SQL，Sites 发布时将同一目录的迁移应用到 D1。

Node 的数据文件和 WAL 需要持久卷；停机后可以备份 `.data/`。上线前还需要根据实际部署规模配置 TLS、数据库备份与恢复、告警和实例管理。本轮验证使用本地 SQLite 与单 Worker 部署方式，没有做多区域或负载容量验证。

消息正文、单次清单和事件均有大小边界，结果保存在数据库并可下载文本/JSON。当前未接入附件对象存储和二进制文件流。任务协作是多 Agent 独立执行、人类信号继续的基础层；跨任务依赖和自动编排由后续协调 Agent 或工作流层承接。

真实 LLM、打印机、财务及人事系统需要各自服务地址与运行凭证。现有示例提供接入路径，未在缺少这些资源时伪造业务执行。
