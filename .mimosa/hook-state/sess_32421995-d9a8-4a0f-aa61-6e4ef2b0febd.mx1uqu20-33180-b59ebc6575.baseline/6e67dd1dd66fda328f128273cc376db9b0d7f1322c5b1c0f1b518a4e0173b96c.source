# 集锦与回合片段剪辑（依赖 ffmpeg，缺失时抛 RuntimeError 由上层降级）

import subprocess
import shutil
from pathlib import Path
from tempfile import NamedTemporaryFile

FFMPEG = shutil.which("ffmpeg")


def _require_ffmpeg():
    if not FFMPEG:
        raise RuntimeError("ffmpeg 不可用")


def cut_clips_and_highlight(video_path: str, task_media: Path, rallies: list[dict], progress_cb=None) -> None:
    """切出每回合片段 + 拼接集锦（取最长的前 5 回合，每段截至 8 秒）。

    rallies 中的 clip 字段会被写为相对 web 媒体路由的路径。
    """
    _require_ffmpeg()
    video_path = str(video_path)

    for i, r in enumerate(rallies, 1):
        out = task_media / f"rally-{i:02d}.mp4"
        dur = max(0.3, r["end"] - r["start"])
        subprocess.run(
            [
                FFMPEG, "-y", "-loglevel", "error",
                "-ss", str(r["start"]), "-i", video_path, "-t", str(dur),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                "-c:a", "aac", "-movflags", "+faststart",
                str(out),
            ],
            check=True,
        )
        r["clip"] = f"rally-{i:02d}.mp4"
        if progress_cb:
            progress_cb(i / (len(rallies) + 1))

    # 集锦：时长前 5 的回合，每段最多 8 秒
    top = sorted(rallies, key=lambda r: r["durationSec"], reverse=True)[:5]
    if not top:
        return

    parts: list[Path] = []
    for i, r in enumerate(top, 1):
        if r["clip"] is None:
            continue
        out = task_media / f"hl-{i:02d}.mp4"
        dur = min(8.0, r["durationSec"])
        subprocess.run(
            [
                FFMPEG, "-y", "-loglevel", "error",
                "-ss", str(r["start"]), "-i", video_path, "-t", str(dur),
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                "-c:a", "aac", "-movflags", "+faststart",
                str(out),
            ],
            check=True,
        )
        parts.append(out)

    if not parts:
        return

    if progress_cb:
        progress_cb(0.9)

    with NamedTemporaryFile("w", suffix=".txt", delete=False, encoding="utf-8") as f:
        for p in parts:
            f.write(f"file '{p.as_posix()}'\n")
        list_path = f.name
    try:
        subprocess.run(
            [
                FFMPEG, "-y", "-loglevel", "error",
                "-f", "concat", "-safe", "0", "-i", list_path,
                "-c:v", "libx264", "-preset", "veryfast", "-crf", "23",
                "-c:a", "aac", "-movflags", "+faststart",
                str(task_media / "highlight.mp4"),
            ],
            check=True,
        )
    finally:
        Path(list_path).unlink(missing_ok=True)
