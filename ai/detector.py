"""
TrackNetV3 适配器（可选精准追踪升级）

依赖（默认不启用；仅当 AI_DETECTOR=tracknet 或 AI_ENABLE_TRACKNET=true 时才尝试载入，
缺失/推理失败由 pipeline 打印 `[warn] TrackNet 启用失败，回退 SimpleDetector: ...` 并回退）：
1. 官方实现：ai/vendor/TrackNetV3
   git clone --depth 1 https://github.com/qaz812345/TrackNetV3 vendor/TrackNetV3
   （GitHub 直连不稳定时可用镜像：https://gh-proxy.com/https://github.com/...）
2. 预训练权重：ai/models/tracknetv3.pth
   官方 Google Drive：https://drive.google.com/file/d/1CfzE87a0f6LhBp0kniSl1-89zaLCZ8cA/view
   HF 镜像（已验证可用）：https://hf-mirror.com/rahulanantharama/TrackNetV3-badminton/resolve/main/TrackNet_best.pt
3. PyTorch：pip install torch（本机已装 2.7.1 + CUDA）

推理流程（与官方 predict.py 的 non-overlap 模式一致）：
视频帧 → 官方 Dataset（resize 512×288 + 序列堆叠）→ TrackNet → 每帧热力图
→ 阈值化 → 最大连通域中心 → 缩回原图坐标。

注：本适配器按原分辨率读入全部帧（`AI_MAX_WIDTH` 只作用于 SimpleDetector），
启用前请确认内存/显存充足。
"""

import sys
from pathlib import Path

import cv2
import numpy as np
import torch

from annotate import frame_time_sec

VENDOR_DIR = Path(__file__).resolve().parent / "vendor" / "TrackNetV3"
WEIGHTS_PATH = Path(__file__).resolve().parent / "models" / "tracknetv3.pth"

if VENDOR_DIR.exists():
    sys.path.insert(0, str(VENDOR_DIR))

# 候选下载地址（README 同步说明）
WEIGHT_URL_HF = "https://hf-mirror.com/rahulanantharama/TrackNetV3-badminton/resolve/main/TrackNet_best.pt"
WEIGHT_URL_GD = "https://drive.google.com/uc?id=1CfzE87a0f6LhBp0kniSl1-89zaLCZ8cA"


def track_ball_tracknet(video_path: str, progress_cb=None):
    """TrackNetV3 推理。返回 [(t_sec, x_px, y_px), ...]（原图坐标，未检测帧无点）。

    任何缺失/失败抛异常，由 pipeline.track_ball 捕获并回退 SimpleDetector。
    """
    if not VENDOR_DIR.exists():
        raise RuntimeError("vendor/TrackNetV3 不存在（git clone 官方仓库后重试）")
    if not WEIGHTS_PATH.exists():
        raise RuntimeError(
            "权重未下载：请将 TrackNetV3 预训练权重放到 models/tracknetv3.pth"
            f"（HF 镜像：{WEIGHT_URL_HF}；官方 Google Drive：{WEIGHT_URL_GD}）"
        )

    from model import TrackNet  # noqa: F401, PLC0415 vendored
    from dataset import Shuttlecock_Trajectory_Dataset  # noqa: PLC0415 vendored
    from utils.general import HEIGHT, WIDTH, get_model  # noqa: PLC0415 vendored

    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    # weights_only=True：仅加载张量与基础类型（本 checkpoint 兼容），防不安全反序列化
    ckpt = torch.load(str(WEIGHTS_PATH), map_location=device, weights_only=True)
    param = ckpt["param_dict"]
    seq_len: int = param["seq_len"]
    bg_mode: str = param["bg_mode"]
    model = get_model("TrackNet", seq_len, bg_mode)
    model.load_state_dict(ckpt["model"])
    model.to(device).eval()

    # 读取全部帧（BGR → RGB，与官方 predict.py 的 frame_arr[:, :, :, ::-1] 一致）
    cap = cv2.VideoCapture(str(video_path))
    if not cap.isOpened():
        raise RuntimeError("无法打开视频文件")
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    w = cap.get(cv2.CAP_PROP_FRAME_WIDTH)
    h = cap.get(cv2.CAP_PROP_FRAME_HEIGHT)
    frames = []
    times: list[float] = []  # 每帧的真实时间戳（秒）：不定帧率视频不能按帧号 ÷ 平均帧率推算
    last_t = -1.0
    while True:
        ret, f = cap.read()
        if not ret:
            break
        frames.append(f[:, :, ::-1])  # BGR → RGB
        t = frame_time_sec(cap, len(frames) - 1, fps, last_t)
        last_t = t
        times.append(t)
    cap.release()
    total = len(frames)
    if total < seq_len:
        raise RuntimeError(f"视频帧数（{total}）不足一个序列（{seq_len}）")

    # 官方 Dataset：non-overlap 采样（每个样本产出 seq_len 帧热图，padding 补齐尾部）
    dataset = Shuttlecock_Trajectory_Dataset(
        seq_len=seq_len,
        sliding_step=seq_len,
        data_mode="heatmap",
        bg_mode=bg_mode,
        frame_arr=np.array(frames),
        padding=True,
    )
    loader = torch.utils.data.DataLoader(dataset, batch_size=4, shuffle=False, num_workers=0)

    points: list[tuple[float, float, float] | None] = [None] * total
    w_scaler, h_scaler = w / WIDTH, h / HEIGHT

    done_samples = 0
    total_samples = max(1, len(loader))
    with torch.no_grad():
        for indices, x in loader:
            x = x.float().to(device)
            y_pred = model(x).detach().cpu().numpy()  # (N, L, 288, 512) 概率
            idx_np = indices.numpy()  # (N, L, 2)，第二列 = 全局帧号

            for b in range(y_pred.shape[0]):
                for l in range(seq_len):
                    frame_idx = int(idx_np[b, l, 1])
                    if frame_idx < 0 or frame_idx >= total or points[frame_idx] is not None:
                        continue
                    hm = (y_pred[b, l] > 0.5).astype(np.uint8)
                    if hm.max() == 0:
                        continue  # 该帧热图无响应 = 未检测到球
                    cnts, _ = cv2.findContours(hm, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                    rects = [cv2.boundingRect(c) for c in cnts]
                    rx, ry, rw, rh = max(rects, key=lambda r: r[2] * r[3])
                    cx = (rx + rw / 2) * w_scaler
                    cy = (ry + rh / 2) * h_scaler
                    points[frame_idx] = (times[frame_idx], cx, cy)

            done_samples += 1
            if progress_cb:
                progress_cb(done_samples / total_samples)

    return [p for p in points if p is not None]
