# ai/ — 视频技战术分析服务（二期 · 骨架）

本期仅预留架构位置，未实现算法。设计如下：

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

## 资源配置（写入 `ai/.env`，模板见 `ai/.env.example`）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `AI_DETECTOR` | `simple` | 追踪器：`simple`（默认）或 `tracknet`（需 vendor/权重） |
| `AI_ENABLE_TRACKNET` | `false` | 兼容开关：`true` 等同 `AI_DETECTOR=tracknet` |
| `AI_MAX_VIDEO_SECONDS` | `600` | `/analyze` 视频时长上限（秒），超限返回 400；解析失败/<=0 用默认 |
| `AI_MAX_CONCURRENT_JOBS` | `1` | `/analyze` 与 `/calibrate` 全局并发上限（1-8），超限返回 429 |
| `AI_MAX_WIDTH` | `1920` | 追踪处理帧宽上限（320-3840）；默认只对 4K 等超宽视频降采样，1080p 不缩放；轨迹坐标会还原到原始分辨率，场地标定/热图/前端叠加保持一致；仅作用于 SimpleDetector |

`/healthz` 额外返回 `activeJobs`、`maxConcurrentJobs`、`defaultDetector`、`maxVideoSeconds`，
便于确认当前生效配置。

## 运行骨架

```bash
pip install -r requirements.txt
# 复制 ai/.env.example 为 ai/.env 并填写 AI_TOKEN / MEDIA_DIR
py -3.11 -m uvicorn main:app --port 8100
curl http://127.0.0.1:8100/healthz
```
