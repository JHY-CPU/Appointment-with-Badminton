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

1. **球体追踪（双追踪器）**：
   - `SimpleDetector`（默认回退）：OpenCV 高亮小目标追踪，开箱即用
   - `TrackNetV3`（精准追踪，已接入 ✅）：官方预训练权重，GPU 优先
2. **回合切分**：轨迹在场地内连续出现 = 一个回合（rally），间隙 = 死球/休息
3. **输出**：每回合片段、击球次数、回合时长统计 + 自动拼接精彩集锦

## TrackNetV3 接入步骤（本机已完成验证 ✅）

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

就位后无需任何配置：`detector.py` 自动加载（seq_len=8、bg_mode='concat'，GPU 优先），
分析结果的 `detector` 字段变为 `tracknet-v3`。任何一步失败自动回退 SimpleDetector。

**本机验证数据**：合成测试视频上 TrackNetV3 轨迹与真实轨迹几乎重合
（t=0.8s 预测 x=995 vs 理论 997）；26s 视频 GPU 推理约 33s；击球统计较 SimpleDetector 更精细（49 vs 38）。

## 已完成的三期洞察（原「后续」）

- ✅ 场地 4 点标定 + 落点热图
- ✅ 步法覆盖分析（背景建模，实验性）
- ✅ 姿态估计（MediaPipe）击球瞬间快照 + 肘关节角度

## 运行骨架

```bash
pip install -r requirements.txt
uvicorn main:app --port 8100
curl http://127.0.0.1:8100/healthz
```
