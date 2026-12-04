# AI 服务审查报告

- 范围：`ai/` 下 `main.py`(210 行)、`pipeline.py`(276)、`insights.py`(336)、`clips.py`(86)、`detector.py`(123)、`requirements.txt`、`tests/make_test_video.py`，`ai/vendor/TrackNetV3/{model.py,dataset.py,utils/general.py,predict.py}` 集成部分；调用方契约 `web/src/lib/ai.ts`、`web/src/app/api/{analysis,media}/**`、`web/src/app/analysis/[id]/analysis-view.tsx`（只读参考）。合计通读 AI 顶层 1031 行 + vendor 关键实现。
- 方式：静态审查 + 本机实际启动服务/假回调服务（8199/8198，`MEDIA_DIR=docs/reviews/.tmp-media`）做鉴权、上传路径、完整分析、标定洞察、ffmpeg 失败、并发重复提交实测；**未修改任何 ai/、web/ 源码**。
- 分级：**P0 阻断 / P1 严重 / P2 一般 / P3 建议**；"待验证"标注未实测部分。

## 结论概览

- 数量：**P0 ×1，P1 ×5，P2 ×10，P3 ×8（共 24 项）**。
- 最严重 5 项：
  1. **P0-1** TrackNet 把整段视频全部帧读入内存（26s/720p 实测峰值 **6.7GB**），且 /analyze 无队列/并发上限、web 允许 200MB 上传 → 真实比赛视频必 OOM，uvicorn 进程崩溃、所有在跑任务丢失且 web 侧永久卡在 PROCESSING。
  2. **P1-1** AI 服务不加载 `ai/.env`（代码无 python-dotenv/--env-file），按 README"配置 ai/.env 后直接 uvicorn"部署时 `AI_TOKEN` 为空 → 所有 `/analyze`、`/calibrate` 一律 401，功能整体不可用。
  3. **P1-2** ffmpeg 剪辑失败抛 `subprocess.CalledProcessError`/`FileNotFoundError`，而 `analyze_video` 只 `except RuntimeError`，导致追踪/统计已成功后整任务失败、`result.json` 不落盘（实测）。
  4. **P1-3** `/analyze` 的 `videoPath`、`mediaDir`、`taskId` 全部信任请求方：可读取任意绝对路径、`taskId` 含 `../` 可把媒体/结果写到任意目录（实测 200 且目录创建成功）；仅靠共享 token，无归属/白名单校验。
  5. **P1-4** 无任务队列/持久化/取消/超时/重试：重启丢状态；回调丢失无补偿（实测 taskId 含 `-` 时 34 次回调全部静默丢弃 → 任务永远 PROCESSING）；重复提交可并发跑同一任务（实测 2 个 DONE）。
- 总体：API 安全基线尚可（token 失败即拒、回调 SSRF 白名单实测有效、args 列表调用 ffmpeg 无注入）；系统性问题集中在**内存/并发资源模型、部署配置、失败路径吞噬、输入信任边界、算法口径诚实性**。

## 问题清单

### P0 阻断

**P0-1 全帧载入内存 + 无并发/队列上限 → 长视频/并发必 OOM**
- 位置：`ai/detector.py:64-90`；`ai/pipeline.py:223-225`；`ai/main.py:143-157`；`web/src/app/api/analysis/upload/route.ts:12`。
- 证据：
  ```python
  frames = []
  while True: ret, f = cap.read(); ... frames.append(f[:, :, ::-1])   # detector.py:71-77
  dataset = Shuttlecock_Trajectory_Dataset(..., frame_arr=np.array(frames), padding=True)  # 88-90
  # dataset.py:103  bg_mode='concat' 还要 np.median(frame_arr,0)（再复制/计算整段帧）
  threading.Thread(target=_run_job, args=(...), daemon=True).start()  # main.py:152-156，无上限
  ```
- 实测：26s/1280×720 视频 TrackNet 分析峰值 RSS **6705MB**（SimpleDetector 仅 746MB）；web 上传上限 200MB（1080p30 约 3-5 分钟），按实测外推需几十 GB 内存。
- 触发：上传任意较长/高分辨率比赛视频；或 2 个用户同时提交（每任务再加载一份 136MB 权重 + 全帧数组 + CUDA context）。
- 影响：进程被 OOM 杀掉 → 内存态任务全丢、daemon 线程半写文件；web 任务永久 PROCESSING（见 P1-4）。多用户校园场景属可用性阻断。
- 修复：改为流式/分块推理（官方 `Video_IterableDataset` 已支持，`vendor/TrackNetV3/dataset.py:669+`）；帧数组改 memmap/按窗口读取；加任务队列（如 `queue.Queue` + 单/双 worker）、全局并发上限与 GPU 显存门控；上传/时长上限与磁盘配额联动。

### P1 严重

