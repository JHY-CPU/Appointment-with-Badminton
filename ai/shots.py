"""F17 击球类型识别 + 战术板统计（纯函数、无 I/O）。

pipeline 在 count_hits 拿到击球时刻后调用本模块，把每个击球点分类为
高远/杀球/吊球/平抽/网前/未识别，并汇总为战术板数据，直接写入 result.json。
本模块不读文件、不依赖视频，便于单元测试与后续接入其他检测器。

## 分类思路（无模型启发式）

1. 对每个击球时刻 t_hit 取 ±0.12s 窗口内的轨迹点，对时间做一元线性回归得到
   速度 vx/vy（px/s），速度模长 speed = hypot(vx, vy)；
2. 用**帧宽归一化** speedNorm = speed / frame_w（单位：帧宽/秒），消除分辨率差异
   （同一段视频缩放到不同分辨率时分类结果保持一致）；
3. 用「速度大小 + 竖直方向占比 vy/speed + 击球点的图像位置 y/h」按规则匹配类型。

## 假设与限制（无场地标定，均为图像坐标估算）

- 图像坐标 y 向下为正：vy > 0 表示球在画面中向下运动（对应杀球/吊球方向），
  vy < 0 表示向上运动（对应高远球方向）。该假设依赖固定机位、且画面上下方向
  与真实场地方向一致；若视频倒置/特殊机位需人工复核。
- 「网前」没有球场标定，用击球点轨迹平均 y 是否落在画面 0.2~0.7 区间估算
  （球网附近通常出现在画面中上部），再结合极低速度判定。
- 「前/中/后场」按图像 y 三等分估算（front < 1/3，mid，back > 2/3），不含透视矫正，
  因此只能作为观赏性统计，不能替代场地标定后的真实落点。
- 阈值按 ai/tests/test-video.mp4（1280x720 合成视频，SimpleDetector 实测 38 次击球，
  速度分布约 0.25~1.03 帧宽/秒）校准；真实比赛视频的机位/帧率差异较大，
  必要时只改下方常量即可，不影响上游追踪与计击球逻辑。
"""

import bisect
import math

import numpy as np

# 击球时刻的取点窗口（秒，前后各 WINDOW_SEC）
WINDOW_SEC = 0.12
# result.shots.events 最多保留条数（避免超长视频撑大回调 JSON）
MAX_EVENTS = 300
# 统计类型顺序固定，便于 Web/测试稳定消费
SHOT_TYPES = ("clear", "smash", "drop", "drive", "net", "unknown")

# ---- 分类阈值（单位：帧宽/秒，即 speed / frame_w）----
# 任务约定初值：smash 1.6 / drive 1.2；在 26s 合成测试视频上实测发现击球速度
# 最高仅约 1.03 帧宽/秒，按原值会全部落入 unknown，故按实测下调 smash/drive。
# 真实比赛视频若机位更远/更近，请重新采样击球速度分布后调整这些常量。
SMASH_MIN_SPEED = 0.95   # 杀球最低速度（任务建议 1.6，实测校准后 0.95）
CLEAR_MIN_SPEED = 0.60   # 高远球最低速度（任务建议 0.6）
DRIVE_MIN_SPEED = 0.80   # 平抽最低速度（任务建议 1.2，实测校准后 0.8）
DROP_MAX_SPEED = 0.80    # 吊球最高速度（任务建议 0.8）
NET_MAX_SPEED = 0.45     # 网前最高速度（任务建议 0.45）
# ---- 方向阈值（vy / speed，图像 y 向下为正）----
SMASH_DOWN_RATIO = 0.50      # 杀球：竖直向下分量占 speed 比例下限
CLEAR_UP_RATIO = 0.25        # 高远：竖直向上分量占比下限（对应 vy <= -0.25*speed）
DRIVE_HORIZONTAL_RATIO = 0.40  # 平抽：|vy|/speed 上限（接近水平）
# ---- 网前的图像位置区间（无标定估算：画面中上部/中部）----
NET_Y_MIN = 0.20
NET_Y_MAX = 0.70


