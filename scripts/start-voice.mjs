import {spawn} from 'node:child_process';
import {existsSync} from 'node:fs';
const python=process.env.ASR_PYTHON||'.data/voice-venv/bin/python';
if(!existsSync(python)){console.error('请先按 docs/voice-input.md 安装本地语音依赖。');process.exit(1);}
const processASR=spawn(python,['scripts/asr-local.py'],{stdio:'inherit',env:{...process.env,HF_HUB_OFFLINE:'1',HF_HUB_DISABLE_XET:'1'}});
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>processASR.kill(sig));
processASR.on('exit',code=>process.exit(code??1));
