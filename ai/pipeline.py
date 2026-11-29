"""
羽你有约 · 视频分析管线

从视频中提取羽毛球轨迹 → 切分回合 → 输出统计与集锦。
设计目标：**可插拔追踪器 + 开箱即用**。

## 管线流程

```
probe（ffprobe/CV 探测时长帧率）
  → track_ball（逐帧追踪球体，输出轨迹点序列）
  → detect_rallies（按轨迹断档切分回合）
  → count_hits（按球速峰值估算击球次数）
  → clips（ffmpeg 切出每回合片段 + 拼接集锦，无 ffmpeg 时自动跳过）
  → result.json（统计 + 回合列表 + 媒体路径）
```

## 追踪器

- **SimpleDetector（默认，开箱即用）**：OpenCV 高亮小目标运动追踪。
  对固定机位、球场背景较暗的视频效果良好；无需任何模型权重。
- **TrackNetV3Detector（可选升级）**：接入 TrackNetV3 官方权重，精准追踪高速小球。
  启用方式见 README.md「接入 TrackNetV3」——权重就位后自动生效，失败自动回退 SimpleDetector。
"""

import json
import math
from pathlib import Path

import cv2
import numpy as np


def imwrite_unicode(path: str | Path, img: np.ndarray) -> bool:
    """Windows 下 cv2.imwrite 对非 ASCII 路径（如中文项目名）会静默失败，
    改用 imencode + 字节写入。"""
    ok, buf = cv2.imencode(Path(path).suffix, img)
    if not ok:
        return False
    Path(path).write_bytes(buf.tobytes())
    return True


def probe_video(video_path: str) -> dict:
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError("无法打开视频文件")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    cap.release()
    return {
        "fps": round(fps, 2),
        "frames": frames,
        "width": width,
        "height": height,
        "durationSec": round(frames / fps, 2) if fps else 0,
    }


