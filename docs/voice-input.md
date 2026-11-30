# 语音输入与可替换识别适配器

消息输入工具栏的麦克风打开语音输入：点击“开始录音”才请求麦克风；停止后识别，取消则放弃本次输入。也可上传 WAV、MP3、M4A、WebM、Ogg 等音频。每次最长 60 秒、最大 8 MB。识别结果追加到发起会话的草稿，允许修改，再由用户发送；转写本身不创建消息、任务或成果文件。

默认适配器使用 [faster-whisper](https://github.com/SYSTRAN/faster-whisper) 的 small 模型、CPU int8，在本机处理音频。平台与识别引擎通过 OpenAI 兼容转写端点连接；新增引擎不用修改业务 Agent 协议或平台任务核心。

## 本地环境

本轮已在 `.data/voice-venv/` 安装 Python 3.12 环境，并下载模型到 `.data/asr-models/`；这些运行文件与私有配置均不提交。新机器可按以下方式准备，建议 Python 3.12：

```bash
python3.12 -m venv .data/voice-venv
.data/voice-venv/bin/python -m pip install -r scripts/voice-requirements.txt
HF_HOME=.data/hf-cache HF_HUB_DISABLE_XET=1 .data/voice-venv/bin/python -c "from faster_whisper import WhisperModel; WhisperModel('small',device='cpu',compute_type='int8',download_root='.data/asr-models')"
```

模型下载需要网络；服务启动使用 `local_files_only=True`，运行期不下载模型。使用代理时按自身环境配置可信证书与代理，依赖含 SOCKS 支持。

在忽略提交的 `.env` 中配置：

```dotenv
ASR_BASE_URL=http://127.0.0.1:4320/v1
ASR_MODEL=small
ASR_API_KEY=<自行生成的至少 24 字符随机密钥>
```

分别在两个终端执行 `npm run dev` 与 `npm run voice:start`。语音适配器只监听 `127.0.0.1:4320`，通过相同私有密钥验证平台请求；麦克风在 localhost 或 HTTPS 页面可用。模型/虚拟环境启动失败时可先正常使用文字聊天。

## 数据路径与故障恢复

浏览器录音 → 已登录的 `/api/voice/transcriptions` → 配置的识别服务 → 文本草稿。默认地址全程在本机。若管理员配置远程识别地址，界面在开始录音前说明音频将发往已配置的服务。

平台不持久化录音，也不向识别服务转发用户 Cookie。适配器处理临时音频上传后关闭文件，不保存转写内容和音频日志；仅记录执行耗时。界面关闭、取消、切换会话/频道、退出登录或页面进入后台时，录音音轨会释放；迟到的授权、文件读取与转写结果不会改写其他会话草稿。

拒绝权限、缺少麦克风、浏览器不支持、无声、过长、无效音频、服务忙、离线和超时均有明确反馈。已录制的音频在当前语音窗口内可重试识别；关闭后放弃。网关限制同账号单次并发、全局并发和请求频率；适配器按实际解码时长拒绝超长音频。

## 接口与验证

- `GET /api/voice/status`：登录后读取配置/就绪状态，不暴露地址和密钥。
- `POST /api/voice/transcriptions`：登录、同源验证，multipart 字段 `file`；返回文本、音频时长与耗时。
- 本地适配器 `GET /health` 与 `POST /v1/audio/transcriptions` 均要求 Bearer 密钥。
- Worker 构建保留清晰的功能不可用响应，未配置识别服务时不会模拟成功。

`test/voice.test.mjs` 检查鉴权、异常恢复、大小类型约束、取消与并发；`test/voice-input.test.mjs` 以可控麦克风接口检查状态流程。真实模型另由 `node scripts/verify-voice.mjs` 使用 `.data/voice-qa/office-sample.wav` 的固定中文合成音频执行验证，报告写入 `.data/fixtures/voice-result.json`。

本轮真实样例为“请帮我安排明天下午三点的团队会议，并通知研发部的同事。”，长 5.89 秒，初次检查约 2.58 秒；最终复核约 1.24 秒、再次识别约 1.19 秒，正文正确识别。以上是该机器的样例结果；未采集用户的真实麦克风。实际麦克风音质、口音、噪声及设备权限仍需在使用设备上试录确认。
