# 全站前端改版方向

Mode: Operate

## Direction contract

THESIS: 校园羽毛球生活的清晰工作空间，让赛事、场地和球友各有合适的浏览方式。
OWN-WORLD: 球场绿、米白纸面、清晰的场地几何；中文界面使用本地中文无衬线字体，数字采用等宽数字特性。首页与场馆使用真实羽毛球场地线，其他功能页保持克制。
STORY: 进入校园赛事目录，按状态筛选或转去场馆与约球；登录后管理自己的运动安排，组织者进入管理和记分工具。
FIRST VIEWPORT: 首页显示欢迎语、紧凑的场地横幅、四个常用入口与赛事目录开头。功能页直接呈现标题、任务说明与核心操作。
FORM: 桌面固定侧栏与顶部栏；1024px 以下改为带焦点管理的菜单；正文最大宽1450px，表格只在自身容器内滚动。seed: 2fcae2ffce7b2602。
SIGNATURE: 场地线与一条短暂发球弧线。动效不承担信息传达，支持减少动态效果。
FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## 决策与限制

用户希望摆脱 AI 通用前端模板，指定使用 Taste、UI UX Pro Max、Impeccable 和 Emil 技能。已提供浅色球场绿、深色竞技与自主选择的可选问题，未收到偏好回答后，公开说明采用浅色球场绿。
项目是实际可操作的 Next.js 应用，保留业务流程、鉴权与真实数据；不采用营销网站的一屏一节或静态导出要求。
此次为代码驱动重构，无批准的视觉稿；不需要位图素材，未使用图像生成。
概念分配参考 seed:2fcae2ffce7b2602。信息密度与控件惯例服从 Operate 模式。

## 覆盖

赛事目录、详情、报名名单、赛程、排名、管理、记分、实时比分与分组揭晓；场馆、预约、候补、周期预约、设置与利用率；约球、社区、积分榜、视频复盘、好友聊天、通知、个人主页、学期报告、分享海报、认证、错误与加载状态。