def track_ball_simple(video_path: str, progress_cb=None) -> list[tuple[float, float, float]]:
    """SimpleDetector：逐帧寻找高亮小目标，结合运动连续性锁定球体。

    返回轨迹点 [(t_sec, x, y), ...]。
    """
    cap = cv2.VideoCapture(str(video_path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    width = cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280
    points: list[tuple[float, float, float]] = []

    prev: tuple[float, float] | None = None
    lost = 0
    lose_reset = max(int(fps * 0.5), 5)  # 连续丢失 0.5s 才重置跟踪
    max_step = width * 0.16  # 单帧最大位移（球不可能瞬移）
    min_area, max_area = 2, 160
    max_side = 40

    frame_idx = 0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    last_report = 0.0

    while True:
        ret, frame = cap.read()
        if not ret:
            break
        t = frame_idx / fps

        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        _, th = cv2.threshold(gray, 235, 255, cv2.THRESH_BINARY)
        contours, _ = cv2.findContours(th, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)

        candidates: list[tuple[float, float, float]] = []
        for c in contours:
            area = cv2.contourArea(c)
            if area < min_area or area > max_area:
                continue
            x, y, w, h = cv2.boundingRect(c)
            if w > max_side or h > max_side:
                continue
            candidates.append((x + w / 2, y + h / 2, area))

        chosen: tuple[float, float] | None = None
        if prev is not None:
            best_d = max_step
            best: tuple[float, float] | None = None
            for cx, cy, _a in candidates:
                d = math.hypot(cx - prev[0], cy - prev[1])
                if d < best_d:
                    best_d = d
                    best = (cx, cy)
            chosen = best
        elif candidates:
            # 尚未锁定目标：取最亮区域中的最大斑块作为初始目标
            chosen = max(candidates, key=lambda c: c[2])[:2]

        if chosen is not None:
            prev = chosen
            lost = 0
            points.append((t, chosen[0], chosen[1]))
        else:
            lost += 1
            if lost > lose_reset:
                prev = None

        frame_idx += 1
        if progress_cb and total:
            ratio = frame_idx / total
            if ratio - last_report >= 0.05:  # 每 5% 回调一次
                last_report = ratio
                progress_cb(ratio)

    cap.release()
    return points


def track_ball(video_path: str, progress_cb=None) -> tuple[list[tuple[float, float, float]], str]:
    """追踪入口：优先 TrackNetV3（权重就位时），失败回退 SimpleDetector。"""
    try:
        from detector import track_ball_tracknet  # 可选升级，见 ai/README.md

        points = track_ball_tracknet(video_path, progress_cb)
        if points:
            return points, "tracknet-v3"
    except Exception:
        pass
    return track_ball_simple(video_path, progress_cb), "simple-cv"


def detect_rallies(points: list[tuple[float, float, float]], min_gap: float = 1.2, min_len: float = 0.8) -> list[dict]:
    """按轨迹断档切分回合：轨迹点间隔超过 min_gap 秒视为回合间隙。"""
    if not points:
        return []
    rallies: list[list[tuple[float, float, float]]] = []
    cur = [points[0]]
    for p in points[1:]:
        if p[0] - cur[-1][0] <= min_gap:
            cur.append(p)
        else:
            rallies.append(cur)
            cur = [p]
    rallies.append(cur)

    out = []
    for r in rallies:
        start, end = r[0][0], r[-1][0]
        if end - start >= min_len:
            out.append({"start": round(start, 2), "end": round(end, 2), "points": r})
    return out


def count_hits(rally_points: list[tuple[float, float, float]], fps: float) -> tuple[int, list[float]]:
    """击球次数估算：球速局部峰值（方向反转处）计数。返回 (次数, 时刻列表)。"""
    if len(rally_points) < 3:
        return 0, []
    speeds: list[float] = []
    times = [p[0] for p in rally_points]
    for i in range(1, len(rally_points)):
        dt = rally_points[i][0] - rally_points[i - 1][0]
        if dt <= 0:
            speeds.append(0.0)
            continue
        d = math.hypot(rally_points[i][1] - rally_points[i - 1][1], rally_points[i][2] - rally_points[i - 1][2])
        speeds.append(d / dt)
    if not speeds:
        return 0, []

    thr = max(180.0, float(np.percentile(speeds, 90)) * 0.5)
    min_gap_sec = 0.25

    hits = 0
    hit_times: list[float] = []
    last_peak_t = -1.0
    for i in range(1, len(speeds) - 1):
        if speeds[i] >= speeds[i - 1] and speeds[i] >= speeds[i + 1] and speeds[i] > thr:
            t = times[i]
            if t - last_peak_t >= min_gap_sec:
                hits += 1
                hit_times.append(t)
                last_peak_t = t
    return hits, hit_times


def analyze_video(video_path: str, media_dir: Path, task_id: str, progress_cb=None) -> dict:
    """完整分析：追踪 → 回合 → 击球 → 统计 → 集锦。"""

    def report(stage: str, ratio: float):
        if progress_cb:
            progress_cb(stage, min(99, int(ratio)))

    probe = probe_video(video_path)

    # 任务媒体目录与首帧（供三期场地标定）
    task_media = media_dir / task_id
    task_media.mkdir(parents=True, exist_ok=True)
    cap0 = cv2.VideoCapture(str(video_path))
    ret0, first_frame = cap0.read()
    if ret0:
        imwrite_unicode(task_media / "first-frame.jpg", first_frame)
    cap0.release()

    report("tracking", 5)
    points, detector = track_ball(
        video_path, lambda r: report("tracking", 5 + r * 55)
    )
    # 持久化轨迹（三期场地标定/洞察复用，避免重跑追踪）
    (task_media / "trajectory.json").write_text(json.dumps(points), encoding="utf-8")
    report("rallies", 62)
    rallies = detect_rallies(points)

    report("hits", 68)
    rally_out = []
    total_hits = 0
    for i, r in enumerate(rallies, 1):
        hits, hit_times = count_hits(r["points"], probe["fps"])
        total_hits += hits
        rally_out.append({
            "index": i,
            "start": r["start"],
            "end": r["end"],
            "durationSec": round(r["end"] - r["start"], 2),
            "hits": hits,
            "hitTimes": [round(t, 2) for t in hit_times],
            "clip": None,
        })
    try:
        from clips import cut_clips_and_highlight

        report("clips", 72)
        cut_clips_and_highlight(
            video_path, task_media, rally_out, progress_cb=lambda r: report("clips", 72 + r * 24)
        )
    except RuntimeError:
        pass  # ffmpeg 不可用：输出纯统计结果

    longest = max(rally_out, key=lambda r: r["durationSec"], default=None)
    total_play = round(sum(r["durationSec"] for r in rally_out), 2)
    result = {
        "detector": detector,
        "durationSec": probe["durationSec"],
        "fps": probe["fps"],
        "frames": probe["frames"],
        "rallyCount": len(rally_out),
        "totalHits": total_hits,
        "totalPlaySec": total_play,
        "avgRallySec": round(total_play / len(rally_out), 2) if rally_out else 0,
        "longestRally": {"index": longest["index"], "durationSec": longest["durationSec"]} if longest else None,
        "rallies": [
            {k: v for k, v in r.items() if k != "points"} for r in rally_out
        ],
        "highlight": f"/api/media/{task_id}/highlight.mp4" if (task_media / "highlight.mp4").exists() else None,
    }

    (task_media / "result.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    report("done", 100)
    return result