def _window_velocity(
    points: list[tuple[float, float, float]], t_hit: float
) -> tuple[float, float, float, float]:
    """取 hit 时刻 ±WINDOW_SEC 内的轨迹点，拟合得到 (vx, vy, mean_x, mean_y)。

    点足够（>=3）时用一元最小二乘拟合（对噪声更稳），2 点时退化为端点差分；
    窗口内点不足（掉帧/稀疏轨迹）时取时间上最近的 2 个点兜底。找不到点返回全 0。
    """
    if not points:
        return 0.0, 0.0, 0.0, 0.0
    lo = bisect.bisect_left(points, (t_hit - WINDOW_SEC,))
    hi = bisect.bisect_right(points, (t_hit + WINDOW_SEC,))
    window = points[lo:hi]
    if len(window) < 2:
        # 窗口内点不足：取时间上最近的两个点（相邻点即最优候选，防止击球点恰好落在轨迹断档）
        idx = bisect.bisect_left(points, (t_hit,))
        near = points[max(0, idx - 1) : idx + 2]
        near = sorted(near, key=lambda p: abs(p[0] - t_hit))[:2]
        window = sorted(near, key=lambda p: p[0])
    if len(window) < 2:
        idx = bisect.bisect_left(points, (t_hit,))
        p = window[0] if window else points[min(max(0, idx), len(points) - 1)]
        return 0.0, 0.0, float(p[1]), float(p[2])

    ts = [float(p[0]) for p in window]
    xs = [float(p[1]) for p in window]
    ys = [float(p[2]) for p in window]
    span = ts[-1] - ts[0]
    if span <= 1e-6:
        # 时间戳重复（异常轨迹）：无法算速度，只返回位置
        return 0.0, 0.0, float(np.mean(xs)), float(np.mean(ys))

    vx = vy = 0.0
    if len(window) >= 3:
        try:
            vx = float(np.polyfit(ts, xs, 1)[0])
            vy = float(np.polyfit(ts, ys, 1)[0])
        except (np.linalg.LinAlgError, ValueError):
            vx = vy = 0.0  # 数值退化（如全部点时间戳相同/浮点异常）：退回下方端点差分
    if len(window) == 2 or (vx == 0.0 and vy == 0.0):
        vx = (xs[-1] - xs[0]) / span
        vy = (ys[-1] - ys[0]) / span
    return vx, vy, float(np.mean(xs)), float(np.mean(ys))


def classify_shot(speed_norm: float, vy_ratio: float, y_norm: float) -> str:
    """按速度大小 / 竖直方向占比 / 图像 y 位置判定单次击球类型。

    规则顺序很关键：
    1. net 先判（速度极低 + 画面中上部/中部），否则低速向下球会被 drop 抢走；
    2. smash / clear / drive 依次按「快且向下 / 中快且向上 / 快且水平」区分；
    3. drop 兜底低速向下的球；其余（中速、方向不明确等）为 unknown。
    注：clear 不设速度上限——smash 已在前置分支处理高速向下球，若再给 clear
    上限，高速挑高球会掉进 unknown（真实比赛常见），故只要求「中速以上且向上」。
    """
    if speed_norm < NET_MAX_SPEED and NET_Y_MIN <= y_norm <= NET_Y_MAX:
        return "net"
    if speed_norm >= SMASH_MIN_SPEED and vy_ratio >= SMASH_DOWN_RATIO:
        return "smash"
    if speed_norm >= CLEAR_MIN_SPEED and vy_ratio <= -CLEAR_UP_RATIO:
        return "clear"
    if speed_norm >= DRIVE_MIN_SPEED and abs(vy_ratio) < DRIVE_HORIZONTAL_RATIO:
        return "drive"
    if speed_norm < DROP_MAX_SPEED and vy_ratio > 0:
        return "drop"
    return "unknown"