**P1-1 不加载 ai/.env，README 启动方式下 token 为空 → 全部鉴权接口 401**
- 位置：`ai/main.py:56-57`（仅 `os.getenv`）；`README.md:118-119`；`web/src/lib/ai.ts:6`（web 由 Next 自动加载 .env，行为不对称）。
- 证据：
  ```python
  AI_TOKEN = os.getenv("AI_TOKEN", "")        # main.py:56
  MEDIA_DIR = Path(os.getenv("MEDIA_DIR", "../web/media")).resolve()  # 57
  if not AI_TOKEN or x_ai_token != AI_TOKEN:  # 68，空值即全拒
  ```
  实测 `cd ai && py -3.11 -c "import main; ..."`（不注入环境变量）→ `AI_TOKEN empty= True`、`dotenv loaded= False`；`.env` 文件存在但从未读取（requirements 也没有 `python-dotenv`）。
- 影响：按文档执行 `uvicorn main:app --port 8100` 后 web 的 `/analyze` 得到 401，任务停在 QUEUED；MEDIA_DIR 也退化为相对 cwd 的 `../web/media`（从其他目录启动则不一致）。
- 修复：启动入口 `load_dotenv(BASE_DIR/".env")`（或文档改为 `uvicorn --env-file .env`），把 AI_TOKEN 缺失作为启动失败（当前只 fail-closed 不报警）；把 `AI_TOKEN`/`MEDIA_DIR` 写进 `ai/.env.example`。

**P1-2 ffmpeg 剪辑失败异常类型不匹配 → 统计结果整体丢失**
- 位置：`ai/pipeline.py:246-254`；`ai/clips.py:27-36,52-61,75-84`。
- 证据：
  ```python
  try:
      cut_clips_and_highlight(...)      # clips 内 subprocess.run(..., check=True)
  except RuntimeError:                  # 只捕获 ffmpeg 缺失
      pass
  ```
  实测（`clips.FFMPEG` 指向返回非 0 的 `where.exe` / 不存在的 exe）：`analyze_video` 抛 `CalledProcessError` / `FileNotFoundError`，目录只有 `first-frame.jpg`、`trajectory.json`，**无 result.json**。
- 触发：ffmpeg 存在但解码/编码失败、磁盘满、源文件损坏、codec 不支持、并发写冲突等。
- 影响：追踪、回合、击球统计全部作废（仅轨迹残存），web 显示 FAILED；用户以为分析失败需重传。
- 修复：`except (RuntimeError, subprocess.SubprocessError, OSError)` 仅降级剪辑并在 result 里标 `clipsAvailable:false`；或把剪辑拆为独立可重试阶段；ffmpeg 加 `-nostdin`、超时、stderr 采集。

**P1-3 videoPath/mediaDir/taskId 全信任调用方：任意文件读取 + 目录穿越写**
- 位置：`ai/main.py:147-156`（analyze）、`ai/main.py:200-207`（calibrate）；`ai/pipeline.py:214-215`（`media_dir / task_id`）；`web/src/lib/ai.ts:74-84` 传绝对路径。
- 证据：
  ```python
  path = Path(job.videoPath); if not path.exists(): raise HTTPException(400, ...)   # 任意路径
  media_dir = Path(job.mediaDir).resolve() if job.mediaDir else MEDIA_DIR          # 任意目录
  task_media = media_dir / task_id; task_media.mkdir(parents=True, exist_ok=True)   # task_id 未校验
  ```
  实测 1：`taskId="../.tmp-media/escape"` → `(media_dir/taskId).resolve() = ...\audit\escape`（已越过 MEDIA_DIR）；HTTP 200 且目录真实创建（`sub/../../.tmp-media/nested` 实测写出完整产物）。
  实测 2：`videoPath` 指向 `README.md` 时 `/analyze` 返回 200（随后异步 FAILED）；不存在路径返回 400 → 可做文件存在性探测。
- 影响：token 泄漏/被滥用时，可读写宿主任意可写目录（固定文件名 `result.json/trajectory.json/*.mp4/*.png`），读取任意宿主视频；纵深防御缺失。
- 修复：`Path(job.videoPath).resolve()` 必须位于 `MEDIA_DIR/uploads` 之下；`taskId` 强制 `^[A-Za-z0-9_-]{1,64}$`、`task_media = (media_dir/taskId).resolve()` 后再校验前缀；`mediaDir` 改为服务端配置而非请求体（或校验等于 MEDIA_DIR）。

**P1-4 无队列/持久化/取消/超时/重试；回调丢失即永久 PROCESSING**
- 位置：`ai/main.py:127-140,152-156,205-209`；`web/src/app/api/analysis/[id]/route.ts:40-56`；`web/src/app/analysis/[id]/analysis-view.tsx:98-120`。
- 证据：
  ```python
  threading.Thread(target=_run_job, args=(...), daemon=True).start()   # 无任务表/锁/幂等/取消
  except Exception as e: print(f"[failed] ..."); _callback(FAILED)       # 回调失败只 print，不重试
  if not re.fullmatch(r"[A-Za-z0-9]{1,64}", task_id or ""): return     # main.py:106 不匹配=直接 return
  ```
  实测：taskId=`audit-full`（含 `-`）→ 服务日志 34 次 `[callback] audit-full -> 非法任务 ID`，全部进度/DONE 被静默丢弃；web PATCH 无"任务已完成则忽略迟回调"的状态机；重复 POST 同一 taskId 两次 → 两个线程并发写同一目录，实测 22 次回调、2 次 DONE。
