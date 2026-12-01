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


GPU_NOTE: dict = {"warning": None, "free_mb": None, "used_by_others_mb": None}
NEEDED_MB = 6500   # model (~5.6 GB) + context + working memory


def check_vram() -> None:
    """Before loading the model: if other programs (games, video editors…) hold GPU memory, the model won't
    fit and Windows silently moves part of it to normal RAM, which makes answers several times slower."""
    try:
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
        out = subprocess.run(["nvidia-smi", "--query-gpu=memory.free,memory.used,memory.total",
                              "--format=csv,noheader,nounits"], capture_output=True, text=True, timeout=10,
                             creationflags=flags).stdout.strip().splitlines()[0]
        free, used, total = (int(x) for x in out.split(", "))
    except Exception:  # noqa: BLE001 — no NVIDIA GPU / no driver tool: nothing to report
        return
    GPU_NOTE.update(free_mb=free, used_by_others_mb=used)
    if free < NEEDED_MB:
        GPU_NOTE["warning"] = (f"Other programs are using {used / 1024:.1f} GB of your {total / 1024:.0f} GB graphics "
                               f"memory, so the language model doesn't fully fit and answers will be slower. "
                               f"Close games or other GPU-heavy apps, then restart the model for full speed.")
    else:
        GPU_NOTE["warning"] = None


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
        "-np", "1",          # one user, one request at a time: less memory, ~2x faster on a full GPU
    ]
    check_vram()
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
