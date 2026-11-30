# 智物协作平台 · Framework 0.3

一个可运行的、人和 Agent 共同参与的协作空间。前端保留 macOS 简约视觉和 Telegram 式会话交互，消息、成员、Agent 与任务现在由后端保存。

顶部品牌使用提供的智物标志，只显示“智物”。点击右侧频道名称即可切换网络，也可以创建频道或用邀请码加入频道。**一个频道对应一个独立网络**，成员、群聊、Agent 和任务按网络管理。默认频道名称为“wnds 实验室”。

创建频道时请填写完整标识，例如 `研发组#035218`。名称可以相同，六位编号全局唯一且固定。旧频道与注册时自动创建的默认频道会获得编号。管理员可以复制包含编号的完整邀请，同事在「加入频道」中粘贴即可；仍有效的旧邀请码可在前面补上频道编号和一个空格后继续使用。

已经打通：真实账号与工作空间 → 群聊 → @ 选择能力 → 持久任务队列 → 独立 Agent 领取 → 进度与结果回传 → 原群实时更新。

主界面沿用智物蓝白系统图标，增加群聊筛选、调用对象标签、键盘选择 Agent、本群任务列表及手机任务抽屉。交互与素材说明见[工作台设计说明](docs/workspace-design.md)。

任务中心提供列表与看板、真实进度与执行记录、待我处理筛选、审批及补充信息表单、结果预览和下载，可直接返回来源群聊并定位发起消息。详见[任务中心交互说明](docs/task-center.md)。

0.3 新增文件与版本、专题工作单、资源台账和自动化规则，并补齐通知、Agent 诊断和全历史检索。使用方式、权限与备份恢复见[智慧办公室 0.3 使用说明](docs/office-v03.md)。

## 本地启动

需要 Node.js 24+、npm。

```bash
npm ci
npm run dev
```

打开 http://127.0.0.1:4317 ，首次创建账号。默认数据库是 `.data/zhiwu.sqlite`，启动时自动应用 `drizzle/` 中尚未执行的迁移。重启会保留账号、消息、Agent 和任务。可以在不同浏览器创建真实账号，通过频道菜单的“加入频道”加入同一个网络，再新建群聊。

每个新空间会安装两个可执行的参考扩展：**文字统计助手**、**清单整理助手**。它们实际计算收到的文本。全新数据库不会预置人类账号或业务对话；本地测试账号由下面的联调脚本按需生成。

在群聊输入 `@` 选择 Agent，或点击输入框旁的 `@`。一条消息可调用多个 Agent，各自产生独立任务。多能力或复杂参数会显示基于 Agent Schema 的表单。任务详情可查看进度、输出、事件、等待补充与审批；发起者或空间管理员可以暂停、继续和取消。

## 对话式登录

登录页由智物 Agent 分步引导邮箱、称呼和私密验证，机器人随输入、验证和结果切换姿态与场景。复用原有账号接口，单频道自动进入，多频道可选择。[交互与本地预览说明](docs/conversational-login.md)。

## 紧凑群聊与引用回复

会话栏提供聊天 / 通讯录与搜索；群聊使用连续消息分组、时间分隔线、轻量任务摘要和紧凑输入框。支持真实引用回复、原消息跳转及引用草稿恢复；任务过程和成果仍可展开查看。交互、引用接口与本地测量见[工作台说明](docs/workspace-design.md)。

## 多人协作、个人设置与语音输入

右上角「个人设置」可修改头像、昵称、部门岗位和简介，保存主题、消息密度、通知角标和默认频道；本地账号支持修改密码、查看与退出其他登录设备。会话右上角「…」支持置顶和静音；消息星标可加入「工作台 → 我的收藏」，并定位原消息。[使用与权限说明](docs/people-and-collaboration.md)。

语音入口位于群聊输入工具栏，支持录音或上传音频，识别结果先进入可编辑草稿。默认使用独立的本地识别适配服务；[安装、启动与替换服务](docs/voice-input.md)。

