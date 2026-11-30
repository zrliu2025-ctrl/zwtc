#!/usr/bin/python3
"""Publish a new GitHub main revision through the host's existing release tool."""
import fcntl
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path.home() / 'zhiwu-team'
REPO = ROOT / 'github.git'
STATE = ROOT / '.auto-deploy-state.json'
BRANCH = 'refs/heads/main'
RETRY_SECONDS = 300


def save_state(data):
    with tempfile.NamedTemporaryFile('w', dir=ROOT, delete=False) as f:
        tmp = Path(f.name)
        try:
            json.dump(data, f)
            f.write('\n')
            f.flush()
            os.fsync(f.fileno())
        except BaseException:
            tmp.unlink(missing_ok=True)
            raise
    try:
        os.replace(tmp, STATE)
    finally:
        tmp.unlink(missing_ok=True)


def check():
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    listing = subprocess.check_output(
        ['git', '--git-dir', REPO, 'ls-remote', '--exit-code', 'origin', BRANCH],
        text=True, timeout=60).strip().split()
    if len(listing) != 2 or listing[1] != BRANCH or not re.fullmatch(r'[0-9a-f]{40}|[0-9a-f]{64}', listing[0]):
        raise ValueError('GitHub main returned an unexpected ref')
    head = listing[0]
    if head == state.get('handled'):
        return
    if head == state.get('failed') and time.time() < state['retry_after']:
        return
    print(f'检查到 GitHub main {head}，开始发布', flush=True)
    try:
        # The release tool owns the deployment lock, tests, backup, switch and recovery.
        subprocess.run([ROOT / 'release', 'publish', head], check=True)
        tree = subprocess.check_output(['git', '--git-dir', REPO, 'rev-parse', head + '^{tree}'], text=True).strip()
        live = json.loads((ROOT / 'current/.team-version.json').read_text())
        if tree != live['tree']:
            raise RuntimeError('线上源码与本次 GitHub 提交不一致')
        ca = Path.home() / 'zhiwu/shared/gateway/state/caddy/pki/authorities/local/root.crt'
        result = subprocess.check_output([
            'curl', '--noproxy', '*', '--fail', '--silent', '--show-error', '--max-time', '10',
            '--retry', '2', '--retry-connrefused', '--cacert', ca,
            '--connect-to', '10.154.22.10:14318:127.0.0.1:14318',
            'https://10.154.22.10:14318/api/health'])
        if json.loads(result).get('ok') is not True:
            raise RuntimeError('NGINX HTTPS 健康检查失败')
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError):
        state.update(failed=head, retry_after=int(time.time()) + RETRY_SECONDS)
        save_state(state)
        raise
    save_state({'handled': head, 'version': live['version']})
    print(f"已验证 GitHub {head}，线上版本 {live['version']}", flush=True)


if __name__ == '__main__':
    os.umask(0o077)
    with (ROOT / '.auto-deploy.lock').open('a') as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit(0)
        try:
            check()
        except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
            sys.exit(f'自动部署检查失败，将按定时器重试：{error}')
