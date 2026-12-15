"""
三期洞察：场地标定 → 单应性映射 → 落点热图 / 步法覆盖 / 姿态快照

标定流程：用户在视频首帧上依次点击场地四角（左上/右上/右下/左下），
得到图像坐标 → 与球场标准坐标系（6.1m × 13.4m，分米制）建立单应性变换，
把球轨迹与人形活动区域映射到球场平面，产出热图与区域统计。
"""

import json
import math
from pathlib import Path

import cv2
import numpy as np

from pipeline import imwrite_unicode

# 球场尺寸（分米）：全场宽 6.1m × 长 13.4m
COURT_W, COURT_L = 61, 134
NET_Y = COURT_L / 2
SERVICE_LINE_D = 19.9  # 距网约 1.98m 的前发球线


def _homography(points: list[list[float]]) -> np.ndarray:
    """4 个图像坐标点（左上/右上/右下/左下）→ 球场坐标系的单应性矩阵。"""
    src = np.float32(points)
    dst = np.float32([[0, 0], [COURT_W, 0], [COURT_W, COURT_L], [0, COURT_L]])
    return cv2.getPerspectiveTransform(src, dst)


def _map_point(H: np.ndarray, x: float, y: float) -> tuple[float, float]:
    q = cv2.perspectiveTransform(np.float32([[[x, y]]]), H)[0][0]
    return float(q[0]), float(q[1])


def _court_canvas(scale: int = 8):
    """绘制球场线框画布（含边界/球网/前发球线）。"""
    w_px, l_px = int(COURT_W * scale) + 16, int(COURT_L * scale) + 16
    canvas = np.full((l_px, w_px, 3), 24, dtype=np.uint8)
    ox, oy = 8, 8

    def P(x: float, y: float):
        return (int(ox + x * scale), int(oy + y * scale))

    cv2.rectangle(canvas, P(0, 0), P(COURT_W, COURT_L), (175, 175, 175), 2)
    cv2.line(canvas, P(0, NET_Y), P(COURT_W, NET_Y), (214, 255, 63), 2)
    for yy in (NET_Y - SERVICE_LINE_D, NET_Y + SERVICE_LINE_D):
        cv2.line(canvas, P(0, yy), P(COURT_W, yy), (120, 120, 120), 1)
    return canvas, ox, oy, scale, P


def _blend_heat(canvas: np.ndarray, grid: np.ndarray, ox: int, oy: int, scale: int) -> None:
    """把球场坐标密度网格以热力形式叠加到画布上。"""
    heat = cv2.applyColorMap((grid / (grid.max() + 1e-9) * 255).astype(np.uint8), cv2.COLORMAP_JET)
    w_px, l_px = int(COURT_W * scale), int(COURT_L * scale)
    heat = cv2.resize(heat, (w_px, l_px), interpolation=cv2.INTER_LINEAR)
    heat = cv2.GaussianBlur(heat, (15, 15), 0)
    region = canvas[oy : oy + l_px, ox : ox + w_px]
    mask = heat.max(axis=2) > 14
    region[mask] = (0.55 * heat[mask] + 0.45 * region[mask]).astype(np.uint8)
    canvas[oy : oy + l_px, ox : ox + w_px] = region


def _zone_stats(pts: list[tuple[float, float]]) -> dict[str, int]:
    """3×3 区域统计：行 = 距网距离（近网/中场/底线），列 = 左/中/右。"""
    zones = {"近网左": 0, "近网中": 0, "近网右": 0, "中场左": 0, "中场中": 0, "中场右": 0, "底线左": 0, "底线中": 0, "底线右": 0}
    n = max(1, len(pts))
    for x, y in pts:
        d = abs(y - NET_Y)
        row = "近网" if d < SERVICE_LINE_D else ("中场" if d < SERVICE_LINE_D * 2 else "底线")
        col = "左" if x < COURT_W / 3 else ("中" if x < COURT_W * 2 / 3 else "右")
        zones[f"{row}{col}"] += 1
    return {k: round(v / n * 100) for k, v in zones.items()}


