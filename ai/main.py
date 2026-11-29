"""
羽你有约 · AI 分析服务（二期）

FastAPI 服务：接收 Next.js 下发的分析任务，后台跑管线，进度/结果回调 Next.js 持久化。
本服务不直接读写业务数据库（保持 SQLite 单一写入方）。

启动：

```bash
cd ai
py -3.11 -m pip install -r requirements.txt
py -3.11 -m uvicorn main:app --port 8100
curl http://127.0.0.1:8100/healthz
```

对接（web/.env）：

```
AI_SERVICE_URL="http://127.0.0.1:8100"
AI_TOKEN="<openssl rand -hex 32 生成，与这里一致>"
WEB_BASE_URL="http://127.0.0.1:3100"
MEDIA_DIR="<web/media 的绝对或相对路径，双方一致>"
```

任务流：web 上传视频 → POST /analyze（X-AI-Token 鉴权）→ 后台线程跑管线
→ PATCH {callbackBase}/api/analysis/{taskId} 持久化进度与结果。

## 接入 TrackNetV3（可选精准追踪升级）

默认使用 SimpleDetector（OpenCV 高亮小目标追踪），开箱即用。
要升级为 TrackNetV3 精准追踪：

1. 克隆官方实现到 `ai/vendor/TrackNetV3`：
   `git clone --depth 1 https://github.com/qaz812345/TrackNetV3 vendor/TrackNetV3`
2. 从该仓库 README 提供的链接下载预训练权重，放到 `ai/models/tracknetv3.pth`
3. 安装深度学习依赖：`py -3.11 -m pip install torch torchvision`（CPU 可跑，GPU 更快）
4. 实现 `detector.py` 中 `track_ball_tracknet()` 的模型推理（输入 3 帧差分图块、
   输出热力图 argmax 坐标，官方仓库 predict 脚本可直接参考）

权重与 vendor 目录就位后，管线自动优先使用 TrackNetV3；任何一步失败自动回退
SimpleDetector，任务不会失败。
"""

import os
import json
import re
import threading
from pathlib import Path

import httpx
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

app = FastAPI(title="羽你有约 AI 服务", version="0.2.0")

AI_TOKEN = os.getenv("AI_TOKEN", "")
MEDIA_DIR = Path(os.getenv("MEDIA_DIR", "../web/media")).resolve()


class AnalyzeIn(BaseModel):
    taskId: str
    videoPath: str
    mediaDir: str | None = None
    callbackBase: str = "http://127.0.0.1:3100"


def require_token(x_ai_token: str | None) -> None:
    if not AI_TOKEN or x_ai_token != AI_TOKEN:
        raise HTTPException(status_code=401, detail="invalid token")


@app.get("/healthz")
async def healthz() -> dict:
    return {"ok": True, "service": "badminton-ai", "version": "0.2.0"}


def _callback(task_id: str, callback_base: str, payload: dict) -> None:
    """把状态/进度/结果写回 Next.js。

    防 SSRF 纵深防御（纯字符串解析，不依赖 httpx.URL 版本差异）：
    callbackBase 由部署方下发（环境级信任，非用户输入），仍严格校验——
    协议仅 http/https、禁止凭据/查询/锚点、主机默认仅允许本机回环
    （跨机部署用 AI_ALLOWED_HOSTS 显式放行）、taskId 必须为纯字母数字。
    """
    if "://" not in callback_base:
        print(f"[callback] {task_id} -> 回调地址缺少协议")
        return
    scheme, rest = callback_base.split("://", 1)
    if scheme not in ("http", "https"):
        print(f"[callback] {task_id} -> 回调协议仅支持 http/https")
        return
    if "@" in rest or "?" in rest or "#" in rest:
        print(f"[callback] {task_id} -> 回调地址含凭据/查询/锚点")
        return
    host_port = rest.split("/", 1)[0]
    host = host_port.split(":")[0].strip("[]").lower()
    allowed = {"127.0.0.1", "localhost", "::1"}
    allowed |= {
        h.strip("[]").lower()
        for h in os.getenv("AI_ALLOWED_HOSTS", "").split(",")
        if h.strip()
    }
    if host not in allowed:
        print(f"[callback] {task_id} -> 回调主机不在允许列表: {host}")
        return
    if not re.fullmatch(r"[A-Za-z0-9]{1,64}", task_id or ""):
        print(f"[callback] {task_id} -> 非法任务 ID")
        return
    port = ""
    if ":" in host_port:
        port = ":" + host_port.split(":", 1)[1]
    url = f"{scheme}://{host}{port}/api/analysis/{task_id}"
    try:
        r = httpx.patch(
            url,
            json=payload,
            headers={"X-AI-Token": AI_TOKEN},
            timeout=10,
            follow_redirects=False,
        )
        if r.status_code >= 300:
            print(f"[callback] {task_id} -> HTTP {r.status_code}: {r.text[:200]}")
    except Exception as e:  # noqa: BLE001
        print(f"[callback] {task_id} -> {e}")


