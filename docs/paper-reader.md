# 论文阅读小助手

在「论文阅读室」附上一篇 PDF，输入 `@论文阅读小助手 请精读这篇论文`。也可以将助手邀请到其他群。每个任务阅读一篇论文，结果卡片中的文件可直接下载。开启「简读」或写下「只解释公式 2」可得到短报告；单独追问时，请在消息中再次附上目标论文或链接。

助手沿用 [read-paper-zr](https://github.com/zrliu2025-ctrl/skill/tree/main/skills/read-paper-zr) 的三段式和九项精读内容，包括可核对的原文短引、页码、机制、证据与提问解答。阅读与 PDF 交付规则保存在 [SKILL.md](../extensions/paper-reader/SKILL.md)，运行时不依赖个人笔记库。

## 来源与交付范围

- 支持群聊明确附上的有文字层 PDF（8 MB、120 页以内），以及 arXiv、OpenReview、ACL Anthology 的公开论文链接。外链仅从规范的学术站点下载，不发送模型凭证。扫描稿需先 OCR。
- 支持 DOI 和以「公开检索：」开头的完整论文标题。通过 Crossref 核对身份；有受支持的全文入口时读取 PDF，仅有摘要时交付摘要级报告。遇到同题歧义或缺少材料时提示上传。附上的稿件优先，不用其内容对外检索。
- 识别有图注的候选页并给模型查看原页缩略图。可定位的独立原图裁取自原页；复杂矢量图保留完整来源页。长文分段核读后综合，摘引逐条匹配原页文本。模型解读与图页选择仍需读者结合原文判断。
- 报告按发起会话授权保存。群聊成果共享到该群，单人私聊成果归发起人。任务租约、会话成员和成果去重由平台校验。输入资料通过现有 GPT‑6 模型服务分析。

## 本地启动

复用办公团队的模型配置和 GPT‑6 版本。需要 Node 24，以及安装了 `extensions/paper-reader/requirements.txt` 所列依赖的 Python。macOS 默认寻找 Codex 工作区 Python，再回退到 PATH 上的 python3。可用 `PAPER_PYTHON` 指定 Python，`PAPER_FONT` 指定支持中文的 TrueType 字体，`PAPER_MODEL_TIMEOUT_MS` 设置独立阅读超时，默认四分钟。

```sh
npm run paper:setup -- --workspace-id <目标频道ID>
npm start
npm run agent:paper
```

平台和 Agent 分别在独立进程运行。首次安装将助手共享到指定频道，并在「论文阅读室」加入现有系统管家。凭证及心跳仅保存在本地 .data/paper-reader。使用已有频道再次安装会复用同一身份。其他频道使用独立的 PAPER_STATE_DIR。

可在服务运行时用一篇允许共享到阅读室的 PDF 验证群聊任务、真实模型和最终下载。该命令会向阅读室提交一次阅读请求。

```sh
node --env-file-if-exists=.data/office-team.env scripts/verify-paper-reader.mjs --pdf /path/to/paper.pdf
```