def classify_shots(
    points: list[tuple[float, float, float]],
    hit_times: list[float],
    frame_w: int,
    frame_h: int,
) -> dict:
    """对每次击球做类型分类，返回 result.shots 结构（契约见 docs/AI服务文档.md）。

    - points：追踪轨迹 [(t 秒, x 原始像素, y 原始像素), ...]（时间升序，函数内部会兜底排序）
    - hit_times：count_hits 给出的击球时刻（秒）
    - frame_w / frame_h：原始视频宽高（用于速度归一化与位置归一化）

    无轨迹点或无击球时刻时返回全 0 计数（Web 端可正常渲染空状态）。
    events 最多 MAX_EVENTS 条（按时间取前 MAX_EVENTS）；total 仍为全部击球数，
    counts 亦按全部击球统计，两者在常规视频（<=300 次击球）下与 events 长度一致。
    """
    counts = {name: 0 for name in SHOT_TYPES}
    empty = {"counts": counts, "total": 0, "events": []}
    if not points or not hit_times:
        return empty

    # 兜底排序：追踪器本就按时间输出，这里防御外部直接调用时传入乱序数据
    is_sorted = all(points[i][0] <= points[i + 1][0] for i in range(len(points) - 1))
    pts = points if is_sorted else sorted(points)
    width = max(float(frame_w or 0), 1.0)
    height = max(float(frame_h or 0), 1.0)

    events: list[dict] = []
    for raw_t in hit_times:
        t_hit = float(raw_t)
        vx, vy, mean_x, mean_y = _window_velocity(pts, t_hit)
        speed = math.hypot(vx, vy)
        speed_norm = speed / width
        vy_ratio = vy / speed if speed > 1e-6 else 0.0
        y_norm = mean_y / height
        shot_type = classify_shot(speed_norm, vy_ratio, y_norm)
        counts[shot_type] += 1
        events.append(
            {
                "t": round(t_hit, 2),
                "type": shot_type,
                "speed": round(speed, 1),
                "x": round(mean_x, 1),
                "y": round(mean_y, 1),
            }
        )

    return {
        "counts": counts,
        "total": len(events),
        "events": events[:MAX_EVENTS],
    }


def build_tactical(events: list[dict], frame_w: int, frame_h: int) -> dict:
    """由击球事件生成战术板数据（result.tactical）。

    - byType：每种类型的击球次数 + 平均归一化位置（avgX/avgY ∈ 0..1）
    - leftRight：x < 0.5 记为左半场，其余右半场（图像坐标启发式）
    - frontBack：按图像 y 三等分估算前/中/后场（front<1/3，mid，back>2/3；无标定估算）
    无事件时 available=False，其余字段给零值，保证 Web 端结构稳定。
    """
    note = "基于图像坐标的启发式分类：无场地标定时前后场为估算"
    tactical: dict = {
        "available": False,
        "byType": {},
        "leftRight": {"leftPct": 0, "rightPct": 0},
        "frontBack": {"frontPct": 0, "midPct": 0, "backPct": 0},
        "note": note,
    }
    if not events:
        return tactical

    width = max(float(frame_w or 0), 1.0)
    height = max(float(frame_h or 0), 1.0)
    positions: dict[str, list[tuple[float, float]]] = {}
    left = front = mid = 0
    for event in events:
        try:
            x_norm = float(event.get("x", 0.0)) / width
            y_norm = float(event.get("y", 0.0)) / height
        except (TypeError, ValueError):
            x_norm = y_norm = 0.0
        shot_type = str(event.get("type") or "unknown")
        positions.setdefault(shot_type, []).append((x_norm, y_norm))
        if x_norm < 0.5:
            left += 1
        if y_norm < 1.0 / 3.0:
            front += 1
        elif y_norm <= 2.0 / 3.0:
            mid += 1
        # y_norm > 2/3 记为后场，不单独计数（backPct 由 100 - 前 - 中反推）

    total = len(events)
    left_pct = int(round(left * 100.0 / total))
    front_pct = int(round(front * 100.0 / total))
    mid_pct = int(round(mid * 100.0 / total))
    by_type: dict[str, dict] = {}
    # 按固定类型顺序输出，未知/新增类型追加在末尾
    ordered = [name for name in SHOT_TYPES if name in positions]
    ordered += [name for name in positions if name not in SHOT_TYPES]
    for shot_type in ordered:
        rows = positions[shot_type]
        by_type[shot_type] = {
            "count": len(rows),
            "avgX": round(sum(p[0] for p in rows) / len(rows), 2),
            "avgY": round(sum(p[1] for p in rows) / len(rows), 2),
        }

    tactical.update(
        {
            "available": True,
            "byType": by_type,
            "leftRight": {"leftPct": left_pct, "rightPct": 100 - left_pct},
            # backPct 由剩余量反推，保证三项和恒为 100（避免四舍五入漂移）
            "frontBack": {
                "frontPct": front_pct,
                "midPct": mid_pct,
                "backPct": max(0, 100 - front_pct - mid_pct),
            },
        }
    )
    return tactical
