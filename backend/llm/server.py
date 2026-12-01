"""Start / stop the bundled llama-server (so audio jobs can free the GPU)."""
import subprocess
import time
import urllib.request

from core.config import LLAMA_SERVER, LLM_CONTEXT, LLM_HOST, LLM_PORT, llm_model_file

_proc: subprocess.Popen | None = None


def is_up() -> bool:
    try:
        with urllib.request.urlopen(f"http://{LLM_HOST}:{LLM_PORT}/health", timeout=1) as r:
            return r.status == 200
    except Exception:
        return False


def start(ctx: int = LLM_CONTEXT, timeout: float = 180) -> None:
    global _proc
    if is_up():
        return
    cmd = [
        str(LLAMA_SERVER), "-m", str(llm_model_file()),
        "--host", LLM_HOST, "--port", str(LLM_PORT),
        "-ngl", "99", "-c", str(ctx),
        "-fa", "on", "--cache-type-k", "q8_0", "--cache-type-v", "q8_0",
        "--jinja", "--no-webui",
    ]
    flags = subprocess.CREATE_NO_WINDOW if hasattr(subprocess, "CREATE_NO_WINDOW") else 0
    _proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=flags)
    t0 = time.time()
    while time.time() - t0 < timeout:
        if _proc.poll() is not None:
            raise RuntimeError(f"llama-server exited with code {_proc.returncode}")
        if is_up():
            return
        time.sleep(0.5)
    raise TimeoutError("llama-server did not become ready")


def stop() -> None:
    global _proc
    if _proc and _proc.poll() is None:
        _proc.terminate()
        try:
            _proc.wait(10)
        except subprocess.TimeoutExpired:
            _proc.kill()
    _proc = None
