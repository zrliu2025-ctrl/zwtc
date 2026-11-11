# zwtec · 0.2.0 本地调试版

打包日期：2026-11-11。

本版本包含已完成的登录注册、独立频道网络、真实群聊、多 Agent @ 调用、任务状态与结果回传、表单注册 Agent、能力配置、当前频道或指定群聊共享，以及新一套平台 3D 图标。默认频道名称为「wnds 实验室」。

任务中心本轮优化已暂停，未完成的文件不包含在此版本。现有任务功能保持可用。

## 启动

需要 Node.js 24+ 和 npm。

```sh
npm ci
npm run dev
```

打开 http://127.0.0.1:4317 ，首次使用创建账号。数据库会自动创建在 `.data/zhiwu.sqlite`。

如需配置模型节点、第三方登录或外部 Agent，复制 `.env.example` 为 `.env`，按 README 和 docs 中说明填写。

## 校验

- 52 项自动化测试通过。
- `npm run build` 构建通过。
- `node scripts/verify-worker.mjs` 校验通过。

源码包不包含本机数据库、账号会话、运行凭证、node_modules、测试截图和未完成的任务中心改动。依赖由 package-lock.json 固定。`dist/` 可通过构建命令重新生成。本次仅打包和上传代码，不执行部署。