def _heatmap_from_pts(pts: list[tuple[float, float]], out_path: Path, progress_cb=None) -> dict:
    court_pts = []
    for x, y in pts:
        if -1.5 <= x <= COURT_W + 1.5 and -1.5 <= y <= COURT_L + 1.5:
            court_pts.append((x, y))
    if len(court_pts) < 5:
        return {"available": False, "note": "标定区域内未检测到足够的活动数据"}

    ys = [p[1] for p in court_pts]
    xs = [p[0] for p in court_pts]
    grid, _, _ = np.histogram2d(ys, xs, bins=[27, 12], range=[[0, COURT_L], [0, COURT_W]])
    canvas, ox, oy, scale, _P = _court_canvas()
    _blend_heat(canvas, grid, ox, oy, scale)
    imwrite_unicode(out_path, canvas)

    n = len(court_pts)
    dist_net = [abs(y - NET_Y) for y in ys]
    third = COURT_L / 6
    near = sum(1 for d in dist_net if d < third)
    mid = sum(1 for d in dist_net if third <= d < 2 * third)
    base = n - near - mid
    left = sum(1 for x in xs if x < COURT_W / 2)
    if progress_cb:
        progress_cb()
    return {
        "available": True,
        "image": out_path.name,
        "samples": n,
        "nearNetPct": round(near / n * 100),
        "midPct": round(mid / n * 100),
        "baselinePct": round(base / n * 100),
        "leftPct": round(left / n * 100),
        "rightPct": round(100 - left / n * 100),
        "note": "按活动点在球场坐标系中的密度统计；近网/中场/底线以距网约 2.2m、4.4m 分段",
    }


