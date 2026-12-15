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

配置：启动时自动读取 `ai/.env`（零依赖解析，已存在的环境变量优先，不覆盖）。
文件不存在时直接使用进程环境变量；`AI_TOKEN` 为空会启动失败（fail-fast）。

```
AI_TOKEN="<openssl rand -hex 32 生成，与 web/.env 的 AI_TOKEN 一致>"
MEDIA_DIR="<web/media 的绝对或相对路径；相对路径基于 ai/ 目录解析，默认 ../web/media>"
WEB_BASE_URL="http://127.0.0.1:3100"
AI_ALLOWED_HOSTS=""        # 跨机部署时追加允许回调的主机名（逗号分隔）
AI_ENABLE_DOCS=false       # 设为 true 才开启 /docs、/redoc、/openapi.json
```

任务流：web 上传视频 → POST /analyze（X-AI-Token 鉴权）→ 后台线程跑管线
→ PATCH {callbackBase}/api/analysis/{taskId} 持久化进度与结果。

终态回调（DONE / FAILED）失败时会退避重试，避免 web 短暂重启时把结果弄丢；
多次失败后放弃，由 web 端「重新分析」恢复。

## 安全约束

- taskId 仅允许 `[A-Za-z0-9_-]{1,64}`（与 web 侧 task id 一致），入口与回调双重校验；
- videoPath 必须 resolve 后位于 `MEDIA_DIR/uploads` 内，防路径穿越/任意文件读取；
- mediaDir 忽略请求体传入值，统一使用服务端 MEDIA_DIR（防止调用方把写入/读取目录指向任意路径）；
- token 使用 hmac.compare_digest 常量时间比较；
- 回调地址沿用 SSRF 纵深防御（协议/凭据/主机允许列表校验）。

## 接入 TrackNetV3（显式可选的精准追踪升级）

默认**只**使用 SimpleDetector（OpenCV 高亮小目标追踪），开箱即用、内存占用低；
TrackNetV3 改为显式启用，避免默认误加载 136MB 权重 + 全帧数组导致 OOM（用户决策 4A）。
启用方式（二选一，大小写不敏感）：`AI_DETECTOR=tracknet` 或 `AI_ENABLE_TRACKNET=true`。
还要准备：

1. 克隆官方实现到 `ai/vendor/TrackNetV3`：
   `git clone --depth 1 https://github.com/qaz812345/TrackNetV3 vendor/TrackNetV3`
2. 从该仓库 README 提供的链接下载预训练权重，放到 `ai/models/tracknetv3.pth`
3. 安装深度学习依赖：`py -3.11 -m pip install torch torchvision`（CPU 可跑，GPU 更快）
4. 实现 `detector.py` 中 `track_ball_tracknet()` 的模型推理（输入 3 帧差分图块、
   输出热力图 argmax 坐标，官方仓库 predict 脚本可直接参考）

启用后任何一步失败（vendor/权重缺失、推理异常）都会打印
`[warn] TrackNet 启用失败，回退 SimpleDetector: ...` 并自动回退，任务不会失败。

## 资源上限（止血配置，均可通过环境变量调整）

| 环境变量 | 默认 | 说明 |
| --- | --- | --- |
| `AI_MAX_VIDEO_SECONDS` | 600 | /analyze 视频时长上限（秒），超限返回 400 |
| `AI_MAX_CONCURRENT_JOBS` | 1 | /analyze 与 /calibrate 全局并发上限（1-8），超限返回 429 |
| `AI_MAX_WIDTH` | 1920 | 追踪时帧宽上限（320-3840），只对超宽视频等比例缩小（默认 4K 才触发）；仅作用于 SimpleDetector |

`/healthz` 会返回 `activeTaskIds`、`maxConcurrentJobs`、`defaultDetector`、`maxVideoSeconds`
便于 web 侧和运维观察当前配置；web 根据 `activeTaskIds` 判断「分析中」的任务是否真的还在运行。

