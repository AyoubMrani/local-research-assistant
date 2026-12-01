"""GPU helpers: make CUDA DLLs visible on Windows and free VRAM between models."""
import gc
import os
import sys


def setup_cuda_dlls() -> None:
    """faster-whisper (CTranslate2) needs cuBLAS/cuDNN DLLs; reuse the ones shipped with torch."""
    if sys.platform != "win32":
        return
    try:
        import torch  # noqa: F401  (loading torch registers its lib dir)
        lib = os.path.join(os.path.dirname(torch.__file__), "lib")
        if os.path.isdir(lib):
            os.add_dll_directory(lib)
            os.environ["PATH"] = lib + os.pathsep + os.environ.get("PATH", "")
    except ImportError:
        pass


def device() -> str:
    import torch
    return "cuda" if torch.cuda.is_available() else "cpu"


def free_vram() -> None:
    gc.collect()
    try:
        import torch
        if torch.cuda.is_available():
            torch.cuda.empty_cache()
            torch.cuda.ipc_collect()
    except ImportError:
        pass


def vram_used_mb() -> int:
    try:
        import torch
        if torch.cuda.is_available():
            free, total = torch.cuda.mem_get_info()
            return (total - free) // (1024 * 1024)
    except Exception:
        pass
    return -1


_INFO: dict | None = None


def info() -> dict:
    """What the AI actually runs on. Cached: the torch/CUDA answer can't change while running."""
    global _INFO
    if _INFO is not None:
        return _INFO
    out = {"cuda": False, "name": "CPU", "total_mb": 0}
    try:
        import torch
        if torch.cuda.is_available():
            _, total = torch.cuda.mem_get_info()
            out = {"cuda": True, "name": torch.cuda.get_device_name(0), "total_mb": total // (1024 * 1024)}
    except Exception:
        pass
    _INFO = out
    return out
