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
  → shots/tactical（F17：击球类型启发式分类 + 战术板统计）
  → clips（ffmpeg 切出每回合片段 + 拼接集锦，无 ffmpeg 时自动跳过）
  → annotate（F17：绘制轨迹/击球类型的 H.264 标注视频，失败自动降级）
  → result.json（统计 + 回合列表 + 媒体路径 + 击球类型/战术板/标注视频）
```

## 追踪器

- **SimpleDetector（默认，开箱即用）**：OpenCV 高亮小目标运动追踪。
  对固定机位、球场背景较暗的视频效果良好；无需任何模型权重，内存占用低。
- **TrackNetV3Detector（显式可选升级）**：接入 TrackNetV3 官方权重，精准追踪高速小球。
  仅当 `AI_DETECTOR=tracknet` 或 `AI_ENABLE_TRACKNET=true` 时才尝试（用户决策 4A：
  默认不加载 136MB 权重 + 全帧数组）；失败打印警告并回退 SimpleDetector。

## 资源上限

- `AI_MAX_WIDTH`（默认 1920，范围 320-3840）：SimpleDetector 读帧后若宽于上限，先等比例
  缩小再处理，降低长视频内存/耗时；轨迹坐标基于缩放后帧（回合切分/剪辑按时间，不受影响）。
"""

import json
import math
import os
import subprocess
from pathlib import Path

import cv2
import numpy as np

# F17：击球类型识别（纯函数）与标注视频生成（cv2 绘制 + ffmpeg 转码）
from annotate import annotate_video, annotated_video_enabled, ffmpeg_available, frame_time_sec
from shots import SHOT_TYPES, build_tactical, classify_shots


def _max_frame_width() -> int:
    """AI_MAX_WIDTH：追踪处理帧宽上限（默认 1920，范围 320-3840），越界夹到边界。

    默认 1920 只对 4K 等超宽视频降采样，1080p 比赛视频保持原始分辨率、检测精度不受影响；
    轨迹坐标在返回前会还原到原始分辨率（见 track_ball_simple），保证场地标定/热图/前端叠加一致。
    """
    raw = os.getenv("AI_MAX_WIDTH", "").strip()
    try:
        width = int(raw)
    except (TypeError, ValueError):
        return 1920
    return min(3840, max(320, width))


def tracknet_enabled() -> bool:
    """TrackNetV3 是否被显式启用（用户决策 4A：默认关闭，省内存）。

    `AI_DETECTOR=tracknet` 或 `AI_ENABLE_TRACKNET=true` 才启用，大小写不敏感。
    """
    detector = os.getenv("AI_DETECTOR", "").strip().lower()
    flag = os.getenv("AI_ENABLE_TRACKNET", "").strip().lower()
    return detector == "tracknet" or flag == "true"


def default_detector_name() -> str:
    """healthz 展示的默认检测器：只反映配置意图，TrackNet 实际失败时仍回退 simple-cv。"""
    return "tracknet-v3" if tracknet_enabled() else "simple-cv"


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

    返回轨迹点 [(t_sec, x, y), ...]；坐标统一为**原始视频分辨率**。
    宽超过 AI_MAX_WIDTH 时会先用缩放帧检测（省内存），再把检测坐标按缩放比例还原，
    这样下游场地标定（四点来自原始首帧）、热图、剪辑与前端叠加都保持同一坐标系。
    """
    cap = cv2.VideoCapture(str(video_path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    width = cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280
    max_width = _max_frame_width()  # AI_MAX_WIDTH：帧宽上限，默认 1920（只压 4K）
    points: list[tuple[float, float, float]] = []

    prev: tuple[float, float] | None = None
    lost = 0
    lose_reset = max(int(fps * 0.5), 5)  # 连续丢失 0.5s 才重置跟踪
    # 单帧最大位移按处理帧宽估算（内部追踪坐标都在缩放帧内）
    max_step = min(width, max_width) * 0.16  # 单帧最大位移（球不可能瞬移）
    min_area, max_area = 2, 160
    max_side = 40

    frame_idx = 0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    last_report = 0.0
    last_t = -1.0  # 上一帧的时间戳（秒），用于判断容器时间戳是否可信

    while True:
        ret, frame = cap.read()
        if not ret:
            break
        # 分辨率上限（用户决策 3A）：宽于 AI_MAX_WIDTH 的帧先等比例缩小再检测，省内存；
        # 检测出坐标后乘 inv_scale 还原到原始分辨率（下游标定/热图/前端一致）。
        inv_scale = 1.0
        if frame.shape[1] > max_width:
            scale = max_width / frame.shape[1]
            inv_scale = 1.0 / scale
            frame = cv2.resize(
                frame,
                (max_width, max(1, int(frame.shape[0] * scale))),
                interpolation=cv2.INTER_AREA,
            )
        # 时间戳取容器记录的真实时间：手机录制的不定帧率视频里「帧号 ÷ 平均帧率」会越积越偏，
        # 导致回合片段（ffmpeg 按真实时间切）错位；元数据不可靠时 frame_time_sec 会回退到帧号推算。
        t = frame_time_sec(cap, frame_idx, fps, last_t)
        last_t = t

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
            # 还原到原始分辨率坐标（未缩放时 inv_scale=1）
            points.append((t, chosen[0] * inv_scale, chosen[1] * inv_scale))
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
    """追踪入口：默认只走 SimpleDetector；仅显式启用时才尝试 TrackNetV3（失败自动回退）。

    TrackNet 路径不套用 AI_MAX_WIDTH：其内部统一缩放到 512×288 推理，但需按原分辨率
    读入全部帧，内存风险由显式启用方承担；默认关闭后常规分析走低内存的 SimpleDetector。
    """
    if tracknet_enabled():
        try:
            from detector import track_ball_tracknet  # 可选升级，见 docs/AI服务文档.md

            points = track_ball_tracknet(video_path, progress_cb)
            if points:
                return points, "tracknet-v3"
            print("[warn] TrackNet 启用失败，回退 SimpleDetector: 未检测到有效球体轨迹")
        except Exception as e:  # noqa: BLE001 权重缺失/推理异常都回退，任务不失败
            print(f"[warn] TrackNet 启用失败，回退 SimpleDetector: {e}")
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
    all_hit_times: list[float] = []  # F17：全局击球时刻（跨回合），用于类型识别/标注视频
    for i, r in enumerate(rallies, 1):
        hits, hit_times = count_hits(r["points"], probe["fps"])
        total_hits += hits
        all_hit_times.extend(hit_times)
        rally_out.append({
            "index": i,
            "start": r["start"],
            "end": r["end"],
            "durationSec": round(r["end"] - r["start"], 2),
            "hits": hits,
            "hitTimes": [round(t, 2) for t in hit_times],
            "clip": None,
        })

    # F17：击球类型识别 + 战术板统计（纯规则启发式；异常时降级为空结构，不影响基础统计）
    try:
        shots = classify_shots(points, all_hit_times, probe["width"], probe["height"])
        tactical = build_tactical(shots["events"], probe["width"], probe["height"])
    except Exception as exc:  # noqa: BLE001 分类失败只降级，任务仍应 DONE
        print(f"[shots] 击球类型识别失败，已降级为空统计: {exc}")
        shots = {"counts": {name: 0 for name in SHOT_TYPES}, "total": 0, "events": []}
        tactical = build_tactical([], probe["width"], probe["height"])

    clips_available = True
    try:
        from clips import cut_clips_and_highlight

        report("clips", 72)
        cut_clips_and_highlight(
            video_path, task_media, rally_out, progress_cb=lambda r: report("clips", 72 + r * 24)
        )
    except (RuntimeError, subprocess.SubprocessError, OSError) as exc:
        # ffmpeg 不可用 / 剪辑子进程失败 / 文件系统写入失败：降级为纯统计结果，任务不失败
        clips_available = False
        print(f"[clips] ffmpeg 剪辑不可用，已降级为纯统计结果: {exc}")

    # 一个片段都没产出（如无回合或 ffmpeg 中途失败）时同样标记 clipsAvailable=false
    if not any(r.get("clip") for r in rally_out):
        clips_available = False

    # F17：标注视频（轨迹渐隐折线 + 击球类型标签，H.264）。
    # 放在剪辑之后：进度 96→99，不改变原有剪辑阶段进度；关闭/无 ffmpeg/失败时降级为
    # annotatedVideo=null、annotatedAvailable=false，任务仍正常 DONE。
    annotated_video: str | None = None
    annotated_available = False
    if annotated_video_enabled():
        if not ffmpeg_available():
            print("[annotate] ffmpeg 不可用，跳过标注视频生成")
        else:
            try:
                report("annotate", 96)
                if annotate_video(
                    video_path,
                    task_media / "annotated.mp4",
                    points,
                    all_hit_times,
                    shots["events"],
                    progress_cb=lambda r: report("annotate", 96 + r * 3),
                ):
                    annotated_video = "annotated.mp4"
                    annotated_available = True
            except Exception as exc:  # noqa: BLE001 标注视频任何异常都只降级，不影响任务 DONE
                print(f"[annotate] 标注视频生成异常，已降级: {exc}")
                annotated_video = None
                annotated_available = False
    else:
        print("[annotate] AI_ENABLE_ANNOTATED_VIDEO 已关闭，跳过标注视频生成")

    longest = max(rally_out, key=lambda r: r["durationSec"], default=None)
    total_play = round(sum(r["durationSec"] for r in rally_out), 2)
    result = {
        "detector": detector,
        "clipsAvailable": clips_available,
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
        # F17 新增字段（全部可选，失败时降级；Web 端按 docs/AI服务文档.md 契约消费）
        "shots": shots,
        "tactical": tactical,
        "annotatedVideo": annotated_video,
        "annotatedAvailable": annotated_available,
    }

    # result.json 原子替换：避免标定/回调方读到写了一半的 JSON
    result_path = task_media / "result.json"
    tmp_path = task_media / "result.json.tmp"
    tmp_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    os.replace(tmp_path, result_path)
    report("done", 100)
    return result
