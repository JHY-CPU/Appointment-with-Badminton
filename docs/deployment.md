# 部署指南（Deployment）

「羽你有约」是单机可部署的校园羽毛球平台：Next.js 主端 + SQLite + 可选 AI 视频分析服务。本文覆盖部署拓扑、环境变量、首次/升级部署、Nginx/HTTPS、AI 服务、备份恢复、监控与故障排查。

- 文档导航：[README.md](../README.md) · [architecture.md](architecture.md) · [web/README.md](../web/README.md) · [ai/README.md](../ai/README.md) · [SECURITY.md](../SECURITY.md) · [CHANGELOG.md](../CHANGELOG.md#migrations)

> 命令以 Linux 单机（Ubuntu 22.04+）为例，Windows 差异在各节标注。域名、路径、密钥均为占位符，请替换为实际值；**不要把真实密钥写入仓库或本文档**。

## 1. 部署拓扑

```
用户浏览器
   │ HTTPS 443
   ▼
Nginx（TLS 终止 / 反向代理 / 覆盖 X-Forwarded-For）
   │ http://127.0.0.1:3100
   ▼
Next.js 16 主端（web/，Node 进程，npm run start）
   ├── SQLite：web/prisma/dev.db
   ├── 媒体目录：web/media/（上传原件、回合片段、集锦、标注视频、私聊图片）
   └── http://127.0.0.1:8100 ──► AI 服务（FastAPI，共享 token 鉴权）
                                      │ 读写同一 MEDIA_DIR
                                      └── PATCH {WEB_BASE_URL}/api/analysis/{taskId}（X-AI-Token 回调）
```

- **推荐单机部署**：SQLite 适合单实例，限流器是进程内内存实现，不要用负载均衡跑多份 web；3100（web）与 8100（AI）只绑回环，公网仅开放 80/443。跨机部署 AI 时需解决共享媒体目录（NFS 等）、双向允许列表（`AI_ALLOWED_HOSTS`）与令牌一致，见 §3.2、§6。

## 2. 前置条件

| 依赖 | 要求 | 说明 |
|---|---|---|
| 操作系统 | Linux（Ubuntu 22.04+ / Debian 12+ 推荐）或 Windows | Windows 用 PowerShell 命令（`copy`、`py -3.11`），`MEDIA_DIR` 建议绝对路径并用引号处理中文/空格；生产可用 NSSM/任务计划注册服务 |
| Node.js / npm | Node ≥ 20.9.0（Next.js 16 `engines` 要求），建议 22/24 LTS；仅用 npm | 仓库在 Node 24 验证；安装用 `npm ci` 锁版本 |
| Python / ffmpeg | Python 3.11；ffmpeg 加入 PATH | 仅 AI 服务需要；ffmpeg 缺失时回合剪辑/集锦/标注视频降级 |
| Nginx | 1.20+ | 生产必备；TLS 可用 certbot 自动续期 |
| 内存 | ≥ 4 GB（SimpleDetector）；TrackNet 建议 ≥ 8 GB | SimpleDetector 实测 26s/720p 峰值约 0.7 GB；TrackNet 峰值可达约 6.7 GB |
| 磁盘 | 建议 ≥ 50 GB 并持续监控 | 单个视频上限 200 MB，产物另计；**媒体无自动清理** |
| 端口 | 对外 80/443；回环 3100/8100 | 防火墙只放行 80/443，禁止直接暴露 3100/8100 |

## 3. 环境变量

模板见 `web/.env.example`、`ai/.env.example`；复制为 `.env` 后填写，纳入 `.gitignore`，权限 `600`。

### 3.1 web/（Next.js 主端）

| 变量 | 必填 | 默认值 | 说明 | 示例 |
|---|---|---|---|---|
| `DATABASE_URL` | ✅ | `file:./dev.db` | Prisma SQLite 连接串；相对路径基于 `web/prisma/`，即默认数据库文件 `web/prisma/dev.db` | `file:./dev.db` |
| `SESSION_SECRET` | ✅（生产） | 无；生产未配置时鉴权相关请求报错（fail-fast，不静默回退弱密钥） | 会话 JWT（HS256）签名密钥，随机 ≥32 字节；更换后所有旧登录失效 | `<openssl rand -hex 32>` |
| `AI_SERVICE_URL` | 启用 AI 时 | `http://127.0.0.1:8100` | AI 服务地址；主机必须在允许列表内（默认仅回环） | `http://127.0.0.1:8100` |
| `AI_TOKEN` | 启用 AI 时 | 空 | web↔AI 共享令牌，两侧 `.env` 必须完全一致 | `<openssl rand -hex 32>` |
| `WEB_BASE_URL` | 建议 | `http://127.0.0.1:3100` | 对外访问地址；用于 AI 回调、OG/sitemap、Cookie `Secure` 推断 | `https://badminton.example.edu` |
| `MEDIA_DIR` | 建议 | `<web 工作目录>/media` | 媒体根目录；必须与 `ai/.env` 指向同一目录 | `/srv/yuni/web/media` |
| `COOKIE_SECURE` | 可选 | 由 `WEB_BASE_URL` 是否 https 推断，生产兜底 `true` | 会话 Cookie 的 `Secure` 属性 | HTTPS 用 `true`；纯 HTTP 内网用 `false` |
| `RECURRING_MAX_DAYS` | 可选 | `182` | 周期预约可申请窗口（天），有效范围 7–366 | `182` |
| `AI_ALLOWED_HOSTS` | 可选 | 空 | 跨机部署时允许的 AI 服务主机（逗号分隔；默认仅 127.0.0.1/localhost/::1） | `192.168.1.20` |
| `ADMIN_EMAIL` / `ADMIN_PASSWORD` | 仅初始化 | 空 | 仅供 `npm run seed`（非 demo）创建管理员；密码 ≥8 位；不参与运行时 | `ops@example.edu` / `<强口令>` |

### 3.2 ai/（FastAPI 分析服务）

`ai/.env` 由 `main.py` 内置解析器自动加载（不依赖 python-dotenv），已存在的进程环境变量优先。

| 变量 | 必填 | 默认值 | 说明 | 示例 |
|---|---|---|---|---|
| `AI_TOKEN` | ✅ | 无；缺失 fail-fast 拒绝启动 | 与 `web/.env` 的 `AI_TOKEN` 完全一致 | `<openssl rand -hex 32>` |
| `MEDIA_DIR` | ✅ | `../web/media`（相对 `ai/`） | 必须与 web 指向同一目录；相对路径基于 `ai/` 目录解析 | `../web/media` |
| `WEB_BASE_URL` | ✅ | `http://127.0.0.1:3100` | 任务结果回调基址；HTTPS 生产填公网域名时须把该域名加入 `AI_ALLOWED_HOSTS` | `https://badminton.example.edu` |
| `AI_ALLOWED_HOSTS` | 可选 | 空 | 允许回调的主机/域名，逗号分隔；默认仅 127.0.0.1/localhost/::1 | `badminton.example.edu` |
| `AI_ENABLE_DOCS` | 可选 | `false` | 是否开启 `/docs`、`/redoc`；生产保持 `false` | `false` |
| `AI_DETECTOR` | 可选 | `simple` | 追踪器：`simple`（SimpleDetector）或 `tracknet`（需 vendor/权重） | `simple` |
| `AI_ENABLE_TRACKNET` | 可选 | `false` | 兼容开关：`true` 等价于 `AI_DETECTOR=tracknet` | `false` |
| `AI_MAX_VIDEO_SECONDS` | 可选 | `600` | 单视频时长上限（秒），超限返回 400 | `600` |
| `AI_MAX_CONCURRENT_JOBS` | 可选 | `1` | `/analyze` 与 `/calibrate` 全局并发上限（1–8），超限返回 429 | `1` |
| `AI_MAX_WIDTH` | 可选 | `1920` | SimpleDetector 处理帧宽上限（320–3840），超宽降采样，轨迹坐标仍还原到原分辨率 | `1920` |
| `AI_ENABLE_ANNOTATED_VIDEO` | 可选 | `true` | 生成带轨迹/击球类型标注的 H.264 视频；失败自动降级，不影响任务完成 | `true` |

## 4. 首次部署（Web 主端）

```bash
# 1) 运行用户与代码（示例路径 /srv/yuni）
sudo useradd --system --create-home --home-dir /srv/yuni --shell /bin/bash yuni
sudo -u yuni git clone "<repo-url>" /srv/yuni && cd /srv/yuni
# 2) 安装依赖（可复现）
cd web && npm ci
# 3) 配置环境变量（不要提交 .env）
cp .env.example .env
# 编辑 .env：至少 DATABASE_URL、SESSION_SECRET、WEB_BASE_URL、MEDIA_DIR、AI_TOKEN、COOKIE_SECURE
chmod 600 .env && mkdir -p media
# 4) 数据库：生成客户端并只应用已有迁移（生产禁止 migrate dev）
npx prisma generate
npx prisma migrate deploy
npx prisma migrate status   # 应为 11 个迁移全部 applied、无 pending
# 5) 初始化生产管理员（不创建演示数据；ADMIN_EMAIL 必须显式设置）
ADMIN_EMAIL='ops@example.edu' ADMIN_PASSWORD='<至少8位强口令>' npm run seed
# 未设置 ADMIN_PASSWORD 时会生成一次性随机口令并只打印一次，请立即保存并登录 /account/password 修改
# 6) 构建并启动（生产用 3100，且只绑回环）
npm run build
npm run start -- -H 127.0.0.1 -p 3100
```

> ⚠️ **生产禁止**执行 `npm run seed -- --demo`，也禁止把本地 `web/prisma/dev.db` 拷贝到生产：demo 库含公开口令账号（`admin@demo.cn/admin123`、演示选手 `player*/player123`）与演示业务数据，等于公开管理员权限。误用后须停服 → 删除库文件及 `-journal` → `npx prisma migrate deploy` → 非 demo `npm run seed` → 清理 `web/media` 中演示媒体引用。管理员只能由 seed 按 `ADMIN_EMAIL` 初始化，注册一律为普通用户；首次登录后立即改密。

systemd 托管示例（`/etc/systemd/system/yuni-web.service`）：

```ini
[Service]
Type=simple
User=yuni
WorkingDirectory=/srv/yuni/web
ExecStart=/usr/bin/npm run start -- -H 127.0.0.1 -p 3100
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

`sudo systemctl daemon-reload && sudo systemctl enable --now yuni-web`（`ExecStart` 里的 npm 路径按实际安装位置调整，`which npm` 可查）。Next.js 启动时会自行加载 `web/.env`，不要用 systemd `EnvironmentFile` 再覆盖（`.env` 行内注释会被 systemd 当成值的一部分）。

## 5. Nginx 与 HTTPS

`/etc/nginx/sites-available/yuni.conf`（证书可用 `certbot --nginx -d badminton.example.edu` 生成/续期）：

```nginx
server {
    listen 80;
    server_name badminton.example.edu;
    return 301 https://$host$request_uri;
}
server {
    listen 443 ssl http2;
    server_name badminton.example.edu;
    ssl_certificate     /etc/letsencrypt/live/badminton.example.edu/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/badminton.example.edu/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    server_tokens off;

    client_max_body_size 210m;   # 关键：视频上限 200MB + multipart 余量，否则上传 413
    client_body_timeout 300s;

    location / {
        proxy_pass http://127.0.0.1:3100;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        # 关键：覆盖式写入。限流按 X-Forwarded-For 首段取客户端 IP；用
        # $proxy_add_x_forwarded_for 会保留客户端伪造值，可绕过登录/注册限流。
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_read_timeout 300s;
        proxy_send_timeout 300s;
        proxy_buffering off;   # 视频/媒体流更顺滑
    }
    location /media/ { deny all; }   # 媒体统一走 /api/media/**（登录 + 归属鉴权）
}
```

- HTTPS：`WEB_BASE_URL=https://badminton.example.edu`、`COOKIE_SECURE=true`；同时把该域名加入 `ai/.env` 的 `AI_ALLOWED_HOSTS`。
- 纯 HTTP 内网：`COOKIE_SECURE=false`（否则浏览器不会在 HTTP 下回传 Secure Cookie，表现为登录后立刻失效），并只允许可信网段访问。
- 修改后 `sudo nginx -t && sudo systemctl reload nginx`；certbot timer 负责续期。

## 6. AI 服务部署（可选，启用视频分析时需要）

```bash
# Linux
cd /srv/yuni/ai
python3.11 -m venv .venv
.venv/bin/pip install -r requirements.txt
cp .env.example .env   # 编辑：AI_TOKEN 与 web 完全一致、MEDIA_DIR=../web/media、WEB_BASE_URL
chmod 600 .env
sudo apt install ffmpeg
.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8100
```

```powershell
# Windows
cd ai
py -3.11 -m pip install -r requirements.txt
copy .env.example .env
py -3.11 -m uvicorn main:app --port 8100
```

- uvicorn 默认只监听 127.0.0.1；**不要**改成 `--host 0.0.0.0`，也不要加 `--workers`（并发计数与任务状态在进程内存中，多 worker 会让并发上限失效）。
- 首次启动提示未配置 `AI_TOKEN` 属预期 fail-fast；填好 `.env` 后重启。验证：`curl -s http://127.0.0.1:8100/healthz` 应返回 `activeJobs/maxConcurrentJobs/defaultDetector/maxVideoSeconds`。
- 可选 TrackNetV3（GPU 精准追踪）：按 [ai/README.md](../ai/README.md) 克隆 `vendor/TrackNetV3`、权重放到 `ai/models/tracknetv3.pth`、安装对应 CUDA 的 torch 并设 `AI_DETECTOR=tracknet`；失败自动回退 SimpleDetector。
- systemd 托管：`WorkingDirectory=/srv/yuni/ai`，`ExecStart=/srv/yuni/ai/.venv/bin/python -m uvicorn main:app --host 127.0.0.1 --port 8100`，`Restart=always`。
- 跨机部署：web 侧设 `AI_SERVICE_URL=http://<ai-ip>:8100` 并把 `<ai-ip>` 加入 web 的 `AI_ALLOWED_HOSTS`；ai 侧把 web 主机加入 `AI_ALLOWED_HOSTS`；`MEDIA_DIR` 通过共享存储指向同一目录，防火墙只允许 web 主机访问 8100。

## 7. 升级部署

原则：**先备份 → 只 `migrate deploy` → 停机窗口内完成**（SQLite 单写，升级期间避免业务写入）。

```bash
cd /srv/yuni
# 0) 备份数据库 + 媒体（见 §8）
sudo systemctl stop yuni-web
git fetch --tags && git checkout "<tag 或 commit>"   # 或 git pull --ff-only
cd web
npm ci
npx prisma generate
npx prisma migrate deploy          # 只应用迁移；已有库禁止 migrate dev
npx prisma migrate status
npm run build
sudo systemctl start yuni-web

# ai/ 有改动或 ai/.env 有变更时
cd ../ai && .venv/bin/pip install -r requirements.txt
sudo systemctl restart yuni-ai
```

- 升级后验证：主页 200、登录、预约、上传一个小视频（AI 在线时任务能到 DONE）、查看 systemd/Nginx 错误日志。
- 回滚代码：`git checkout <上一个 tag>` → `npm ci` → `npm run build` → 重启；**数据库回滚只能靠备份恢复**（迁移单向、已应用迁移禁止修改）。
- 不要对生产/已有数据库执行 `npx prisma migrate dev` 或 `prisma db push`：前者可能提示重置数据，后者不生成迁移历史。

## 8. 备份与恢复

需要备份的资产：SQLite 数据库 `web/prisma/dev.db`、媒体目录 `web/media/`、两侧 `.env`（含密钥，加密保存）、可选的 TrackNet 权重。仓库**没有现成备份脚本**，以下为最小可用方案（需安装 `sqlite3` 命令行：`sudo apt install sqlite3`）。

```bash
#!/usr/bin/env bash
# 保存为 /usr/local/bin/yuni-backup.sh，chmod 700，属主 yuni
set -euo pipefail
BK=/var/backups/yuni; STAMP=$(date +%F)
install -d -m 700 "$BK"
sqlite3 /srv/yuni/web/prisma/dev.db ".backup '$BK/dev-$STAMP.db'"   # 一致性备份，避免直接 cp 写入中的库
tar -czf "$BK/media-$STAMP.tar.gz" -C /srv/yuni/web media
tar -czf "$BK/env-$STAMP.tar.gz" -C /srv/yuni web/.env ai/.env
chmod 600 "$BK"/*
find "$BK" -type f -mtime +14 -delete          # 保留 14 天，按需调整
# 建议再加异地同步（示例）：rsync -a /var/backups/yuni/ backup-host:/backup/yuni/
# crontab -e（yuni 用户）：0 3 * * * /usr/local/bin/yuni-backup.sh >> /var/log/yuni-backup.log 2>&1
```

恢复步骤：

```bash
sudo systemctl stop yuni-web yuni-ai
cp /var/backups/yuni/dev-2026-12-04.db /srv/yuni/web/prisma/dev.db
chown yuni:yuni /srv/yuni/web/prisma/dev.db
rm -f /srv/yuni/web/prisma/dev.db-journal        # 清理残留日志，避免回放半写事务
tar -xzf /var/backups/yuni/media-2026-12-04.tar.gz -C /srv/yuni/web
sqlite3 /srv/yuni/web/prisma/dev.db 'PRAGMA quick_check;'   # 应返回 ok
sudo systemctl start yuni-ai yuni-web
```

- 演练：每季度把备份恢复到测试实例，验证登录、列表、视频播放与一次上传分析；只有演练成功的备份才算有效备份。
- 参考目标：RPO ≤ 24 小时、RTO ≈ 30 分钟；媒体体积大时用 rsync 增量替代整包 tar。备份含学生个人信息，必须加密并限制访问（`chmod 600`、异地传输走 SSH）。

## 9. 监控与日志

现状：**无内置监控/告警、无审计日志**。最小可用做法：

| 检查项 | 方法 | 建议动作 |
|---|---|---|
| web 存活 | `curl -fsS -m 5 http://127.0.0.1:3100/ >/dev/null` | 失败告警（Uptime Kuma / healthchecks.io / cron + mail） |
| AI 存活 | `curl -fsS -m 5 http://127.0.0.1:8100/healthz` | 失败告警；`activeJobs` 长期不降说明任务卡住 |
| 磁盘 | `df -h /srv`、`du -sh /srv/yuni/web/media` | 使用率 >80% 告警；媒体无自动清理，需人工规划 |
| 数据库完整性 | `sqlite3 web/prisma/dev.db 'PRAGMA quick_check;'` | 每周执行；非 ok 立即从备份恢复 |
| 应用/网关错误 | `journalctl -u yuni-web -p err --since -1h`、`journalctl -u yuni-ai -p err --since -1h`、Nginx 5xx 比例 | 关注 Prisma 错误、回调失败、OOM |

- 日志：`journalctl -u yuni-web -f` 跟踪应用；Nginx 日志交给 logrotate；AI 服务的 `[callback]`、`[warn]` 行是排查回调/回退问题的关键；建议保留 14–30 天，且不记录明文 token/口令。无审计日志意味着删除、改分、审批等敏感操作无法追溯，重要操作需人工留痕（见 §12）。

## 10. 故障排查

| 症状 | 常见原因 | 处理 |
|---|---|---|
| 登录后立刻变未登录 / 401 | HTTPS 站点误设 `COOKIE_SECURE=false`，或 HTTP 站点设了 `true`；`WEB_BASE_URL` 与协议不符；`SESSION_SECRET` 更换；改密/「退出所有设备」使 `sessionVersion` +1 属正常吊销 | 按实际协议设置 `COOKIE_SECURE` 与 `WEB_BASE_URL`；确认多实例共用同一 `.env`；改密后用新会话重登 |
| 上传视频 413 | Nginx 默认 `client_max_body_size 1m` | 设为 `210m` 并 reload；超过 200MB 的文件 web 端也会拒绝，需先压缩 |
| 视频上传后任务一直 `QUEUED` | AI 服务未启动/不健康；`AI_TOKEN` 不一致；AI 返回 429（已有任务在跑）；派发时 AI 返回 400（时长超限） | 查 `curl 127.0.0.1:8100/healthz`、AI 日志与页面错误；等并发释放后在分析页点重试派发 |
| AI 回调 401 / 任务进度不动 | `web/.env` 与 `ai/.env` 的 `AI_TOKEN` 不一致（含多余空格/引号）；一侧改后未重启 | 统一 token 后**同时重启** web 与 AI；查 AI 日志 `[callback] HTTP 401` |
| AI 回调失败（AI 日志 `[callback] ...`） | 系统/企业代理拦截 127.0.0.1 回调；`WEB_BASE_URL` 域名不在 `AI_ALLOWED_HOSTS`；AI 无法访问该地址 | 设 `NO_PROXY=127.0.0.1,localhost`（Windows 环境变量）或关闭系统代理；把回调域名加入 `AI_ALLOWED_HOSTS` |
| 数据库 `database is locked`（SQLITE_BUSY） | SQLite 单写：多进程/多实例写入、长事务、备份时直接 `cp` 库文件 | 保证 web 只有一个实例；重试操作；备份用 `sqlite3 .backup`；升级/恢复期间停服务 |
| Prisma 迁移失败（P3005/P3018/表不存在） | 数据库非空但没有迁移历史（如 `db push`/手工建库）；迁移中断留下失败记录；未执行迁移就启动（`sessionVersion` 等列缺失） | 先从备份恢复，`npx prisma migrate status` 查看状态；失败迁移用 `prisma migrate resolve --rolled-back <name>` 后重试；**不要**手改已应用迁移；必要时新建空库重新 `migrate deploy` |
| 媒体 404 | `MEDIA_DIR` 两侧不一致（AI 把产物写到 `ai/media`）；文件被删；相对路径基于错误工作目录解析 | 两侧都显式配置同一绝对路径（推荐 ai 侧 `../web/media`），重启后重新分析验证；`ls` 检查产物 |
| 端口被占用 `EADDRINUSE` | 旧进程未退出/已有服务占用 3100 或 8100 | `ss -ltnp \| grep 3100`（Windows：`netstat -ano \| findstr :3100`）后结束旧进程；改端口需同步 Nginx/`AI_SERVICE_URL` |
| AI 返回 429「服务繁忙」 | `AI_MAX_CONCURRENT_JOBS=1`，已有分析/标定在跑 | 等待完成；内存充足时可调大并发（每任务内存代价高） |
| 分析被拒 400 | 视频超过 `AI_MAX_VIDEO_SECONDS`（默认 600s）或格式不支持 | 裁剪视频；如确需长视频，调大上限并评估内存 |
| 没有集锦 / 没有标注视频 | 未装 ffmpeg；`AI_ENABLE_ANNOTATED_VIDEO=false`；转码失败自动降级（任务仍 DONE） | `ffmpeg -version` 安装并加入 PATH；查 AI 日志 `[annotate]`；仍要产物则重新分析 |
| 内存不足 / 进程被杀（OOM） | TrackNetV3 峰值可达数 GB；高分辨率长视频；并发过高 | 用默认 SimpleDetector；降低 `AI_MAX_WIDTH`；保持并发 1；加内存或限制并发 |
| 磁盘写满 | 媒体只增不减；备份与本机同盘 | 扩容/迁移媒体与备份；清理前先核对数据库引用，**不要**直接删库或整目录 |

## 11. 安全检查清单

- [ ] 未使用 demo 数据库、未执行 `seed --demo`；管理员由 `ADMIN_EMAIL` 初始化并已改密
- [ ] `SESSION_SECRET`、`AI_TOKEN` 为随机值且互不相同，仅存在于 `600` 权限的 `.env`，未入 git
- [ ] HTTPS + `COOKIE_SECURE=true` + `WEB_BASE_URL=https://…`；纯 HTTP 内网已 `COOKIE_SECURE=false` 且有网络隔离
- [ ] web 绑定 127.0.0.1:3100、AI 绑定 127.0.0.1:8100；防火墙只开放 80/443
- [ ] Nginx 已设置 `client_max_body_size 210m`、覆盖式 `X-Forwarded-For`、`server_tokens off`
- [ ] `AI_ENABLE_DOCS=false`；`/docs`、`/redoc` 不对外开放
- [ ] `.env`、数据库、备份、媒体目录权限最小化（`chmod 600`/`700`），备份加密且异地
- [ ] 已配置每日备份并完成一次恢复演练
- [ ] 已配置最小监控/告警（web、AI、磁盘、备份）与日志保留
- [ ] 依赖与系统定期更新；了解 `npm audit` 的已知漏洞（见 [SECURITY.md](../SECURITY.md)），不盲目 `--force`
- [ ] 敏感操作（改分、删除、审批）有人工留痕流程（当前无审计日志）

## 12. 已知限制与相关文档

- 无 CI/CD、无 Docker 编排、无指标监控/告警系统、无审计日志；SQLite 单实例、限流为进程内内存（多实例会失效），不建议水平扩展。`npm audit` 当前报告 7 个已知漏洞且上游暂无补丁；媒体无自动清理策略，需人工/外部脚本按容量规划处理。
- 11 个迁移与关键约束见 [architecture.md](architecture.md) 与 [CHANGELOG.md](../CHANGELOG.md#migrations)；接口见 [api.md](api.md)；使用说明见 [admin-guide.md](admin-guide.md)、[user-guide.md](user-guide.md)。
- 漏洞报告与安全模型：[SECURITY.md](../SECURITY.md)；贡献流程：[CONTRIBUTING.md](../CONTRIBUTING.md)。