- 触发：服务重启/崩溃（内存状态全丢）、web 短暂不可用、taskId 格式变化、用户重复点击/重试、进程被 kill（daemon 线程半写）。
- 影响：任务永久卡在 PROCESSING（前端只对 QUEUED 自动重派，`analysis-view.tsx:104-120`；`dispatchTask` 要求 QUEUED），用户无法恢复；重复/并发任务互相覆盖 result.json、状态被迟到回调改回 PROCESSING。
- 修复：落盘任务表（taskId→status/attempt/心跳）或直接以 web DB 为准做状态机；回调加 attemptId+重试+幂等，web 侧校验"仅允许推进状态"；`taskId` 校验放到 HTTP 层 400 而不是回调静默丢弃；限制单 taskId 并发、提供 cancel/timeout。

**P1-5 进度回调同步阻塞且按批次逐条发：吃掉 21% 分析时长，长视频线性放大**
- 位置：`ai/main.py:130-131,134-136`；`ai/pipeline.py:207-209`；`ai/detector.py:119-121`；`ai/main.py:113-120`（`httpx.patch` 每事件新建连接 + timeout=10）。
- 证据：
  ```python
  def on_progress(stage, percent): _callback(task_id, callback_base, {...})   # 同步 HTTP
  if progress_cb: progress_cb(done_samples / total_samples)                  # 每 batch 一次
  r = httpx.patch(url, json=payload, timeout=10, follow_redirects=False)      # 失败仅 print
  ```
- 实测：单次 `_callback` 0.20–0.25s（Windows 本机）；26s 视频共 34 次回调 ≈ **7.5s（占进程内分析 35s 的 21%）**；服务端完整分析 42s 与进程内 35s 的差值吻合。回调次数 = ceil(帧数/(seq_len*batch))=帧数/32，10 分钟视频约 560 次 → 仅回调就 >2 分钟；web 变慢时每次可阻塞到 10s。
- 影响：分析时长虚高、抢占 web/DB 写、长视频体验劣化；回调失败无重试导致 P1-4。
- 修复：progress 去抖/合并（如 ≥2% 变化或 1s 间隔）、异步单线程回调队列、复用 `httpx.Client`、失败快速降级（连续失败后只落盘不回调）。

### P2 一般

**P2-1 TrackNet 回退完全静默，结果字段会误导用户**
- 位置：`ai/pipeline.py:137-147`（`except Exception: pass`）；`ai/detector.py:41-47,53-62`。
- 证据：`except Exception: pass` 后直接 `return track_ball_simple(...), "simple-cv"`，无日志/无原因；实测 `detector.WEIGHTS_PATH` 指向不存在文件 → 返回 `simple-cv`、零日志。另实测 `torch.cuda.is_available()` 为 True 但 `device_count()==0`（CUDA_VISIBLE_DEVICES 隐藏 GPU 的 Windows 场景）时 `torch.load(map_location=cuda)` 抛 RuntimeError → 直接回退 SimpleDetector，**不会尝试 CPU TrackNet**。
- 影响：权重/依赖/GPU 任一环节坏掉时产品在"看起来正常"下降级为低保真追踪；排查只能看 result.json 的 detector 字段。
- 修复：回退时 `logging.warning` 带原因；`ai/README.md` 的"任何一步失败自动回退"应同时暴露 `detectorFallbackReason`；GPU 失败时显式重试 `device='cpu'`。

**P2-2 四角标定只校验数量/范围，无几何校验；共线/错序静默产出垃圾**
- 位置：`ai/main.py:187-198`；`ai/insights.py:24-33`；`web/src/app/api/analysis/[id]/calibrate/route.ts:18-31`。
- 证据（实测，`_homography` 直接调用）：
  ```
  [collinear]  H 有限但中心映射到 (-45.80,-11.49)   → heatmap 静默 unavailable
  [duplicate]  H 全零，所有点映射到 (0,0)
  [reversed]   点序 4->1 被接受，上下/左右镜像无报错
  ```
  `main.py:193-197` 只查 `len==4`、`0<=v<=10000`；不查与视频宽高、不共线、不重复、凸四边形、点序方向；`cv2.getPerspectiveTransform` 对退化输入不抛异常。
- 影响：用户点错/顺序反了也"成功"，落点热图/左右场统计/步法距离全部错误且无提示；这是产品级数据可信度问题。
- 修复：校验四点与视频尺寸一致、面积/凸性/退化（`cv2.contourArea`、叉积符号一致性）、校正后重投影误差；UI 提供标定预览与"点序错误"提示；`getPerspectiveTransform` 后检查 `np.linalg.cond(H)` 与有限性。