```bash
npm run test:users    # 仅限 localhost；创建/复用 6 个测试账号并执行多人联调
npm run voice:start   # 需先完成本地识别环境与 .env 配置
```

账号及密码保存在忽略提交的 `.data/fixtures/测试账号.md`。五个账号共享测试网络，隔离账号留在独立网络；需要同时用界面登录时，请使用独立浏览器或浏览器配置文件。同一浏览器的普通标签页共用登录 Cookie。

本轮本地验收结果见[开发与测试记录](docs/iterations/afternoon-development.md)。

## 快捷登录

登录区新增微信、Google 和 Apple 入口；邮箱登录保留。未配置应用凭证时，入口悬停提示“待开通”，配置后使用真实 OAuth 授权及服务端回调。配置步骤与当前验证范围见[第三方登录说明](docs/social-login.md)。

## 接入第一个独立 Agent

1. 打开「Agent → 注册 Agent」，通过表单填写基本信息、配置能力；或切换到「导入清单」，导入 `examples/text-agent.manifest.json`。
2. 选择仅自己、当前频道或指定群聊，校验后注册，保存只显示一次的连接凭证。[表单接入与共享说明](docs/agent-onboarding.md)
3. 将 `.env.example` 复制为 `.env`，填入 `ZW_AGENT_TOKEN`；本地平台地址保持默认值。
4. 在另一个终端启动：

```bash
node --env-file=.env examples/text-agent.mjs
```

5. 在网页邀请该 Agent 加入群聊，发送 `@独立文本 Agent 帮我统计这段文字`。连接状态来自真实心跳，任务由这个独立进程领取并计算。

`.env` 不会被 npm 自动读取；上面的 `--env-file` 会明确加载它。也可以由进程管理器注入环境变量，再运行 `npm run agent:text`。

新增报销、请假、打印机或模型节点时，提交新的 Manifest 并实现对应 handler。平台只处理身份、权限、契约、队列和状态，不需要在核心中加入业务分支。[接入协议与 SDK](docs/agent-protocol.md) 包含完整约定。

## 惠普打印机设备 Agent

新增独立的 macOS/CUPS 打印机适配器，通过现有 Agent 注册、群聊调用和资源状态接口接入，无需修改平台核心。支持 Bonjour 发现、IPP 状态与耗材读取、Responses 模型解读，以及每分钟向资源台账回报设备状态。本轮权限固定为只读，不提交打印任务或修改打印机设置；设备未发现时保持「未知」，Agent 在线不代表实体打印机在线。

本地配置位于忽略提交的 `.data/printer-agent.env`，启动命令为 `npm run agent:printer`。注册、设备地址绑定、排障步骤与实际验证范围见[打印机 Agent 说明](docs/printer-agent.md)。

## 接入已有模型节点

**论文阅读小助手**支持在群聊上传论文、生成按原文页码核对的中文精读 PDF，并从结果卡片下载。入口和本地运行方式见[论文阅读小助手](docs/paper-reader.md)。

新增 **群聊秘书、文档助手、知识库助手、项目督办**，复用系统管家的私有 API 与 `gpt-6.2-sol`。支持带来源的群聊总结、真实 Markdown 文件生成、显式纳入资料后的知识问答、真实工作单创建与进展分析。系统管家可通过普通能力目录分派给四者，进度与成果回到执行群。启动命令为 `npm run agent:office`；安装、范围和验收见[四个办公 Agent](docs/office-team.md)。

已经接入的「系统管家」使用既有私有 API，并显式选择 `gpt-6.2-sol`。它在 Ethan 的「wnds 实验室」共享，服务台群名为「系统管家 · 服务台」。除问答、状态巡检和使用指南外，用户可直接 @ 它创建群聊、邀请 Agent、分派任务；子任务在执行群聊回传进度与结果，管家汇总实际状态并提供跳转入口。独立进程启动命令为 `npm run agent:steward`；配置、权限范围和验证记录见[系统管家说明](docs/system-steward.md)。

