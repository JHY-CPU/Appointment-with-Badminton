# ai/ — 视频技战术分析服务（二期上线，持续迭代）

服务基于 FastAPI + OpenCV / MediaPipe，管线与接口已实现并持续迭代：

## 任务流

```
用户上传视频（web 端）
  → Next.js 创建 AnalysisTask 记录，调用本服务 POST /analyze
  → 本服务 worker 拉取任务，跑分析 pipeline
  → 完成后回调 Next.js API 写回结果（本服务不直接写业务数据库，避免 SQLite 双写锁竞争）
```

## MVP 范围（已实现）

1. **球体追踪（默认单追踪器 + 可选升级）**：
   - `SimpleDetector`（**默认**）：OpenCV 高亮小目标追踪，开箱即用；无需模型权重，内存占用低
   - `TrackNetV3`（**显式可选**，已接入 ✅）：官方预训练权重，GPU 优先；默认不加载，
     需设置 `AI_DETECTOR=tracknet`（或 `AI_ENABLE_TRACKNET=true`）才启用
2. **回合切分**：轨迹在场地内连续出现 = 一个回合（rally），间隙 = 死球/休息
3. **输出**：每回合片段、击球次数、回合时长统计 + 自动拼接精彩集锦
4. **F17 击球类型 / 战术板 / 标注视频**：启发式分类高远/杀球/吊球/平抽/网前/未识别，
   输出 `shots`/`tactical` 字段并生成带轨迹与击球类型标注的 H.264 视频（见下文 F17 小节）

## 启用 TrackNetV3（可选，默认关闭）

> 默认只跑 SimpleDetector：不加载 136MB 权重、不全帧入内存（26s/720p 实测峰值约 0.7GB），
> 部署更省内存、启动更快；启用 TrackNetV3 后推理峰值可达数 GB（实测约 6.7GB），
> 请按机器配置决定（用户决策 4A：TrackNet 改为显式可选）。

1. **克隆官方实现**（GitHub 直连不稳定时用镜像）：
   ```bash
   git clone --depth 1 https://github.com/qaz812345/TrackNetV3 vendor/TrackNetV3
   # 镜像：git clone --depth 1 https://gh-proxy.com/https://github.com/qaz812345/TrackNetV3 vendor/TrackNetV3
   ```
2. **安装 PyTorch**：`pip install torch`（默认 CUDA 版；纯 CPU 加 `--index-url https://download.pytorch.org/whl/cpu`）
3. **下载预训练权重** → `ai/models/tracknetv3.pth`：
   - 官方 Google Drive：https://drive.google.com/file/d/1CfzE87a0f6LhBp0kniSl1-89zaLCZ8cA/view
   - HF 镜像（国内已验证可用）：
     `curl -L -o models/tracknetv3.pth https://hf-mirror.com/rahulanantharama/TrackNetV3-badminton/resolve/main/TrackNet_best.pt`
4. `pip install parse`（vendor 代码依赖）
5. **显式启用**（在 `ai/.env` 或进程环境中，二选一，大小写不敏感）：
   ```ini
   AI_DETECTOR=tracknet
   # 或 AI_ENABLE_TRACKNET=true
   ```

就位后分析结果的 `detector` 字段变为 `tracknet-v3`。vendor/权重缺失或推理失败时，
管线打印 `[warn] TrackNet 启用失败，回退 SimpleDetector: ...` 并自动回退，任务不会失败。

**本机验证数据**：合成测试视频上 TrackNetV3 轨迹与真实轨迹几乎重合
（t=0.8s 预测 x=995 vs 理论 997）；26s 视频 GPU 推理约 33s；击球统计较 SimpleDetector 更精细（49 vs 38）。

## 已完成的三期洞察（原「后续」）

- ✅ 场地 4 点标定 + 落点热图
- ✅ 步法覆盖分析（背景建模，实验性）
- ✅ 姿态估计（MediaPipe）击球瞬间快照 + 肘关节角度

## F17 击球类型识别 / 标注视频 / 战术板

分析结果 `result.json` 新增 4 个可选字段（失败或关闭时降级，不影响任务 DONE）：

| 字段 | 说明 |
| --- | --- |
| `shots` | 击球类型计数 + 逐次击球事件（`t/type/speed/x/y`） |
| `tactical` | 战术板：按类型平均位置、左右半场、前中后场占比 |
| `annotatedVideo` | 标注视频文件名（如 `annotated.mp4`）；失败/关闭时为 `null` |
| `annotatedAvailable` | 标注视频是否可用（bool） |

### JSON 契约（web 端按此渲染；中文类型映射在 web 侧）

```json
"shots": {
  "counts": {"clear": 0, "smash": 0, "drop": 0, "drive": 0, "net": 0, "unknown": 0},
  "total": 0,
  "events": [{"t": 1.23, "type": "smash", "speed": 1234.5, "x": 100.0, "y": 200.0}]
},
"tactical": {
  "available": true,
  "byType": {"smash": {"count": 3, "avgX": 0.52, "avgY": 0.35}},
  "leftRight": {"leftPct": 48, "rightPct": 52},
  "frontBack": {"frontPct": 20, "midPct": 50, "backPct": 30},
  "note": "基于图像坐标的启发式分类：无场地标定时前后场为估算"
},
"annotatedVideo": "annotated.mp4",
"annotatedAvailable": true
```