**P2-3 热图掩膜 bug + "落点"口径错误**
- 位置：`ai/insights.py:52-61`（`mask = heat.max(axis=2) > 14`）；`ai/insights.py:76-110`（用全部轨迹点）；`ai/pipeline.py:227` 持久化的是全轨迹。
- 证据：`cv2.applyColorMap(0)` 输出 (128,0,0) BGR，`max(axis=2)=128>14` → 掩膜恒真，整块球场都被叠加颜色。实测把 324 格中仅 2 格非零的 grid 叠加：球场区域 **100% 像素被改动**；实测 `heatmap.png` 整场呈深蓝底色（见实测记录图），零活动区也被染色。另 `heatmap.samples=620` = TrackNet 全部轨迹点数（检测率 79.5%），不是击球/落点。
- 影响："落点热图"实际是空中轨迹密度；透视下空中球投影到地面产生系统性偏移；零值区被染色导致冷热对比失真、UI 误读。
- 修复：掩膜改用 `grid_upsampled > 0`（或先 `grid` 非零 mask 再 resize）；落点应取 `hitTimes` 附近轨迹/方向反转点或落地检测，并明确标注"球路热图"；对空中球做高度补偿或至少在 note 声明假设。

**P2-4 回合切分/击球计数为固定阈值启发式，与产品描述不完全一致**
- 位置：`ai/pipeline.py:150-169`（min_gap=1.2s、min_len=0.8s）；`ai/pipeline.py:172-201`（thr=max(180px/s, p90*0.5)、min_gap 0.25s）；`ai/clips.py:24-39`。
- 证据：`thr = max(180.0, float(np.percentile(speeds, 90)) * 0.5)` 为**绝对像素速度**，随分辨率/帧率/机位缩放；注释写"方向反转处"但实现只看速度局部峰，不检测方向反转；回合边界=首个/末个被追踪点，不是发球/落地，片段前后丢上下文（clip 从轨迹首点开始）。合成视频上 TrackNet 49 次 vs SimpleDetector 38 次（README 自述），差异说明口径敏感。
- 影响：真实比赛（远机位、球小、背景亮）统计偏差大；剪辑片段起止生硬；4K/480p 下阈值需重标定。
- 修复：阈值按画面尺度归一化（如球径或场地边长），加方向反转/球速突变检测；回合边界前后扩展 0.3–0.5s；输出置信度并在 UI 标注"估算"；用人工标注集做回归测试。

**P2-5 依赖清单与实际不符/版本漂移；TrackNet 需要的 pandas 等未声明**
- 位置：`ai/requirements.txt:5-13`；`ai/vendor/TrackNetV3/{dataset.py:5-9,utils/general.py:1-12}`；`ai/detector.py:49-51`。
- 证据：requirements 只有 mediapipe/parse/torch/fastapi/uvicorn/opencv-headless/numpy/httpx/python-multipart；vendor 代码 `import pandas / tqdm / PIL / parse`（pandas、tqdm **未声明**，Pillow 仅经 mediapipe→matplotlib 间接存在）；`mediapipe` 的依赖含 `opencv-contrib-python`，与 `opencv-python-headless` 并存会装出两份 cv2；`opencv-python-headless>=4.9` 实际解析到 5.1.0（本机），`numpy>=1.26` 解析到 2.4.6；`torch>=2.0` 不区分 CUDA/CPU。
- 影响：干净环境按 requirements 安装后 TrackNet 导入失败 → 静默回退 SimpleDetector（P2-1）；OpenCV 5.x/双 cv2 下 API 行为不可控；无 lockfile 使"本机能跑"不可复现。
- 修复：补 `pandas`、`tqdm`、`python-dotenv`；`mediapipe` 与 opencv 二选一（用 `opencv-contrib-python` 或 mediapipe 版本隔离）；锁定 opencv 4.x/numpy<2.3 或跑 CI 矩阵；torch 拆成可选 extras（`pip install -e .[tracknet]`）。

**P2-6 工程化缺失：无 Docker/CI/测试，健康检查浅，日志仅 print**
- 位置：`ai/main.py:72-74`（healthz 只返回固定 ok）；全文件 `print(...)`；仓库无 `ai/Dockerfile`/ai CI；`ai/tests/` 只有 `make_test_video.py`。
- 实测：`/healthz` 永远 200，即使 ffmpeg 不在 PATH（`clips.FFMPEG=None`）、权重缺失、依赖 import 失败也不会反映；web `aiHealthz()` 只据此判断可调度。
- 影响：故障无法提前发现/告警；线上问题只能翻 stdout；无回归保障（本次 TrackNet 49/38、标定热图等均靠人肉 README 记录）。
- 修复：healthz 增加 ffmpeg/权重/磁盘/GPU 检查（区分 liveness/readiness）；引入 `logging`（级别/时间/请求id）；补 pytest 单测（见"测试建议"）与 GitHub Actions（合成视频端到端）；提供 Dockerfile（torch 基础镜像 + ffmpeg + 非 root + 卷挂载 MEDIA_DIR）。