## 标定失败的语义

/calibrate 失败（标定点无效、mediapipe 异常等）时任务**不会**变成 FAILED：
回调 status=DONE 并带上失败原因，保留已完成的基础分析结果，web 端可重新标定。
"""

import hmac
import json
import os
import re
import sys
import threading
import time
from pathlib import Path

import httpx
from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel

BASE_DIR = Path(__file__).resolve().parent


def _load_dotenv(path: Path) -> None:
    """零依赖解析 .env：支持 KEY=VALUE、单/双引号、# 注释（整行/行内）与空行。

    已存在的进程环境变量优先（不覆盖）；重复 key 以先出现者为准。
    不引入 python-dotenv，保持依赖最小。
    """
    try:
        text = path.read_text(encoding="utf-8")
    except OSError:
        return
    for raw_line in text.splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#"):
            continue
        if line.startswith("export "):
            line = line[len("export "):].strip()
        if "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        if not key:
            continue
        value = value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in ("'", '"'):
            value = value[1:-1]
        else:
            # 未加引号时支持行内注释：KEY=VALUE  # 注释
            hash_pos = value.find(" #")
            if hash_pos >= 0:
                value = value[:hash_pos].rstrip()
        if key not in os.environ:
            os.environ[key] = value


_load_dotenv(BASE_DIR / ".env")

AI_TOKEN = os.getenv("AI_TOKEN", "").strip()
if not AI_TOKEN:
    print(
        "启动失败：未配置 AI_TOKEN。请复制 ai/.env.example 为 ai/.env 并填写 AI_TOKEN"
        "（与 web/.env 的 AI_TOKEN 一致，可用 `openssl rand -hex 32` 生成）。",
        file=sys.stderr,
    )
    # fail-fast：缺少服务令牌时拒绝启动，避免无鉴权裸奔
    raise SystemExit(1)


def _resolve_media_dir() -> Path:
    """解析媒体目录：相对路径基于 ai/ 目录，默认 ../web/media（与 web 端共享）。

    若配置的目录不存在（典型情况：ai/.env 写了相对路径 "media"，解析成 ai/media 而实际
    媒体都在 web/media），回退到默认 web/media 并打印警告，避免「AI 拒绝所有上传且产物写丢」
    的部署事故；部署时应把 ai/.env 的 MEDIA_DIR 修正为 ../web/media。
    """
    default = (BASE_DIR.parent / "web" / "media").resolve()
    raw = os.getenv("MEDIA_DIR", "").strip()
    if not raw:
        return default
    media = Path(raw).expanduser()
    if not media.is_absolute():
        media = BASE_DIR / media
    media = media.resolve()
    if not media.is_dir():
        print(
            f"[warn] MEDIA_DIR={media} 不存在，回退使用 {default}；"
            "请在 ai/.env 中把 MEDIA_DIR 改为 ../web/media 或 web/media 的绝对路径",
            file=sys.stderr,
        )
        return default
    return media


MEDIA_DIR = _resolve_media_dir()
# 视频上传目录：只允许分析此目录下的文件（见 _resolve_upload_video）
UPLOADS_DIR = (MEDIA_DIR / "uploads").resolve()

# taskId 统一规则：web 侧 cuid 含字母数字，允许下划线/连字符；禁止路径分隔符
TASK_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

# 复用模块级 HTTP 连接池；不跟随重定向（防 SSRF 绕过），超时 10s
_HTTP_CLIENT = httpx.Client(timeout=10.0, follow_redirects=False)

_ENABLE_DOCS = os.getenv("AI_ENABLE_DOCS", "").strip().lower() == "true"


def _env_int(name: str, default: int, minimum: int = 1, maximum: int | None = None) -> int:
    """读取整数环境变量：缺失/解析失败/低于下限时回退默认值，超过上限则夹到上限。"""
    raw = os.getenv(name, "").strip()
    try:
        value = int(raw)
    except (TypeError, ValueError):
        return default
    if value < minimum:
        return default
    if maximum is not None:
        value = min(value, maximum)
    return value


# 视频时长上限（秒）：默认 10 分钟；解析失败/<=0 时回退默认值（用户决策 3A）
AI_MAX_VIDEO_SECONDS = _env_int("AI_MAX_VIDEO_SECONDS", 600, 1)
# 全局并发上限：/analyze 与 /calibrate 共用；重型任务并发会 OOM，默认只允许 1 个
AI_MAX_CONCURRENT_JOBS = _env_int("AI_MAX_CONCURRENT_JOBS", 1, 1, 8)

# 正在运行的重型任务：入口占用、线程 finally 释放，确保异常也不会泄漏槽位
_JOBS_LOCK = threading.Lock()
_ACTIVE_TASK_IDS: set[str] = set()


def _active_task_ids() -> list[str]:
    with _JOBS_LOCK:
        return sorted(_ACTIVE_TASK_IDS)


def _acquire_job_slot(task_id: str) -> None:
    """入口同步占用并发槽位（必须在起线程前调用）：已满 429；同一任务重复下发 409。"""
    with _JOBS_LOCK:
        if task_id in _ACTIVE_TASK_IDS:
            raise HTTPException(status_code=409, detail="该任务正在分析中，请勿重复提交")
        if len(_ACTIVE_TASK_IDS) >= AI_MAX_CONCURRENT_JOBS:
            raise HTTPException(
                status_code=429,
                detail="AI 服务繁忙，当前有任务在分析，请稍后重试",
            )
        _ACTIVE_TASK_IDS.add(task_id)


def _release_job_slot(task_id: str) -> None:
    """释放并发槽位：由任务线程 finally 调用，保证异常/提前退出也能释放。"""
    with _JOBS_LOCK:
        _ACTIVE_TASK_IDS.discard(task_id)


app = FastAPI(
    title="羽你有约 AI 服务",
    version="0.2.0",
    # 交互式文档与 OpenAPI schema 会暴露内部接口细节，默认关闭，仅在 AI_ENABLE_DOCS=true 时开启
    docs_url="/docs" if _ENABLE_DOCS else None,
    redoc_url="/redoc" if _ENABLE_DOCS else None,
    openapi_url="/openapi.json" if _ENABLE_DOCS else None,
)


class AnalyzeIn(BaseModel):
    taskId: str
    videoPath: str
    # 仅为兼容旧版 web 调用保留：服务端忽略请求体中的媒体目录，统一用 MEDIA_DIR
    mediaDir: str | None = None
    callbackBase: str = "http://127.0.0.1:3100"


class CalibrateIn(BaseModel):
    taskId: str
    videoPath: str
    points: list[list[float]]
    # 同上：忽略请求体传入的媒体目录
    mediaDir: str | None = None
    callbackBase: str = "http://127.0.0.1:3100"


def require_token(x_ai_token: str | None) -> None:
    if not x_ai_token or not hmac.compare_digest(x_ai_token, AI_TOKEN):
        raise HTTPException(status_code=401, detail="invalid token")


def _require_task_id(task_id: str) -> str:
    if not TASK_ID_RE.fullmatch(task_id or ""):
        raise HTTPException(
            status_code=400,
            detail="非法任务 ID（仅允许字母、数字、下划线、连字符，长度 1-64）",
        )
    return task_id


def _resolve_upload_video(video_path: str) -> Path:
    """校验视频路径：resolve 后必须位于 MEDIA_DIR/uploads 下，否则 400。"""
    try:
        path = Path(video_path).resolve()
    except OSError as exc:  # 非法路径（如 Windows 保留名/超长路径）
        raise HTTPException(status_code=400, detail=f"视频路径非法: {exc}") from exc
    if not path.is_relative_to(UPLOADS_DIR):
        raise HTTPException(status_code=400, detail="视频路径必须位于媒体目录的 uploads 子目录内")
    if not path.is_file():
        raise HTTPException(status_code=400, detail=f"视频文件不存在: {video_path}")
    return path


def _quad_is_valid(points: list[list[float]]) -> bool:
    """四个角点必须围成不自交、不共线的凸四边形（任一朝向均可），否则单应性矩阵不可用。"""
    twice_area = 0.0
    sign = 0
    for i in range(4):
        ax, ay = points[i]
        bx, by = points[(i + 1) % 4]
        cx, cy = points[(i + 2) % 4]
        cross = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
        if abs(cross) < 200:  # 相邻三点几乎共线 / 点几乎重合
            return False
        s = 1 if cross > 0 else -1
        if sign and s != sign:
            return False  # 凹多边形或自交
        sign = s
        twice_area += abs(cross)
    return twice_area >= 2000


def _probe_video_seconds(video_path: Path) -> float | None:
    """入口用 OpenCV 探测视频时长（秒），供 AI_MAX_VIDEO_SECONDS 上限校验。

    - 无法打开文件 → 400「无法读取视频文件」（明显损坏的文件不排进后台任务）；
    - 能打开但 fps<=0 / 帧数不可读（拿到 0）→ 返回 None 放行，交给管线按实际解码
      处理，宁可放行也不误杀可分析的视频。
    """
    import cv2  # 延迟导入：仅 /analyze 请求路径需要，避免拖慢服务启动

    cap = cv2.VideoCapture(str(video_path))
    try:
        if not cap.isOpened():
            raise HTTPException(status_code=400, detail="无法读取视频文件")
        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0)
        frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        if fps <= 0 or frames <= 0:
            # 元数据不可靠：放行（不因探测能力不足而误杀视频）
            return None
        return frames / fps
    finally:
        cap.release()


@app.get("/healthz")
async def healthz() -> dict:
    from pipeline import default_detector_name  # 延迟导入：避免服务启动即加载 OpenCV

    return {
        "ok": True,
        "service": "badminton-ai",
        "version": "0.2.0",
        "activeJobs": len(_active_task_ids()),
        "activeTaskIds": _active_task_ids(),
        "maxConcurrentJobs": AI_MAX_CONCURRENT_JOBS,
        "defaultDetector": default_detector_name(),
        "maxVideoSeconds": AI_MAX_VIDEO_SECONDS,
    }


def _callback(task_id: str, callback_base: str, payload: dict) -> bool:
    """把状态/进度/结果写回 Next.js，返回是否回调成功（2xx）。

    防 SSRF 纵深防御（纯字符串解析，不依赖 httpx.URL 版本差异）：
    callbackBase 由部署方下发（环境级信任，非用户输入），仍严格校验——
    协议仅 http/https、禁止凭据/查询/锚点、主机默认仅允许本机回环
    （跨机部署用 AI_ALLOWED_HOSTS 显式放行）、taskId 必须匹配 [A-Za-z0-9_-]{1,64}。
    """
    if not TASK_ID_RE.fullmatch(task_id or ""):
        print(f"[callback] {task_id} -> 非法任务 ID")
        return False
    if "://" not in callback_base:
        print(f"[callback] {task_id} -> 回调地址缺少协议")
        return False
    scheme, rest = callback_base.split("://", 1)
    if scheme not in ("http", "https"):
        print(f"[callback] {task_id} -> 回调协议仅支持 http/https")
        return False
    if "@" in rest or "?" in rest or "#":
        print(f"[callback] {task_id} -> 回调地址含凭据/查询/锚点")
        return False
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
        return False
    port = ""
    if ":" in host_port:
        port = ":" + host_port.split(":", 1)[1]
    url = f"{scheme}://{host}{port}/api/analysis/{task_id}"
    try:
        r = _HTTP_CLIENT.patch(url, json=payload, headers={"X-AI-Token": AI_TOKEN})
        if r.status_code >= 300:
            print(f"[callback] {task_id} -> HTTP {r.status_code}: {r.text[:200]}")
            return False
        return True
    except Exception as e:  # noqa: BLE001
        print(f"[callback] {task_id} -> {e}")
        return False


# 终态回调（DONE / FAILED）的重试间隔：web 端短暂重启、连接抖动时不要把结果弄丢
_CALLBACK_RETRY_DELAYS = (1.0, 3.0, 8.0, 15.0)


def _final_callback(task_id: str, callback_base: str, payload: dict) -> bool:
    """终态回调：失败后按退避间隔重试；全部失败则放弃，由 web 端「重新分析」恢复。"""
    for attempt, delay in enumerate(_CALLBACK_RETRY_DELAYS, 1):
        if _callback(task_id, callback_base, payload):
            return True
        print(f"[callback] {task_id} 终态回调失败，{delay:.0f}s 后重试（第 {attempt} 次）")
        time.sleep(delay)
    ok = _callback(task_id, callback_base, payload)
    if not ok:
        print(f"[callback] {task_id} 终态回调多次失败，已放弃；可在页面点「重新分析」恢复")
    return ok


def _run_job(task_id: str, video_path: str, media_dir: Path, callback_base: str) -> None:
    last_stage: str | None = None
    last_percent = -1
    failures = 0
    stopped = False

    def on_progress(stage: str, percent: int) -> None:
        """进度回调去抖：percent 比上次前进 ≥2 或阶段变化才发；连续失败 3 次后仅本地打印。"""
        nonlocal last_stage, last_percent, failures, stopped
        if stopped:
            print(f"[progress] {task_id} {stage} {percent}%")
            return
        if stage == last_stage and percent - last_percent < 2:
            return
        last_stage, last_percent = stage, percent
        if _callback(task_id, callback_base, {"status": "PROCESSING", "progress": percent}):
            failures = 0
            return
        failures += 1
        if failures >= 3:
            stopped = True
            print(f"[progress] {task_id} 回调连续失败 {failures} 次，停止回调，仅本地打印进度")

    try:
        from pipeline import analyze_video

        _callback(task_id, callback_base, {"status": "PROCESSING", "progress": 2})
        result = analyze_video(video_path, media_dir, task_id, on_progress)
        _final_callback(task_id, callback_base, {"status": "DONE", "progress": 100, "result": result})
        print(f"[done] {task_id}: {result['rallyCount']} rallies, {result['totalHits']} hits")
    except Exception as e:  # noqa: BLE001
        print(f"[failed] {task_id}: {e}")
        _final_callback(task_id, callback_base, {"status": "FAILED", "error": str(e)[:500]})
    finally:
        _release_job_slot(task_id)  # 成功/失败/导入异常都释放并发槽位


@app.post("/analyze")
async def analyze(job: AnalyzeIn, x_ai_token: str | None = Header(default=None)) -> dict:
    require_token(x_ai_token)
    task_id = _require_task_id(job.taskId)
    video_path = _resolve_upload_video(job.videoPath)

    # 入口时长闸门：起线程前用 OpenCV 探测，超限直接 400，避免长视频打满内存/磁盘
    duration = _probe_video_seconds(video_path)
    if duration is not None and duration > AI_MAX_VIDEO_SECONDS:
        raise HTTPException(
            status_code=400,
            detail=(
                f"视频时长 {duration:.1f} 秒超过分析上限 {AI_MAX_VIDEO_SECONDS} 秒"
                "（可通过 AI_MAX_VIDEO_SECONDS 调整）"
            ),
        )

    # 全局并发闸门：与 /calibrate 共用计数，超限 429；线程 finally 释放槽位
    _acquire_job_slot(task_id)
    try:
        threading.Thread(
            target=_run_job,
            # mediaDir 统一用服务端 MEDIA_DIR（忽略请求体），避免调用方篡改媒体目录
            args=(task_id, str(video_path), MEDIA_DIR, job.callbackBase),
            daemon=True,
        ).start()
    except Exception:
        _release_job_slot(task_id)  # 线程都没起来时立即归还槽位
        raise
    return {"ok": True, "taskId": task_id, "status": "PROCESSING"}


def _run_insights(
    task_id: str, video_path: str, media_dir: Path, points: list[list[float]], callback_base: str
) -> None:
    result_path = media_dir / task_id / "result.json"
    try:
        from insights import calibrate_and_insights

        _callback(task_id, callback_base, {"status": "PROCESSING", "progress": 50})
        calibrate_and_insights(
            video_path,
            media_dir / task_id,
            points,
            progress_cb=lambda percent: _callback(
                task_id, callback_base, {"status": "PROCESSING", "progress": percent}
            ),
        )
        result = json.loads(result_path.read_text(encoding="utf-8"))
        _final_callback(task_id, callback_base, {"status": "DONE", "progress": 100, "result": result})
        print(f"[insights] {task_id} done")
    except Exception as e:  # noqa: BLE001
        print(f"[insights] {task_id} failed: {e}")
        # 标定失败不推翻已完成的基础分析：任务保持 DONE，只把失败原因写回 error。
        # 结果文件读不出来（几乎不会发生）时不带 result，web 端会保留原有结果。
        try:
            base = json.loads(result_path.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            base = None
        payload: dict = {"status": "DONE", "progress": 100, "error": f"进阶复盘生成失败：{str(e)[:400]}"}
        if base is not None:
            payload["result"] = base
        _final_callback(task_id, callback_base, payload)
    finally:
        _release_job_slot(task_id)  # 成功/失败/导入异常都释放并发槽位


@app.post("/calibrate")
async def calibrate(job: CalibrateIn, x_ai_token: str | None = Header(default=None)) -> dict:
    """三期洞察：接收 4 个场地角点（左上/右上/右下/左下，图像像素坐标），产出热图/步法/姿态。"""
    require_token(x_ai_token)
    task_id = _require_task_id(job.taskId)
    # 标定同样需要视频：校验路径位于 uploads 内，避免异步线程里才失败
    video_path = _resolve_upload_video(job.videoPath)

    pts = job.points
    if (
        len(pts) != 4
        or any(len(p) != 2 for p in pts)
        or any(not isinstance(v, (int, float)) or not (0 <= v <= 10000) for p in pts for v in p)
    ):
        raise HTTPException(status_code=400, detail="需要 4 个 [x, y] 标定点（图像像素坐标）")
    if not _quad_is_valid(pts):
        raise HTTPException(
            status_code=400,
            detail="四个点需要按「左上 → 右上 → 右下 → 左下」围成场地，不能自交，也不能落在一条直线上",
        )

    task_media = MEDIA_DIR / task_id
    # 入口同步校验两个前序产物：缺 trajectory.json 时 insights 会异步失败，提前 400 更明确
    if not (task_media / "result.json").is_file():
        raise HTTPException(status_code=400, detail="请先完成基础分析再进行场地标定")
    if not (task_media / "trajectory.json").is_file():
        raise HTTPException(status_code=400, detail="缺少轨迹数据（trajectory.json），请重新分析后再标定")

    # /calibrate 不重复时长校验：视频已在 /analyze 阶段分析过；仅占同一个全局并发槽位
    _acquire_job_slot(task_id)
    try:
        threading.Thread(
            target=_run_insights,
            args=(task_id, str(video_path), MEDIA_DIR, pts, job.callbackBase),
            daemon=True,
        ).start()
    except Exception:
        _release_job_slot(task_id)  # 线程都没起来时立即归还槽位
        raise
    return {"ok": True, "taskId": task_id, "status": "PROCESSING"}
