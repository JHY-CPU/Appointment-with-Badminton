# 集锦与回合片段剪辑（依赖 ffmpeg，缺失时抛 RuntimeError 由上层降级）

import shutil
import subprocess
from pathlib import Path
from tempfile import NamedTemporaryFile

FFMPEG = shutil.which("ffmpeg")

# 单个回合片段的时长上限：真实回合很少超过 60 秒，更长的多半是追踪跟丢后把多回合连成了一片
MAX_RALLY_CLIP_SEC = 60.0
# 最多切出多少个回合片段（取时长最长的），避免长视频产生上百个转码任务和海量文件
MAX_RALLY_CLIPS = 40


def _require_ffmpeg():
    if not FFMPEG:
        raise RuntimeError("ffmpeg 不可用")


def cut_clips_and_highlight(video_path: str, task_media: Path, rallies: list[dict], progress_cb=None) -> None:
    """切出每回合片段 + 拼接集锦（取最长的前 5 回合，每段截至 8 秒）。

    rallies 中的 clip 字段会被写为相对 web 媒体路由的路径；未切片段的回合 clip 保持 None。
    """
    _require_ffmpeg()
    video_path = str(video_path)

    # 只给时长最长的前 MAX_RALLY_CLIPS 个回合切片段，其余回合在页面上不显示回放
    clip_order = sorted(range(len(rallies)), key=lambda i: rallies[i]["durationSec"], reverse=True)[
        :MAX_RALLY_CLIPS
    ]
    for pos, i in enumerate(clip_order, 1):
        r = rallies[i]
        out = task_media / f"rally-{i + 1:02d}.mp4"
        dur = max(0.3, min(r["end"] - r["start"], MAX_RALLY_CLIP_SEC))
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
        r["clip"] = f"rally-{i + 1:02d}.mp4"
        if progress_cb:
            progress_cb(pos / (len(clip_order) + 1))

    # 集锦：时长前 5 的回合，每段最多 8 秒
    top = [r for r in sorted(rallies, key=lambda r: r["durationSec"], reverse=True) if r["clip"]][:5]
    if not top:
        return

    parts: list[Path] = []
    try:
        for i, r in enumerate(top, 1):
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
    finally:
        # 集锦的临时分片拼接完就没有用了，无论成功失败都清掉，避免每个任务多占 5 个视频文件
        for p in parts:
            p.unlink(missing_ok=True)
