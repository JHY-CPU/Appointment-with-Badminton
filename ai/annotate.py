"""F17 标注视频生成：逐帧绘制轨迹渐隐折线 + 击球类型标签。

实现要点：
1. `cv2.VideoCapture` 流式逐帧读取（不整段入内存），按时间只画最近 2 秒的轨迹折线，
   越旧的线段越暗（渐隐）；当前球位置画亮色圆点。
2. 在每次击球时刻画圆 + 英文类型标签（CLEAR/SMASH/DROP/DRIVE/NET/UNKNOWN），
   左上角面板显示击球进度、各类型累计次数与时间轴。
3. 先写临时 mp4v（`out_path.with_suffix('.raw.mp4')`），再用 ffmpeg 转
   H.264/yuv420p/+faststart 并去掉音轨（web 端可直接播放），成功后删除临时文件。
4. 任一环节失败（ffmpeg 缺失/视频打不开/转码失败）返回 False 并清理产物，
   由 pipeline 降级为 `annotatedVideo=null, annotatedAvailable=false`，不影响分析任务。

帧率/时长与原视频一致（VideoWriter 使用源 fps，帧数=源帧数）；yuv420p 要求宽高为偶数，
源视频为奇数尺寸时裁掉 1px（对标注无影响）。本模块只做 I/O 与绘制，分类逻辑在 shots.py。
"""

import os
import shutil
import subprocess
from pathlib import Path
from typing import Callable

import cv2
import numpy as np

# 模块级探测 ffmpeg；测试可 monkeypatch annotate.FFMPEG = None 验证降级
FFMPEG = shutil.which("ffmpeg")

TRAIL_SEC = 2.0       # 轨迹渐隐窗口（秒）
HIT_LABEL_SEC = 0.7   # 击球类型标签显示时长（秒）
FONT = cv2.FONT_HERSHEY_SIMPLEX

# 类型 -> 标签颜色（BGR），与 web 端中文映射无关，web 只消费 JSON
SHOT_COLORS = {
    "clear": (80, 220, 80),      # 绿
    "smash": (40, 40, 255),      # 红
    "drop": (255, 200, 60),      # 青
    "drive": (60, 200, 255),     # 橙黄
    "net": (255, 120, 255),      # 品红
    "unknown": (170, 170, 170),  # 灰
}


def ffmpeg_available() -> bool:
    """ffmpeg 是否可用（缺失时 pipeline 跳过标注视频并降级）。"""
    return bool(FFMPEG)


def frame_time_sec(cap, frame_idx: int, fps: float, last_t: float) -> float:
    """当前帧的时间戳（秒）。优先用容器记录的真实时间（CAP_PROP_POS_MSEC）：
    手机录的不定帧率视频里「帧号 ÷ 平均帧率」会越积越偏，而 ffmpeg 剪辑、
    CAP_PROP_POS_MSEC 定位都按真实时间走。元数据缺失或不单调时回退到帧号推算。
    """
    pos_ms = cap.get(cv2.CAP_PROP_POS_MSEC)
    t = pos_ms / 1000.0 if pos_ms and pos_ms > 0 else 0.0
    if t > last_t:
        return t
    return frame_idx / fps if fps else 0.0


def annotated_video_enabled() -> bool:
    """AI_ENABLE_ANNOTATED_VIDEO：默认开启；false/0/no/off 关闭（大小写不敏感）。"""
    raw = os.getenv("AI_ENABLE_ANNOTATED_VIDEO", "").strip().lower()
    if not raw:
        return True
    return raw not in ("0", "false", "no", "off")


def _even_size(width: int, height: int) -> tuple[int, int]:
    """yuv420p 要求宽高为偶数，奇数时向下取偶。"""
    return max(2, width - width % 2), max(2, height - height % 2)