def _run_job(task_id: str, video_path: str, media_dir: Path, callback_base: str) -> None:
    from pipeline import analyze_video

    def on_progress(stage: str, percent: int) -> None:
        _callback(task_id, callback_base, {"status": "PROCESSING", "progress": percent})

    try:
        _callback(task_id, callback_base, {"status": "PROCESSING", "progress": 2})
        result = analyze_video(video_path, media_dir, task_id, on_progress)
        _callback(task_id, callback_base, {"status": "DONE", "progress": 100, "result": result})
        print(f"[done] {task_id}: {result['rallyCount']} rallies, {result['totalHits']} hits")
    except Exception as e:  # noqa: BLE001
        print(f"[failed] {task_id}: {e}")
        _callback(task_id, callback_base, {"status": "FAILED", "error": str(e)[:500]})


@app.post("/analyze")
async def analyze(job: AnalyzeIn, x_ai_token: str | None = Header(default=None)) -> dict:
    require_token(x_ai_token)

    path = Path(job.videoPath)
    if not path.exists():
        raise HTTPException(status_code=400, detail=f"视频文件不存在: {job.videoPath}")

    media_dir = Path(job.mediaDir).resolve() if job.mediaDir else MEDIA_DIR
    threading.Thread(
        target=_run_job,
        args=(job.taskId, str(path), media_dir, job.callbackBase),
        daemon=True,
    ).start()
    return {"ok": True, "taskId": job.taskId, "status": "PROCESSING"}


class CalibrateIn(BaseModel):
    taskId: str
    videoPath: str
    points: list[list[float]]
    mediaDir: str | None = None
    callbackBase: str = "http://127.0.0.1:3100"


def _run_insights(task_id: str, video_path: str, media_dir: Path, points: list[list[float]], callback_base: str) -> None:
    from insights import calibrate_and_insights

    try:
        _callback(task_id, callback_base, {"status": "PROCESSING", "progress": 50})
        calibrate_and_insights(
            video_path,
            media_dir / task_id,
            points,
            progress_cb=lambda percent: _callback(task_id, callback_base, {"status": "PROCESSING", "progress": percent}),
        )
        result = json.loads((media_dir / task_id / "result.json").read_text(encoding="utf-8"))
        _callback(task_id, callback_base, {"status": "DONE", "progress": 100, "result": result})
        print(f"[insights] {task_id} done")
    except Exception as e:  # noqa: BLE001
        print(f"[insights] {task_id} failed: {e}")
        _callback(task_id, callback_base, {"status": "FAILED", "error": str(e)[:500]})


@app.post("/calibrate")
async def calibrate(job: CalibrateIn, x_ai_token: str | None = Header(default=None)) -> dict:
    """三期洞察：接收 4 个场地角点（左上/右上/右下/左下，图像像素坐标），产出热图/步法/姿态。"""
    require_token(x_ai_token)

    pts = job.points
    if (
        len(pts) != 4
        or any(len(p) != 2 for p in pts)
        or any(not isinstance(v, (int, float)) or not (0 <= v <= 10000) for p in pts for v in p)
    ):
        raise HTTPException(status_code=400, detail="需要 4 个 [x, y] 标定点（图像像素坐标）")

    media_dir = Path(job.mediaDir).resolve() if job.mediaDir else MEDIA_DIR
    result_path = media_dir / job.taskId / "result.json"
    if not result_path.exists():
        raise HTTPException(status_code=400, detail="请先完成基础分析再进行场地标定")

    threading.Thread(
        target=_run_insights,
        args=(job.taskId, job.videoPath, media_dir, pts, job.callbackBase),
        daemon=True,
    ).start()
    return {"ok": True, "taskId": job.taskId, "status": "PROCESSING"}
