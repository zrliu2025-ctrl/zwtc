"""Loopback-only, ephemeral audio transcription adapter. Run with .data/voice-venv/bin/python."""
import asyncio
import io
import os
import secrets
import time
from contextlib import asynccontextmanager

import av
import numpy as np
from fastapi import FastAPI, File, Header, UploadFile
from fastapi.responses import JSONResponse
from faster_whisper import WhisperModel

KEY = os.environ.get('ASR_API_KEY', '')
MODEL = os.environ.get('ASR_MODEL', 'small')
MODEL_ROOT = os.environ.get('ASR_MODEL_DIRECTORY', '.data/asr-models')
MAX_BYTES = 8 * 1024 * 1024
engine = None
busy = asyncio.Semaphore(1)

@asynccontextmanager
async def lifespan(app):
    global engine
    if len(KEY) < 24:
        raise RuntimeError('Set a private ASR_API_KEY with at least 24 characters')
    engine = WhisperModel(MODEL, device='cpu', compute_type='int8', cpu_threads=4, num_workers=1,
                          download_root=MODEL_ROOT, local_files_only=True)
    yield

app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

def error(status, code):
    return JSONResponse({'error': {'code': code}}, status_code=status)

def authorized(value):
    return bool(KEY) and secrets.compare_digest(value or '', 'Bearer ' + KEY)

@app.middleware('http')
async def guard_upload(request, call_next):
    if not authorized(request.headers.get('authorization')):
        return error(401, 'UNAUTHORIZED')
    if request.method == 'POST':
        try:
            length = int(request.headers.get('content-length', '0'))
        except ValueError:
            return error(400, 'AUDIO_SIZE')
        if length <= 0:
            return error(411, 'LENGTH_REQUIRED')
        if length > MAX_BYTES + 65536:
            return error(413, 'AUDIO_SIZE')
    return await call_next(request)

@app.get('/health')
async def health(authorization: str | None = Header(default=None)):
    if not authorized(authorization):
        return error(401, 'UNAUTHORIZED')
    return {'ready': engine is not None, 'model': MODEL}

def recognize(raw):
    # Decode at most 60 seconds into memory, never persist recordings.
    samples = []
    count = 0
    try:
        with av.open(io.BytesIO(raw)) as source:
            stream = source.streams.audio[0]
            resampler = av.AudioResampler(format='s16', layout='mono', rate=16000)
            for frame in source.decode(stream):
                for item in resampler.resample(frame):
                    part = item.to_ndarray().flatten()
                    count += len(part)
                    if count > 60 * 16000:
                        return error(422, 'AUDIO_DURATION')
                    samples.append(part)
            for item in resampler.resample(None):
                part = item.to_ndarray().flatten()
                count += len(part)
                if count > 60 * 16000:
                    return error(422, 'AUDIO_DURATION')
                samples.append(part)
    except Exception:
        return error(400, 'AUDIO_INVALID')
    if not samples or count < 1600:
        return error(422, 'NO_SPEECH')
    audio = np.concatenate(samples).astype(np.float32) / 32768.0
    if float(np.max(np.abs(audio))) < .002:
        return error(422, 'NO_SPEECH')
    segments, info = engine.transcribe(audio, language='zh', beam_size=3, vad_filter=True,
                                      condition_on_previous_text=False, hallucination_silence_threshold=1.5)
    text = ''.join(segment.text for segment in segments if segment.no_speech_prob < .7).strip()
    if not text:
        return error(422, 'NO_SPEECH')
    return {'text': text, 'duration': round(len(audio) / 16000, 2), 'language': info.language}

@app.post('/v1/audio/transcriptions')
async def transcribe(file: UploadFile = File(...), authorization: str | None = Header(default=None)):
    if not authorized(authorization):
        await file.close()
        return error(401, 'UNAUTHORIZED')
    if busy.locked():
        await file.close()
        return error(429, 'BUSY')
    raw = await file.read(MAX_BYTES + 1)
    await file.close()
    if not raw or len(raw) > MAX_BYTES:
        return error(413, 'AUDIO_SIZE')
    async with busy:
        started = time.monotonic()
        result = await asyncio.to_thread(recognize, raw)
        # Log operational timing only: no text, filename, audio or credentials.
        print(f'ASR completed in {time.monotonic() - started:.2f}s', flush=True)
        return result

if __name__ == '__main__':
    import uvicorn
    uvicorn.run(app, host='127.0.0.1', port=int(os.environ.get('ASR_PORT', '4320')), access_log=False)