def _footwork(video_path: str, H: np.ndarray, out_path: Path, progress_cb=None) -> dict:
    """步法覆盖 v2：位置锁定追踪。

    相比 v1（每帧独立取最大前景块）的改进：
    - 人形尺寸/宽高比过滤（相对画面比例，过滤球与小噪声）
    - 位置锁定追踪（最近邻 + 位移上限 + 1 秒遮挡容忍），多人视频锁定同一个人
    - 稳定性指标（追踪帧占比），低置信度时明确标注
    """
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        return {"available": False, "note": "无法打开视频"}
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    w = cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 1280
    h = cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 720
    frame_area = w * h

    fg = cv2.createBackgroundSubtractorMOG2(history=250, varThreshold=40, detectShadows=False)
    min_area = frame_area * 0.002   # 人形至少占画面 0.2%（过滤球与小噪声）
    max_area = frame_area * 0.25    # 过滤多人重叠连片
    # MOG2 运动拖尾会拉宽 blob，宽高比过滤需放宽（0.4），否则横向移动的人形被频繁排除
    min_aspect = 0.4
    max_step = (w * 0.6) / fps * 2  # 隔帧处理：按实际帧间隔放宽位移上限
    lose_reset = max(int(fps * 1.0), 5)  # 1 秒遮挡容忍后重置锚点

    track: list[tuple[float, float, float]] = []  # (t, x_px, y_px)
    prev: tuple[float, float] | None = None
    lost = 0
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    f = 0
    last_progress = -1

    while True:
        ret, frame = cap.read()
        if not ret:
            break
        if f % 2 == 0:  # 隔帧处理（速度与精度的平衡）
            mask = cv2.medianBlur(fg.apply(frame), 5)
            contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
            best: tuple[float, float, float] | None = None
            for c in contours:
                area = cv2.contourArea(c)
                if area < min_area or area > max_area:
                    continue
                bx, by, bw, bh = cv2.boundingRect(c)
                if bh < bw * min_aspect:
                    continue  # 过滤明显扁平的拖尾碎片
                M = cv2.moments(c)
                if M["m00"] == 0:
                    continue
                cx, cy = M["m10"] / M["m00"], M["m01"] / M["m00"]
                if prev is not None:
                    if math.hypot(cx - prev[0], cy - prev[1]) > max_step:
                        continue  # 位移超界，排除
                if best is None or area > best[2]:
                    best = (cx, cy, area)

            if best is not None:
                prev = (best[0], best[1])
                lost = 0
                qx, qy = _map_point(H, best[0], best[1])
                if -3 <= qx <= COURT_W + 3 and -3 <= qy <= COURT_L + 3:
                    track.append((f / fps, qx, qy))
            else:
                lost += 1
                if lost > lose_reset:
                    prev = None  # 锚点重置：下次取最大块重新锁定

        if progress_cb and total and f % max(1, total // 10) == 0:
            progress_cb(f / total)
        f += 1
    cap.release()

    total_samples = total // 2
    stability = round(len(track) / max(1, total_samples) * 100)

    if len(track) < 10 or stability < 40:
        return {
            "available": False,
            "note": (
                f"追踪稳定性不足（{stability}%）。多人同框或镜头晃动会影响锁定，"
                "建议单人固定机位视频"
            ),
        }

    grid, _, _ = np.histogram2d([p[1] for p in track], [p[0] for p in track], bins=[27, 12], range=[[0, COURT_L], [0, COURT_W]])
    canvas, ox, oy, scale, _P = _court_canvas()
    _blend_heat(canvas, grid, ox, oy, scale)
    imwrite_unicode(out_path, canvas)

    dist_m = sum(
        math.hypot(track[i][1] - track[i - 1][1], track[i][2] - track[i - 1][2])
        for i in range(1, len(track))
    ) / 10.0
    return {
        "available": True,
        "image": out_path.name,
        "samples": len(track),
        "stabilityPct": stability,
        "distanceM": round(dist_m, 1),
        "zones": _zone_stats([(p[1], p[2]) for p in track]),
        "note": "位置锁定追踪：锁定画面中最先稳定出现的人形（通常为靠近镜头一侧），多人视频建议指定单人画面",
    }


def _pose_snapshots(video_path: str, task_media: Path, result: dict, progress_cb=None) -> dict:
    """姿态快照 v2：MediaPipe 提取击球瞬间人像骨架 + 持拍侧肘关节角度。

    相比 v1 的改进：
    - 窗口择优：在击球前后 ±0.3s 扫描，取姿态置信度最高的一帧（避免单帧遮挡）
    - 双臂择优：同时计算左右肘角度，取可见度更高的一侧并标注持拍侧
    - 置信度报告：平均关键点可见度，低质量快照不入选
    """
    try:
        import mediapipe as mp
    except ImportError:
        return {"available": False, "note": "未安装 mediapipe（pip install mediapipe），姿态分析不可用"}

    times: list[float] = []
    for r in result.get("rallies", []):
        times.extend(r.get("hitTimes", []))
    times = sorted(set(times))[:8]
    if not times:
        return {"available": False, "note": "未检测到击球时刻"}

    pose_model = mp.solutions.pose.Pose(static_image_mode=True, model_complexity=1)
    cap = cv2.VideoCapture(str(video_path))
    snapshots = []

    def angle(a, b, c) -> float:
        v1 = (a.x - c.x, a.y - c.y)
        v2 = (b.x - c.x, b.y - c.y)
        denom = math.hypot(*v1) * math.hypot(*v2) + 1e-9
        cosang = (v1[0] * v2[0] + v1[1] * v2[1]) / denom
        return math.degrees(math.acos(max(-1.0, min(1.0, cosang))))

    WINDOW = [-0.3, -0.2, -0.1, 0.0, 0.1, 0.2]  # 击球前后扫描窗口（秒）
    KEY_LANDMARKS = [11, 12, 13, 14, 15, 16, 23, 24]  # 双肩/双肘/双腕/双髋

    drawing = mp.solutions.drawing_utils
    pose_connection = mp.solutions.pose.POSE_CONNECTIONS

    for i, ht in enumerate(times, 1):
        if progress_cb:
            progress_cb((i - 1) / len(times))
        best = None  # (score, frame, res)
        for off in WINDOW:
            cap.set(cv2.CAP_PROP_POS_MSEC, max(0, (ht + off)) * 1000)
            ret, frame = cap.read()
            if not ret:
                continue
            res = pose_model.process(cv2.cvtColor(frame, cv2.COLOR_BGR2RGB))
            if not res.pose_landmarks:
                continue
            lm = res.pose_landmarks.landmark
            score = sum(lm[k].visibility for k in KEY_LANDMARKS) / len(KEY_LANDMARKS)
            if best is None or score > best[0]:
                best = (score, frame, res)

        if best is None or best[0] < 0.5:
            continue  # 置信度过低的击球点不产出快照
        score, frame, res = best
        lm = res.pose_landmarks.landmark

        drawing.draw_landmarks(frame, res.pose_landmarks, pose_connection)
        out = task_media / f"pose-{i:02d}.jpg"
        imwrite_unicode(out, frame)

        # 肘关节角度 = 肩、肘、腕三点在「肘」处的夹角（angle 的顶点是第三个参数）。
        # MediaPipe 关键点：11/13/15 是左肩/左肘/左腕，12/14/16 是右肩/右肘/右腕；左右取可见度更高的一侧。
        elbow_left = angle(lm[11], lm[15], lm[13]) if lm[13].visibility > 0.3 and lm[11].visibility > 0.3 else None
        elbow_right = angle(lm[12], lm[16], lm[14]) if lm[14].visibility > 0.3 and lm[12].visibility > 0.3 else None
        if elbow_left is not None and (elbow_right is None or lm[13].visibility >= lm[14].visibility):
            elbow, arm = elbow_left, "左"
        elif elbow_right is not None:
            elbow, arm = elbow_right, "右"
        else:
            elbow, arm = None, None

        snapshots.append({
            "time": round(ht, 2),
            "image": out.name,
            "elbowDeg": round(elbow, 1) if elbow is not None else None,
            "armSide": arm,
            "visibilityPct": round(score * 100),
        })
    cap.release()
    pose_model.close()

    angles = [s["elbowDeg"] for s in snapshots if s["elbowDeg"] is not None]
    return {
        "available": True,
        "note": "增强版：击球前后 ±0.3s 窗口择优 + 双臂肘关节角度（取可见度更高一侧）；侧机位建议标注持拍手",
        "snapshots": snapshots,
        "avgElbowDeg": round(sum(angles) / len(angles), 1) if angles else None,
    }




def calibrate_and_insights(video_path: str, task_media: Path, points: list[list[float]], progress_cb=None) -> dict:
    """标定后产出三期洞察：热图 / 步法 / 姿态，合并回 result.json。"""
    trajectory = json.loads((task_media / "trajectory.json").read_text(encoding="utf-8"))
    result_path = task_media / "result.json"
    result = json.loads(result_path.read_text(encoding="utf-8"))

    H = _homography(points)
    mapped = [_map_point(H, x, y) for (_t, x, y) in trajectory]

    def report(ratio: float) -> None:
        if progress_cb:
            progress_cb(int(50 + ratio * 40))  # 50%–90%

    heatmap = _heatmap_from_pts(mapped, task_media / "heatmap.png", lambda: report(0.5))
    report(0.6)
    # 进度细分到处理过程内部：长视频的步法追踪可能持续几分钟，
    # 进度一直不动会被网页端误判为任务卡死
    footwork = _footwork(video_path, H, task_media / "footwork.png", lambda r: report(0.6 + r * 0.25))
    pose = _pose_snapshots(
        video_path, task_media, result, lambda r: report(0.85 + r * 0.15)
    )
    report(1.0)

    insights = {
        "calibration": {"points": points, "court": {"widthDm": COURT_W, "lengthDm": COURT_L}},
        "heatmap": heatmap,
        "footwork": footwork,
        "pose": pose,
    }
    result.update(insights)
    result_path.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return insights