**P2-7 回调契约/状态机脆弱：web PATCH 无状态迁移校验，进度可回退**
- 位置：`web/src/app/api/analysis/[id]/route.ts:44-54`；`ai/pipeline.py:207-225`（回退时进度重算）。
- 证据：PATCH 只校验 status 枚举、progress 仅 clamp 0–100，不判断当前状态、不校验单调；实测 TrackNet 中途失败回退 SimpleDetector 时进度序列 `32.5 → 7.8`（单测复现）；重复任务的两条流回调可交错（实测同一 taskId 22 条回调、2 个 DONE）。
- 影响：UI 进度条倒退；迟到的 PROCESSING 可把 DONE/FAILED 改回 PROCESSING；DB 与磁盘 result.json 不一致。
- 修复：回调带 `attemptId`+`seq`；web 侧状态机（DONE/FAILED 为终态忽略后续、progress 取 max）；AI 侧回退后重置进度前先发 `stage` 说明或保证单调。

**P2-8 洞察依赖 trajectory.json 但入口只检查 result.json；单点失败拖垮全部洞察**
- 位置：`ai/main.py:200-203`；`ai/insights.py:308-336`；`ai/main.py:168-184`。
- 证据：入口只查 `result.json` 存在；`calibrate_and_insights` 第一行读 `trajectory.json`。实测构造仅 result.json 的任务后 POST /calibrate → `[insights] failed: [Errno 2] ...\trajectory.json`，回调 FAILED（错误含绝对路径，见 P3-2）。另外 heatmap→footwork→pose 顺序执行无独立 try/except：pose（MediaPipe）任一异常会让 heatmap/footwork 结果不写回 result.json（文件已生成但 DB/前端看不到）。
- 影响：旧版本任务/清理后无法标定；一个可选能力失败导致全部洞察丢失且重跑全量。
- 修复：入口同时校验 `trajectory.json`；每项洞察独立 try/except + 写入 `error/note`，先落盘再回调。

**P2-9 步法/姿态算法假设强，精度声明需收敛**
- 位置：`ai/insights.py:113-214`（footwork）、`ai/insights.py:217-303`（pose）。
- 证据：footwork 用 MOG2 前景**全身质心**经单应性映射到地面（`best=(cx,cy,area)` → `_map_point(H,...)`），未检测脚点 → 系统性偏向远侧；MOG2 只保留运动前景，站定等球的人会逐渐被学进背景（history=250≈8s），v1 注释也承认"多人同框/镜头晃动"限制；实测合成视频 stability 74%、distanceM 27.7m。pose 取 `sorted(set(hitTimes))[:8]` = 最早的 8 次击球（非代表样本），`cap.set(POS_MSEC)` 每击球 6 次随机 seek（长 GOP 视频很慢），持拍侧按关键点 visibility 猜而非识别球拍，仅输出肘角单一指标；MediaPipe Pose 每请求新建且不 `close()`。
- 影响：步法距离/九宫格与姿态角度可作为"实验性参考"，但当前 UI 与 README 表述为确定性分析，易被误读；长时间/多人视频精度不可保证。
- 修复：脚点检测（脚踝 landmarks 或前景最低点）再映射；姿态改为按回合分层采样、输出置信度区间、标注"实验性"；Pose 用 `with`/finally 关闭；长视频批量喂帧而非随机 seek。

**P2-10 服务网络面：docs 无鉴权、CORS 预检 405、回调端口不设限、IPv6 白名单失效**
- 位置：`ai/main.py:54,77-124`。
- 实测：`GET /docs`、`/openapi.json` 未鉴权均 200 且无 securitySchemes；`OPTIONS /analyze`（带 Origin）返回 **405**（无 CORS 中间件，浏览器不可用，但也没有显式拒绝策略）；回调允许 localhost **任意端口**（实测 127.0.0.1:1 会被尝试连接），且会把 `X-AI-Token` 发往该端口；`http://[::1]:8198` 被解析成 host="" 而拒绝（`host_port.split(":")[0].strip("[]")` 不支持 IPv6），白名单里的 `::1` 实际永远不生效。
- 影响：token 持有者可借回调探测本机端口/把 token 发给本机任意监听服务；IPv6 部署回调静默失效；docs 暴露内部接口结构。
- 修复：`app = FastAPI(docs_url=None, redoc_url=None)`（或仅在 debug 开启）；加 CORSMiddleware 只放行明确来源；回调端口白名单（默认 3100）或改用固定 UNIX/连接池；IPv6 用 `urllib.parse.urlsplit` 正确解析 host。

### P3 建议

**P3-1 token 比较非常量时间、静态共享无轮换**
- 位置：`ai/main.py:67-69`、`web/src/lib/ai.ts:97-99`。`x_ai_token != AI_TOKEN` 短路比较可测时间差；token 同时存在于 `web/.env` 与 `ai/.env`（本机未纳入 git，已确认 `git ls-files` 无 .env，属正确做法），但无轮换/多 token/审计日志。建议 `hmac.compare_digest` + 定期轮换机制。