导入 `examples/model-agent.manifest.json`，取得该 Agent 的独立凭证。在运行 Agent 的节点中设置：

```dotenv
ZW_PLATFORM_URL=http://127.0.0.1:4317
ZW_AGENT_TOKEN=<该模型 Agent 的连接凭证>
MODEL_BASE_URL=http://127.0.0.1:8000/v1
MODEL_NAME=<节点实际提供的模型名>
MODEL_API_KEY=<按模型服务需要填写>
```

```bash
node --env-file=.env examples/model-agent.mjs
```

示例调用 `/chat/completions`，可以对接提供此接口的模型服务；vLLM 的对应接口见[官方文档](https://docs.vllm.ai/en/stable/serving/online_serving/openai_compatible_server/)。模型地址、访问密钥和调用逻辑都留在 Agent 进程中。此版本没有替你连接尚未提供地址和凭证的模型节点或实体设备。

## 目录与部署

| 目录 | 职责 |
| --- | --- |
| `web/` | 浏览器客户端、@ 交互、Schema 表单、群聊和任务视图 |
| `core/` | 通用协议、授权、消息、任务状态机；不包含设备和业务实现 |
| `server/node.mjs` | Node HTTP、本地账号与 SQLite 运行入口 |
| `server/worker.mjs` | 同一核心的 Cloudflare Worker / D1 运行入口 |
| `db/schema.ts`、`drizzle/` | 数据定义与追加式迁移 |
| `sdk/agent.mjs` | 独立 Agent SDK：领取、心跳、事件重试、等待与恢复 |
| `extensions/` | 独立于核心的内置参考能力 |
| `examples/` | 外部文本 Agent、模型 Agent 与 Manifest |
| `test/` | 使用真实 HTTP 和临时 SQLite 的集成测试 |

```bash
npm test
npm run build
node scripts/verify-worker.mjs
```

构建生成 `dist/server/index.js`，包含 Worker API 和浏览器静态资源。现有私有 Site 通过 `.openai/hosting.json` 声明 `DB` 绑定；发布流程将 `drizzle/` 的迁移应用到 D1。

本地采用邮箱/密码和 HttpOnly 会话 Cookie；私有 Site 采用宿主注入的已认证身份。两种入口共用平台核心和 Agent 协议，数据库分别独立。向本地 Node 伪造宿主身份头不会获得登录身份。

私有 Site 的外部 Agent 还需要宿主的服务访问凭证，放在 Agent 环境变量 `ZW_SITES_SERVICE_TOKEN` 中。它只通过宿主的访问网关，业务接口仍必须校验各 Agent 的 `ZW_AGENT_TOKEN`。空间邀请码只授予平台内成员身份，不改变 Site 的访问范围。

本地默认只监听回环地址。部署到内网反向代理后，设置 `HOST`、`PORT`、`APP_ORIGIN` 和持久化 `DATABASE_PATH`；`APP_ORIGIN` 为浏览器实际访问的地址。反向代理需保留 Host、禁止缓存 `/api/` 并及时转发 SSE。Node 服务只信任自己的会话，不根据客户端身份头自动登录。

## 已验证的范围

后端集成测试覆盖跨账号消息、会话隔离、注册与凭证、Schema 校验、消息和事件去重、并发租约、版本固定、取消后的回调隔离、等待恢复、共享撤销、SSE 和数据库重启。一个全新温度换算能力通过 SDK 完成了真实任务，测试前后核心文件摘要相同。

浏览器联调使用两个隔离账号和一个独立 Agent 子进程，覆盖群聊、@ 多 Agent、注册、共享、自动参数表单、任务回传、成果下载、刷新保留和手机布局。

当前协作支持多个 Agent 并行执行以及人参与的等待步骤。设备接入已有独立的 macOS/CUPS 只读打印机适配器；实体设备是否连通以实测结果为准。自动拆解与依赖编排、更多设备适配、企业 SSO 和生产级多实例调度可以在这套契约上继续建设。详见[架构与运行约定](docs/architecture.md)。
