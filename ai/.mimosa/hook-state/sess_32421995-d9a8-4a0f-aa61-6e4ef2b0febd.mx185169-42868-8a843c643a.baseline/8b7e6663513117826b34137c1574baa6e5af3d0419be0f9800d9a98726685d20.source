# 生成合成测试视频（白色小球按回合轨迹运动），用于管线自测
# 用法：py -3.11 tests/make_test_video.py [输出路径]

import sys
from pathlib import Path

import cv2
import numpy as np

FPS = 30
W, H = 1280, 720
DURATION = 26.0

# 回合安排：(开始, 结束)
RALLIES = [(0.8, 6.2), (8.0, 14.5), (16.3, 25.0)]


def ball_pos(t: float):
    """模拟快速往返的球轨迹：横向正弦 + 纵向弹跳。"""
    x = int(W / 2 + (W * 0.32) * np.sin(t * 2.6))
    y = int(H * 0.55 - abs(np.sin(t * 4.2)) * H * 0.3)
    return x, y


def player_pos(t: float):
    """模拟选手移动：在下半场左右缓慢移动（供步法覆盖验证）。"""
    x = int(W / 2 + (W * 0.22) * np.sin(t * 0.9))
    y = int(H * 0.75 + 20 * np.sin(t * 1.7))
    return x, y


def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).parent / "test-video.mp4")
    fourcc = cv2.VideoWriter_fourcc(*"mp4v")
    writer = cv2.VideoWriter(str(out), fourcc, FPS, (W, H))

    n = int(FPS * DURATION)
    for i in range(n):
        t = i / FPS
        frame = np.full((H, W, 3), 28, dtype=np.uint8)
        # 球场线
        cv2.rectangle(frame, (80, 60), (W - 80, H - 60), (70, 70, 70), 2)
        cv2.line(frame, (W // 2, 60), (W // 2, H - 60), (70, 70, 70), 2)
        # 选手（移动人形块，供步法覆盖 / 背景建模验证）
        px, py = player_pos(t)
        cv2.rectangle(frame, (px - 20, py - 110), (px + 20, py), (200, 200, 200), -1)
        cv2.circle(frame, (px, py - 125), 16, (200, 200, 200), -1)
        # 回合中的球
        active = any(s <= t <= e for s, e in RALLIES)
        if active:
            x, y = ball_pos(t)
            cv2.circle(frame, (x, y), 6, (255, 255, 255), -1)
        writer.write(frame)

    writer.release()
    print(f"测试视频已生成：{out}（{DURATION}s, {len(RALLIES)} 回合, 含模拟选手）")


if __name__ == "__main__":
    main()
