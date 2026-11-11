智物 Zhiwu 协作平台 · 可运行前后端框架 0.2

完整说明请阅读 README.md。

本地：Node.js 24+，npm ci，然后 npm run dev。
打开 http://127.0.0.1:4317，首次创建真实账号。
数据保存在 .data/zhiwu.sqlite，支持跨浏览器账号与群聊同步。

Agent 接入协议：docs/agent-protocol.md
架构说明：docs/architecture.md
外部 Agent 示例：examples/ 与 sdk/agent.mjs
验证：npm test
Worker 构建：npm run build

已由真实后端保存消息、Agent 注册、共享、任务与回传状态。
内置参考 Agent 实际计算文本；真实模型和设备按需配置各自 Agent 进程。