**P3-2 后台任务错误详情把宿主机绝对路径回传给 web 并展示**
- 位置：`ai/main.py:138-140`；`web/src/app/api/analysis/[id]/route.ts:50`；`web/src/app/analysis/[id]/analysis-view.tsx:209`（`break-all` 直接显示）。
- 实测：`mediaDir` 指向 README 时回调 `FAILED` 的 error 为 `[WinError 183] ... 'C:\\Users\\...\\README.md'`；缺 trajectory 时同为绝对路径。影响：向终端用户泄露服务器目录结构；建议错误映射为稳定 code + 用户可读文案，路径只进日志。

**P3-3 剪辑副作用：中间文件残留、二次编码、无超时/无 stderr 采集**
- 位置：`ai/clips.py:41-62,70-84`。每回合生成 `hl-xx.mp4` 中间文件后不清理（实测任务目录留下 hl-01..03.mp4）；集锦经"源→hl→concat"两次 libx264 重编码；`subprocess.run` 无 `timeout`、无 `-nostdin`、无 stderr 捕获（失败信息只进进程 stderr）。建议 concat 保留源片段→一次编码；清理中间文件；加超时与 stderr 日志。

**P3-4 磁盘无配额/清理：任务产物与上传文件永久累积**
- AI 每任务写 `first-frame.jpg/trajectory.json/rally-*.mp4/hl-*.mp4/highlight.mp4/heatmap.png/footwork.png/pose-*.jpg/result.json`；`audit-full` 26s 视频产物约 0.5MB（视频短），真实 30 分钟比赛片段可达数百 MB～GB。无 TTL/删除接口。建议任务删除时级联清理、按用户配额、定期 GC。

**P3-5 文档与实现不符、依赖冗余**
- `README.md:88` 称"任务队列"，实际线程即发；`pipeline.py:5` 称"probe（ffprobe/CV 探测）"，实际只用 OpenCV；`requirements.txt:13` 的 `python-multipart` 在 AI 服务中完全未用（无 multipart 端点）；README "本机验证 GPU 33s" 与实测 35-42s 有出入（环境差异，建议记录硬件/版本）。建议同步文档并删死依赖。

**P3-6 预训练权重来源/许可/完整性未固化**
- `ai/detector.py:31-33` 与 `ai/README.md:31-34` 指向第三方 HF 镜像/Google Drive，无 sha256、无 license 说明，`ai/models/` 被 gitignore（每次部署重新下载 136MB 非官方权重）。`torch.load(weights_only=True)`（`detector.py:55-56`）已降低反序列化风险（亮点），但权重完整性/法律风险仍在。建议记录 sha256 + 许可，优先官方来源，CI 校验。

**P3-7 洞察阈值/输出口径在同一功能内不一致**
- `ai/insights.py:92-95` 用 `COURT_L/6`（≈2.23m/4.47m），`ai/insights.py:64-73` 的 `_zone_stats` 用 `SERVICE_LINE_D*2`（1.99m/3.98m），而 `note` 写"约 2.2m、4.4m"（`insights.py:109`）。近网/中场/底线百分比与九宫格口径不同，用户会看到两套数。建议统一常量并单测。

**P3-8 输出非原子写、重复标定无锁**
- `ai/pipeline.py:274`、`ai/insights.py:335` 直接 `write_text(result.json)`；并发重复任务/标定可写出半文件或互相覆盖；标定可反复提交无锁、无版本。建议临时文件 + `os.replace` 原子替换，加 per-task 文件锁，result.json 带 `version/generatedAt`。

## 实测记录

环境：Windows + MSYS bash；`py -3.11`（fastapi 0.141.1、opencv 5.1.0、numpy 2.4.6、torch 2.7.1+cu118、mediapipe 0.10.14、RTX 4060 Laptop、ffmpeg 8.1.2）。测试视频 `ai/tests/test-video.mp4`（26s/1280×720/30fps，ffprobe 确认）。

1. **启动（后台）**：
   `AI_TOKEN=testtoken MEDIA_DIR=C:/Users/21308/Desktop/羽你有约/docs/reviews/.tmp-media WEB_BASE_URL=http://127.0.0.1:8198 py -3.11 -m uvicorn main:app --host 127.0.0.1 --port 8199`（cwd=ai/）；另起假回调服务 8198 记录 PATCH。
   `/healthz` → 200 `{"ok":true,"service":"badminton-ai","version":"0.2.0"}`（4.9ms）；`/docs`、`/openapi.json` → 200（无鉴权）；`/analyze` 无 token → 401；错误 token → 401（token 空时也 401，fail-closed 见代码）。