- 中文类型映射（web 侧）：`clear` 高远 / `smash` 杀球 / `drop` 吊球 / `drive` 平抽 /
  `net` 网前 / `unknown` 未识别
- `events[].x/y` 为**原始视频像素坐标**（与 `trajectory.json` 一致），`t` 秒，
  `speed` 为图像像素速度（px/s）；`avgX/avgY` 为 0..1 归一化图像坐标
- `events` 最多 300 条（超长视频按时间截断；`total`/`counts` 按全部击球统计）
- 无击球时 `shots` 全 0、`events` 为空；无事件时 `tactical.available=false`，其余字段为零值

### 分类规则（`ai/shots.py`，纯函数、无 I/O）

对每个击球时刻取 ±0.12s 窗口内轨迹点做一元线性拟合得到 `vx/vy`，速度按帧宽归一化
`speedNorm = hypot(vx, vy) / frame_w`（单位：帧宽/秒，适配不同分辨率/缩放），规则顺序：

1. `net` 网前：`speedNorm < 0.45` 且击球点图像 y 在画面 0.2~0.7 区间（无标定估算；先于 drop 判定）
2. `smash` 杀球：`speedNorm ≥ 0.95` 且 `vy/speed ≥ 0.5`（明显向下）
3. `clear` 高远：`speedNorm ≥ 0.6` 且 `vy/speed ≤ -0.25`（向上；不设速度上限，高速挑高球也归高远）
4. `drive` 平抽：`speedNorm ≥ 0.8` 且 `|vy|/speed < 0.4`（接近水平）
5. `drop` 吊球：`speedNorm < 0.8` 且 `vy > 0`（向下）
6. 其余 `unknown`

> 方向按图像坐标解释（y 向下为正）：`vy>0` 视为向下（杀/吊），`vy<0` 视为向上（高远）；
> 依赖固定机位且画面上下方向与场地一致。阈值在 `ai/tests/test-video.mp4`（1280x720 合成
> 视频，实测击球速度 0.25~1.03 帧宽/秒，38 次击球）上校准，任务约定初值 smash 1.6 /
> drive 1.2 会全部落入 unknown，故下调；真实比赛视频机位差异大，必要时调整 `shots.py`
> 顶部常量。**无场地标定时 `net` 与 `frontBack` 前/中/后场均为图像坐标估算**，不能替代
> `/calibrate` 标定后的真实落点。

### 标注视频（`ai/annotate.py`）

- `AI_ENABLE_ANNOTATED_VIDEO`（默认 `true`，false/0 关闭）：分析后在任务媒体目录生成
  `annotated.mp4`（最近 2s 轨迹渐隐折线 + 击球类型英文标签 + 左上角击球数/类型统计面板）
- 逐帧流式处理（不整段入内存）：先写临时 `annotated.raw.mp4`（mp4v），再用 ffmpeg 转
  H.264 / yuv420p / +faststart 并去音轨；成功后删除临时文件
- 帧率/时长与原视频一致；失败（ffmpeg 缺失、转码失败、视频打不开）时清理产物并降级为
  `annotatedVideo=null, annotatedAvailable=false`，任务仍 DONE
- web 端可通过 `/api/media/{taskId}/annotated.mp4` 播放（与集锦同目录）

## 资源配置（写入 `ai/.env`，模板见 `ai/.env.example`）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `AI_DETECTOR` | `simple` | 追踪器：`simple`（默认）或 `tracknet`（需 vendor/权重） |
| `AI_ENABLE_TRACKNET` | `false` | 兼容开关：`true` 等同 `AI_DETECTOR=tracknet` |
| `AI_MAX_VIDEO_SECONDS` | `600` | `/analyze` 视频时长上限（秒），超限返回 400；解析失败/<=0 用默认 |
| `AI_MAX_CONCURRENT_JOBS` | `1` | `/analyze` 与 `/calibrate` 全局并发上限（1-8），超限返回 429 |
| `AI_MAX_WIDTH` | `1920` | 追踪处理帧宽上限（320-3840）；默认只对 4K 等超宽视频降采样，1080p 不缩放；轨迹坐标会还原到原始分辨率，场地标定/热图/前端叠加保持一致；仅作用于 SimpleDetector |
| `AI_ENABLE_ANNOTATED_VIDEO` | `true` | 是否生成带轨迹/击球类型标注的 H.264 视频（`false`/`0` 关闭；失败自动降级不影响任务） |

`/healthz` 额外返回 `activeJobs`、`maxConcurrentJobs`、`defaultDetector`、`maxVideoSeconds`，
便于确认当前生效配置。

## 运行骨架

```bash
pip install -r requirements.txt
# 复制 ai/.env.example 为 ai/.env 并填写 AI_TOKEN / MEDIA_DIR
py -3.11 -m uvicorn main:app --port 8100
curl http://127.0.0.1:8100/healthz
```

## 后续优化方向

动作识别、球种分类、球员追踪、落点检测等进阶能力的现状短板、分阶段路线图、数据标注与评测方案、技术选型与代码改造清单，见
[AI 球技分析优化建议](AI球技分析优化建议.md)。