def _normalize_events(shot_events: list[dict] | None, hit_times: list[float]) -> list[dict]:
    """把 shots.events 规整为按 t 升序的绘制事件；缺失时用击球时刻兜底为 unknown。"""
    events: list[dict] = []
    for item in shot_events or []:
        if not isinstance(item, dict):
            continue
        try:
            t = float(item.get("t"))
        except (TypeError, ValueError):
            continue
        events.append(
            {
                "t": t,
                "type": str(item.get("type") or "unknown"),
                "x": item.get("x"),
                "y": item.get("y"),
            }
        )
    if not events:
        # 分类结果缺失时至少把击球时刻画出来（标签为 UNKNOWN，位置未知）
        events = [{"t": float(t), "type": "unknown", "x": None, "y": None} for t in hit_times or []]
    events.sort(key=lambda e: e["t"])
    return events


def _draw_trail(overlay: np.ndarray, trail: list[tuple[float, float, float]], t_now: float) -> None:
    """在 overlay 上画最近 2s 的轨迹折线（越旧越暗）与当前球位置圆点。"""
    for i in range(1, len(trail)):
        t_prev = trail[i - 1][0]
        x1, y1 = int(trail[i - 1][1]), int(trail[i - 1][2])
        x2, y2 = int(trail[i][1]), int(trail[i][2])
        age = max(0.0, t_now - max(t_prev, trail[i][0] - 1e-6))
        alpha = max(0.18, 1.0 - age / TRAIL_SEC)
        color = (0, int(235 * alpha), int(255 * alpha))  # 亮黄 -> 暗黄
        cv2.line(overlay, (x1, y1), (x2, y2), color, 2, cv2.LINE_AA)
    if trail:
        x, y = int(trail[-1][1]), int(trail[-1][2])
        cv2.circle(overlay, (x, y), 6, (0, 255, 255), 2, cv2.LINE_AA)