2. **.env 不加载**：`cd ai && py -3.11 -c "import main; print(main.AI_TOKEN=='', main.MEDIA_DIR, 'dotenv' in sys.modules)"` → `True ...\web\media False`。
3. **回调 SSRF 单测**（`main._callback`）：`169.254.169.254`、`evil.example.com`、`file://`、`127.0.0.1:8198@evil.com`、`?x=1` 全部被拒并打印原因；`http://localhost:8199/../../etc/passwd` 被接受但实际请求固定路径 `/api/analysis/t1`（返回 404，证明路径不可注入）；`http://[::1]:8198` 被拒（IPv6 解析 bug）；允许主机任意端口会被实际连接。
4. **路径穿越**：`(MEDIA_DIR / "../escape-outside").resolve()` → `...\audit\escape-outside`；HTTP POST taskId=`sub/../../.tmp-media/nested` → 200，`docs/reviews/.tmp-media/nested/` 真实生成 `first-frame.jpg/trajectory.json/rally-01.mp4/highlight.mp4/result.json`。
5. **mediaDir 指向文件**：`mediaDir=README.md` → 200，随后回调 `{"status":"FAILED","error":"[WinError 183] ... 'C:\\Users\\...\\README.md'"}`。
6. **缺 result.json/trajectory.json**：无结果时 `/calibrate` 400 `"请先完成基础分析"`；仅有 result.json 时任务受理，回调 FAILED `[Errno 2] ... trajectory.json`。
7. **参数校验**：3 点/坐标 10001/非数组 → 400；字符串坐标被 pydantic 接受（随后 400 因无结果）。
8. **完整分析（TrackNet/GPU）**：26s 视频 → 200 立即返回；42s 后 `result.json`：`detector=tracknet-v3, rallyCount=3, totalHits=49, totalPlaySec=20.6`，回合 `(0.8,6.2)/(8.0,14.5)/(16.3,25.0)` 与合成真值完全一致；轨迹 620 点（检测率 79.5%）；产物 `rally-01..03.mp4`、`hl-01..03.mp4`、`highlight.mp4`，ffprobe 时长 5.4/6.5/8.7s，集锦 19.9s=前 3 段之和（复核通过）。同片进程内计时：**35.0s，峰值 RSS 6705MB**；SimpleDetector 同片 1.7s/746MB/621 点/38 hits。
9. **回调序列**：alnum taskId 实测 `2→5→23→41→60→62→68→72→84→93→99→100(DONE)` 单调、含完整 result；taskId=`audit-full`（含 `-`）时服务日志 34 次 `[callback] ... 非法任务 ID`，无任何回调送达（静默丢弃）。
10. **重复提交**：同一 taskId POST 两次均 200；两个线程并行，假回调收到 22 条（含 2 条 DONE），最终 `result.json` 可解析（本次未损坏，属竞态侥幸）。
11. **标定洞察（合法四角）**：POST /calibrate（四角 80,60/1200,60/1200,660/80,660）→ 200，**9s** 后 result.json 增加 `calibration/heatmap/footwork/pose`：`heatmap.samples=620, nearNetPct=45, midPct=55, baselinePct=0`；`footwork.samples=287, stabilityPct=74, distanceM=27.7`；`pose.available=true, snapshots=[]`（合成人形无法被 MediaPipe 识别）。`heatmap.png` 目视：整块球场被深蓝热力叠加（掩膜 bug，见 P2-3）。
12. **退化标定（共线 4 点）**：仍返回 200 并写入 `calibration`；`heatmap.available=false`（区域外无数据）、`footwork stabilityPct=0`、`pose.available=true` 全空——无任何"标定无效"错误。
13. **ffmpeg 失败传播**：将 `clips.FFMPEG` 指向返回非 0 的 `where.exe` / 不存在路径，直接调 `analyze_video`：分别抛 `CalledProcessError` / `FileNotFoundError`，目录仅 `first-frame.jpg+trajectory.json`，**无 result.json**。
14. **CPU-only TrackNet**：`CUDA_VISIBLE_DEVICES=99`（torch 确认 `is_available=False/device_count=0`）下 3 次尝试：2 次在 ckpt 反序列化/数据集构造阶段以 Windows `0xC0000005`（access violation）崩溃、1 次单 batch `model.forward` 正常（0.32s）；无法稳定复现，判为本机 numpy2.4/cv2 5.1/torch2.7 CPU 环境问题，**CPU 回退路径未验证通过**（见"未覆盖"）。
15. **其他**：`OPTIONS /analyze`（Origin）→ 405；`pip check` 无冲突（但 ai/requirements 未声明 pandas/tqdm，本机是手工装上的）；`python-multipart` 在 ai/ 无任何 import；`git ls-files ai/.env web/.env` 均为空（.env 未被提交，属正确）。

**测试建议（可落地）**：① pytest 单测：`detect_rallies`（间隔/最短时长边界）、`count_hits`（速度峰/最小间隔）、`_homography`（合法/共线/重复/错序）、`_blend_heat`（零格不染色）、`_zone_stats` 常量；② 合成视频端到端：`make_test_video.py` 已含 3 回合+选手，断言 detector/rallyCount/hit 区间、clip 时长、result schema；③ 契约测试：用 web PATCH 的字段/状态机做 JSON schema 快照；④ 安全：无 token/错 token、`taskId` 穿越、`videoPath` 越界、回调 SSRF 表驱动；⑤ 稳定性：并发 2 任务、回调服务 500/超时、ffmpeg 缺失/失败注入；⑥ CI 矩阵：py3.11×{opencv4.9/5.x}×{numpy1.26/2.x}×{CPU/GPU}。

