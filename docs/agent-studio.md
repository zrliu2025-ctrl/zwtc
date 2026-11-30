# 智物 Agent 创建与服务接入

「Agent」页提供「创建 Agent」和「接入已有服务」两个入口。第一步「基础信息」设置名称、类型与执行权限。进入第二步「定制能力」后，可与小智对话或将能力卡加入草稿。桌面并排显示对话和卡片库，手机通过页签切换。可从「草稿与模板」继续编辑或复用频道模板。

## 本机启动

使用 Node 24 或以上版本，在仓库目录安装依赖并运行 `npm run dev`。默认地址为 `http://127.0.0.1:4317/`。本机数据库默认位于 `.data/zhiwu.sqlite`，启动时会应用 Drizzle 增量迁移。测试使用独立的临时数据库。

| 环境变量 | 作用 |
| --- | --- |
| `LLM_BASE_URL`、`LLM_API_KEY`、`LLM_MODEL` | 平台默认模型网关、服务端密钥和模型名。兼容现有的 `MODEL_BASE_URL`、`MODEL_API_KEY`、`MODEL_NAME`。模型须支持指定函数调用。 |
| `LLM_WIRE_API` | 默认 `responses`，也可用 `chat_completions`。兼容 `MODEL_WIRE_API`。 |
| `LLM_ACTOR_AUTHORIZATION` | 可选的服务端授权头，兼容 `MODEL_ACTOR_AUTHORIZATION`。 |
| `LLM_CONFIG_FILE` | Node 可选，指向已有 dotenv 模型配置文件。也支持 `STEWARD_MODEL_CONFIG`。 |
| `LLM_MOCK_MODE` | 设为 `true` 使用固定的离线演练。真实模型模式默认开启，缺少配置时界面给出管理员提示。 |

Node 在 `.env` 或服务环境变量中读取配置。Worker 通过环境绑定读取默认网关，地址须使用 HTTPS。自定义模型连接器使用 Node 的加密凭证存储。

## 验收一次发布

1. 在「基础信息」设置名称和审批规则，点击「下一步：定制能力」。选择「中英翻译」卡片，或告诉小智“帮实验室做中英翻译，邮件、问题都只返回译文”。
2. 打开「确认身份卡」核对用途、能力、工具、触发时机与执行权限。按需要设置频道可见范围和模板共享。
3. 点击「开始测试」，输入“明天下午三点开会，可以吗？”，检查译文与执行轨迹。通过「引用这次测试，和小智调整」补充术语或语气要求，再次核对并测试新版本。
4. 点击「发布 Agent」。共享模板会删除私有设备资料、凭证、联系人和原始对话，保留可复用的步骤、触发器和审批规则。
5. 在成功页进入单聊，或邀请分身加入群聊，再发一条原文。正式任务通过原有的租约、审批和群聊回传机制执行。
6. 验收设备场景可创建虚拟打印机，设定“碳粉低于 10% 提醒，采购耗材须审批”。分别测试 4% 的事件、直接购买耗材，再把阈值调至 3% 并重放事件。沙盒的同意、拒绝和读数仅作用于这次演练。
7. 已发布分身的「高级连接器」可绑定已接入的设备 Agent，读取资源台账最后一次上报的状态，并受当前会话可见范围限制。可通过「资源 → 自动化规则」指定分身、目标群聊及定时或设备事件来源。物理执行取决于连接器已实现的动作。当前设备连接器提供状态读取，采购和设备写操作会保留人工办理边界。

文档导入支持粘贴，以及在浏览器本机提取 TXT、MD、文字型 PDF。每次最多 4 MB，采用前 8500 字，PDF 最多读取前 30 页。上传后的摘录可以先编辑，再发给小智。

## 开发入口

| 位置 | 职责 |
| --- | --- |
| `web/agent-studio.js`、`web/studio-view.js`、`web/agent-studio.css`、`web/app.js`、`web/index.html` | 定制对话、身份卡、测试、频道模板、发布和可选连接器。旧配置窗继续服务已有 Agent 的维护。 |
| `extensions/agent-studio/blueprint.mjs` | 草稿字段白名单、增量补丁校验、完整度、注册清单映射与共享投影。 |
| `extensions/agent-studio/harness.mjs`、`mock.mjs` | 对话配置、用例生成、按需加载 SOP、动作分级和回复生成，以及显式离线演练。 |
| `extensions/agent-studio/gateway.mjs`、`wire.mjs`、`environment.mjs` | 平台模型参数、两种 OpenAI 兼容协议的指定函数调用、服务端配置。 |
| `extensions/agent-studio/service.mjs` | 草稿与版本、会话访问、已测试版本的原子发布、共享模板、Node 连接器。 |
| `core/platform.mjs`、`server/node.mjs`、`server/worker.mjs`、`extensions/managed-llm/{runtime,provider,config}.mjs` | 登录与写权限检查、运行时装配、群聊任务领取和结果、模型连接与加密。 |
| `db/schema.ts`、`drizzle/0015_agent_studio.sql`、`drizzle/meta/` | 独立草稿表和增量迁移。已注册 Agent 的配置和历史任务继续沿用现有表。 |
| `test/agent-studio.test.mjs`、`scripts/verify-worker.mjs` | 端到端 API、协议、访问隔离、审批、连接器及 Worker 构建验收。 |

会话 API 统一位于 `/api/agent-studio` 下。创建会话使用 `POST /sessions`，每次变更携带当前 `revision`。会话支持 `chat`、`draft`、`card`、`fitting-room/cases`、`fitting-room/run`、`publish` 和发布后的 `connection`。聊天默认 JSON，指定 `Accept: text/event-stream` 会返回进度与已校验的草稿结果。通过 `GET /sessions?workspace_id=…` 恢复草稿，使用 `GET /templates?workspace_id=…` 获取共享模板。

运行 `npm test`、`npm run build` 和 `node scripts/verify-worker.mjs` 验证。项目没有独立的 lint 或类型检查脚本。

## 直接接入现有服务

打开「Agent → 接入已有服务」，粘贴完整接口地址并点「验证并接入」。已配置的内网预设可直接使用主机地址。需要身份验证时展开「名称与访问令牌」。只有多个候选接口或接口需要查询参数时，页面才要求额外选择或提供样例。可在已接入 Agent 的「服务连接」维护路径和令牌。

- 每个服务 Agent 绑定一个返回 JSON 的默认读取操作。预设也可用 `queries` 指定带 `name`、`path`、`keywords` 的附加只读操作。测试通过后随 Agent 保存，在群聊中按提问匹配。例如打印助手可分别查询打印状态与耗材余量。没有查询参数时，群聊 @ 会读取该操作的最新结果。选中带有受支持查询参数的操作时，会把 @ 后的文字作为该参数的值。
- 对 Windows Printer API，可在对应的设备预设中设置 `"adapter":"windows-printer"`，默认路径为 `/v1/printer/status`，碳粉关键词绑定 `/v1/printer/toner`。用户可粘贴完整的 `/v1/commands` 地址。状态和碳粉查询各发送一条固定指令，聊天显示 Windows 回执的 `message`。
- 初始可见范围为「仅自己」，可使用原有的共享与邀请功能。模型凭证和服务令牌分别配置，服务令牌加密保存。
- 公网服务使用 HTTPS。管理员可在 Node 服务环境的 `ZW_SERVICE_PRESETS` 中配置内网服务的名称、基础地址、分类和可选的已知查询路径。示例见 `.env.example`。更改后重启 Node 服务。该配置仅保存地址与展示信息，令牌在维护者界面填写。