def _draw_hit_label(frame: np.ndarray, event: dict, t_now: float) -> None:
    """画击球位置圆环 + 英文类型标签（黑描边保证亮背景下可读）。"""
    shot = str(event.get("type") or "unknown")
    color = SHOT_COLORS.get(shot, SHOT_COLORS["unknown"])
    alpha = max(0.35, 1.0 - max(0.0, t_now - float(event["t"])) / HIT_LABEL_SEC)
    dimmed = tuple(int(ch * alpha) for ch in color)
    label = shot.upper()
    frame_h, frame_w = frame.shape[:2]
    org: tuple[int, int]
    x, y = event.get("x"), event.get("y")
    if x is not None and y is not None:
        cx, cy = int(float(x)), int(float(y))
        cv2.circle(frame, (cx, cy), 20, dimmed, 2, cv2.LINE_AA)
        cv2.circle(frame, (cx, cy), 4, (255, 255, 255), -1, cv2.LINE_AA)
        org = (cx + 14, cy - 16)
    else:
        org = (frame_w // 2, frame_h // 2)
    # 标签右/上越界时夹回画面内，避免被裁掉
    org = (min(max(2, org[0]), max(2, frame_w - 150)), min(max(16, org[1]), frame_h - 8))
    cv2.putText(frame, label, org, FONT, 0.7, (0, 0, 0), 4, cv2.LINE_AA)
    cv2.putText(frame, label, org, FONT, 0.7, dimmed, 2, cv2.LINE_AA)


def _draw_stats(
    frame: np.ndarray,
    hits_so_far: int,
    total_hits: int,
    t_now: float,
    duration: float,
    type_counts: dict[str, int],
) -> None:
    """左上角半透明面板：击球进度 + 各类型累计次数 + 时间轴。"""
    type_line = "  ".join(f"{name.upper()} {count}" for name, count in type_counts.items() if count > 0)
    if not type_line:
        type_line = "SHOT TYPE -"
    lines = [
        (f"HIT {hits_so_far}/{total_hits}", (255, 255, 255)),
        (type_line, (210, 210, 210)),
        (f"T {t_now:5.1f}s / {duration:5.1f}s", (180, 180, 180)),
    ]
    scale = max(0.45, min(0.75, frame.shape[1] / 1700.0))
    pad = 10
    widths = [cv2.getTextSize(text, FONT, scale, 1)[0][0] for text, _ in lines]
    panel_w = max(widths) + pad * 2
    line_h = int(round(30 * scale)) + 4
    panel_h = line_h * len(lines) + pad
    x0, y0 = 12, 12
    panel_w = min(panel_w, max(60, frame.shape[1] - x0 - 4))
    y1 = min(frame.shape[0] - 1, y0 + panel_h)
    roi = frame[y0:y1, x0 : x0 + panel_w]
    if roi.size:
        # 压暗背景 + 细边框（只处理小 ROI，避免整帧拷贝）
        roi[:] = cv2.convertScaleAbs(roi, alpha=0.35)
        cv2.rectangle(frame, (x0, y0), (x0 + panel_w, y1), (90, 90, 90), 1)
    y = y0 + pad + line_h - int(6 * scale)
    for text, color in lines:
        cv2.putText(frame, text, (x0 + pad, y), FONT, scale, (0, 0, 0), 3, cv2.LINE_AA)
        cv2.putText(frame, text, (x0 + pad, y), FONT, scale, color, 1, cv2.LINE_AA)
        y += line_h


def annotate_video(
    video_path: str | Path,
    out_path: str | Path,
    points: list[tuple[float, float, float]],
    hit_times: list[float],
    shot_events: list[dict],
    progress_cb: Callable[[float], None] | None = None,
) -> bool:
    """生成带轨迹 + 击球类型标注的 H.264 mp4，成功返回 True，失败返回 False。

    - video_path：源视频；out_path：目标文件（如 task_media/annotated.mp4）
    - points：追踪轨迹 [(t, x, y)]（原始视频像素坐标，与 trajectory.json 一致）
    - hit_times：击球时刻（秒）；shot_events：shots.events（含 t/type/x/y）
    - progress_cb：0..1 进度回调（pipeline 映射为 "annotate" 阶段）
    临时文件写在 out_path 同目录（.raw.mp4），成功转码后删除；失败清理两者保证
    result.annotatedVideo 为 null。
    """
    out_path = Path(out_path)
    raw_path = out_path.with_suffix(".raw.mp4")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    # 清理上次残留，避免失败时旧文件被误当成本次产物
    raw_path.unlink(missing_ok=True)
    out_path.unlink(missing_ok=True)

    if not ffmpeg_available():
        print("[annotate] ffmpeg 不可用，跳过标注视频生成")
        return False

    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        print(f"[annotate] 无法打开视频，跳过标注视频生成: {video_path}")
        return False

    fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
    if not (fps and 1.0 <= fps <= 240.0):  # 异常 fps 兜底 30，避免除零/时长错乱
        fps = 30.0
    src_w = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
    src_h = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
    total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    if src_w <= 0 or src_h <= 0:
        # 元数据不可用：读首帧拿真实尺寸后回到开头
        ok, first = cap.read()
        if not ok:
            cap.release()
            print("[annotate] 读不到视频帧，跳过标注视频生成")
            return False
        src_h, src_w = first.shape[:2]
        cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
    width, height = _even_size(src_w, src_h)
    duration = total_frames / fps if total_frames > 0 else 0.0

    writer = cv2.VideoWriter(str(raw_path), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    if not writer.isOpened():
        cap.release()
        print("[annotate] 无法创建临时视频（cv2.VideoWriter 打开失败），已降级")
        raw_path.unlink(missing_ok=True)
        return False

    trail_points = sorted(points) if points else []
    hit_list = sorted(float(t) for t in (hit_times or []))
    events = _normalize_events(shot_events, hit_list)
    total_hits = len(hit_list) if hit_list else len(events)
    type_counts: dict[str, int] = {}

    overlay = np.zeros((height, width, 3), np.uint8)
    frame_idx = 0
    last_t = -1.0
    trail_lo = trail_hi = 0
    hit_ptr = evt_ptr = label_start = 0
    hits_so_far = 0
    last_report = -1.0
    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                break
            # 与轨迹点用同一套真实时间戳，标注才和回合片段对得上
            t_now = frame_time_sec(cap, frame_idx, fps, last_t)
            last_t = t_now
            if frame.shape[0] != height or frame.shape[1] != width:
                frame = frame[:height, :width]  # 奇数尺寸裁边，保证与 writer 尺寸一致

            # 轨迹窗口 [t_now - TRAIL_SEC, t_now]：双指针随播放推进，避免每帧扫描全量轨迹
            while trail_lo < len(trail_points) and trail_points[trail_lo][0] < t_now - TRAIL_SEC:
                trail_lo += 1
            while trail_hi < len(trail_points) and trail_points[trail_hi][0] <= t_now:
                trail_hi += 1
            # 击球计数：hit_times 与 shot_events 各用指针推进
            while hit_ptr < len(hit_list) and hit_list[hit_ptr] <= t_now:
                hits_so_far += 1
                hit_ptr += 1
            while evt_ptr < len(events) and events[evt_ptr]["t"] <= t_now:
                shot_type = str(events[evt_ptr]["type"])
                type_counts[shot_type] = type_counts.get(shot_type, 0) + 1
                evt_ptr += 1
            while label_start < evt_ptr and t_now - events[label_start]["t"] > HIT_LABEL_SEC:
                label_start += 1

            overlay.fill(0)
            _draw_trail(overlay, trail_points[trail_lo:trail_hi], t_now)
            cv2.add(frame, overlay, dst=frame)  # overlay 为黑色底，等价于叠加发光轨迹
            for j in range(label_start, evt_ptr):
                _draw_hit_label(frame, events[j], t_now)
            _draw_stats(frame, hits_so_far, total_hits, t_now, duration, type_counts)

            writer.write(frame)
            frame_idx += 1
            if progress_cb and total_frames > 0:
                ratio = frame_idx / total_frames
                if ratio - last_report >= 0.03:
                    last_report = ratio
                    progress_cb(min(1.0, ratio))
    except Exception as exc:  # noqa: BLE001 绘制阶段任何异常都降级，不影响分析任务
        print(f"[annotate] 绘制标注帧失败，已降级: {exc}")
        cap.release()
        writer.release()
        raw_path.unlink(missing_ok=True)
        out_path.unlink(missing_ok=True)
        return False
    finally:
        cap.release()
        writer.release()

    if frame_idx == 0 or not raw_path.exists() or raw_path.stat().st_size == 0:
        print("[annotate] 未写出有效标注帧，已降级")
        raw_path.unlink(missing_ok=True)
        out_path.unlink(missing_ok=True)
        return False

    # 转码为 web 可直接播放的 H.264（yuv420p + faststart），去掉音轨（标注无音频需求）
    try:
        subprocess.run(
            [
                FFMPEG, "-y", "-i", str(raw_path),
                "-c:v", "libx264", "-pix_fmt", "yuv420p",
                "-movflags", "+faststart", "-an", str(out_path),
            ],
            check=True,
            capture_output=True,
        )
    except (subprocess.SubprocessError, OSError) as exc:
        stderr = getattr(exc, "stderr", b"") or b""
        detail = stderr.decode("utf-8", "replace").strip()[-300:] or str(exc)
        print(f"[annotate] ffmpeg 转 H.264 失败，已降级: {detail}")
        raw_path.unlink(missing_ok=True)
        out_path.unlink(missing_ok=True)
        return False

    raw_path.unlink(missing_ok=True)
    if not out_path.exists() or out_path.stat().st_size == 0:
        print("[annotate] ffmpeg 未产出有效标注视频，已降级")
        out_path.unlink(missing_ok=True)
        return False
    return True