## 已确认正常/亮点

- **鉴权 fail-closed**：`AI_TOKEN` 为空时所有受保护端点 401（实测 + 代码 `main.py:67-69`）；`/healthz` 是唯一公开端点；回调请求也带 `X-AI-Token`，web 端 PATCH 校验（`route.ts:42`）。
- **回调 SSRF 防护实际有效**：协议/凭据/查询/锚点/主机白名单、固定路径、`follow_redirects=False`、taskId 格式过滤，实测各类绕过输入全部被拒；web 侧 `resolveServiceUrl` 有同构防御。
- **无命令注入**：ffmpeg 全部 `subprocess.run([...])` 列表传参（clips.py:27-36 等），无 shell=True；输入路径不经过 shell。
- **TrackNet 真跑通**：GPU 下 `detector=tracknet-v3`，合成视频回合边界与真值一致、49 hits 与 README 记录一致；`torch.load(weights_only=True)` 抑制反序列化风险；缺失权重时自动回退（虽然静默）。
- **SimpleDetector 可用**：合成视频 3 回合精确切分（0.8-6.2/8.0-14.5/16.3-25.0），1.7s/746MB，无模型依赖，作为默认回退合理。
- **媒体产物契约与 web 一致**：`rally-XX.mp4`/`highlight.mp4`/`heatmap.png`/`footwork.png`/`pose-XX.jpg`/`first-frame.jpg`/`result.json` 命名与 `analysis-view.tsx`、`/api/media/{taskId}/{file}` 路由匹配；result 字段（detector/rallyCount/totalHits/totalPlaySec/longestRally/rallies/highlight/heatmap/footwork/pose）与前端 TS 接口一致，旧任务缺洞察字段时前端可选处理。
- **Windows 兼容处理到位**：`imwrite_unicode`（imencode+字节写）解决中文路径 `cv2.imwrite` 静默失败（实测中文路径成功）；ffmpeg concat 列表用 UTF-8 写、`.as_posix()`，本机中文项目路径下集锦拼接成功。
- **剪辑产物正确**：回合片段时长与 result 一致（5.4/6.5/8.7s），集锦=最长 3 回合各≤8s 拼接（19.9s），`+faststart` 利于 web 播放；临时 concat 文件在 finally 删除。
- **数据最小化/单写方设计**：AI 不写业务 DB、不暴露媒体下载（媒体流统一由 web 鉴权+Range 提供），与设计文档一致；`mediaDir` 由 web 注入保证两侧一致（默认值也有兜底）。
- **正常路径进度单调**：实测 `2→5→…→99→100`；回合/击球统计在合成视频上可复现（SimpleDetector 38 vs TrackNet 49 与文档一致）。

## 未覆盖或存疑

- **真实比赛视频不可得**：全部追踪/切分/击球/热图/步法/姿态精度只在合成视频上验证；远机位、多人、羽毛球小目标、灯光/白衣服干扰下的 SimpleDetector 与 TrackNet 实际精度未测（P2-4/P2-9 的量化影响待真实数据）。
- **CPU 推理路径未验证通过**：本机 CPU 模式出现 2 次 `0xC0000005` 崩溃（不同阶段），单 batch forward 正常；原因未定（疑 numpy2.4/cv2 5.1/torch2.7 Windows CPU 混用或瞬时内存压力），不能断言生产 CPU 可用，也不能断言代码必错，需在独立干净环境复测。
- **CPU/GPU 回退细节**：CUDA 不可用时是否会尝试 CPU TrackNet、CUDA OOM 是否降级、torch CUDA 版本不匹配（cu118 vs 新驱动）行为未逐一实测，仅验证了"权重缺失→静默回退 SimpleDetector"。
- **权重真实来源/性能**：`models/tracknetv3.pth`(136MB) 为第三方镜像权重，未做 sha256/许可核对；GPU 33s（README）vs 实测 42s（含 7.5s 回调）差异未进一步归因。
- **web 运行时联动**：未走真实 web→AI→web PATCH 全链路（web 由其他审查员负责），回调契约用假回调服务按 `web/src/app/api/analysis/[id]/route.ts` 实现验证；未验证 `AI_ALLOWED_HOSTS` 跨机部署形态。
- **Docker/CI/生产部署**：仓库无 AI 容器化与流水线，实际部署形态（supervisor/systemd、磁盘配额、反向代理）未知，未评估。
- **数据库/任务状态**：未直接操作 dev.db 验证 ANALYSIS 状态机与孤儿任务清理；web 侧结论以代码为准。
- 本次临时媒体目录 `docs/reviews/.tmp-media/` 已在实测后清理（含假回调服务/脚本/视频产物），不污染 `web/media`；未修改任何源码。
