---
name: "羽你有约"
description: "校园羽毛球的清晰工作空间"
colors:
  ink: "#f5f6f2"
  panel: "#ffffff"
  panel-2: "#edf2ec"
  edge: "#dce4dc"
  volt: "#17694c"
  volt-ink: "#ffffff"
  flash: "#27708b"
  heat: "#c64735"
  content: "#213a30"
  subtle: "#4b6056"
  muted: "#65756c"
  surface-muted: "#f0f3ed"
  surface-soft: "#f6f8f3"
  on-brand: "#ffffff"
  amber-300: "#8b5a12"
  amber-400: "#c28a25"
  green-400: "#17694c"
typography:
  headline:
    fontFamily: 'PingFang SC, Microsoft YaHei, Noto Sans SC, system-ui, sans-serif'
    fontSize: "clamp(25px, 2.5vw, 34px)"
    fontWeight: 700
    lineHeight: 1.35
    letterSpacing: "-0.035em"
  section:
    fontFamily: 'PingFang SC, Microsoft YaHei, Noto Sans SC, system-ui, sans-serif'
    fontSize: "19px"
    fontWeight: 700
    letterSpacing: "-0.025em"
  body:
    fontFamily: 'PingFang SC, Microsoft YaHei, Noto Sans SC, system-ui, sans-serif'
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: 'PingFang SC, Microsoft YaHei, Noto Sans SC, system-ui, sans-serif'
    fontSize: "13px"
    fontWeight: 600
  meta:
    fontFamily: 'PingFang SC, Microsoft YaHei, Noto Sans SC, system-ui, sans-serif'
    fontSize: "12px"
  button:
    fontFamily: 'PingFang SC, Microsoft YaHei, Noto Sans SC, system-ui, sans-serif'
    fontSize: "13px"
    fontWeight: 650
    lineHeight: 1.4
rounded:
  badge: "5px"
  control: "7px"
  nav: "8px"
  card: "12px"
  modal: "16px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
  panel: "24px"
components:
  button-primary:
    backgroundColor: "{colors.volt}"
    textColor: "{colors.on-brand}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-flash:
    backgroundColor: "{colors.flash}"
    textColor: "{colors.on-brand}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-outline:
    backgroundColor: "{colors.panel}"
    textColor: "#385844"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-ghost:
    textColor: "{colors.subtle}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-danger:
    backgroundColor: "{colors.heat}"
    textColor: "{colors.on-brand}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  button-warning:
    backgroundColor: "rgba(194, 138, 37, 0.15)"
    textColor: "{colors.amber-300}"
    typography: "{typography.button}"
    rounded: "{rounded.control}"
    padding: "10px 18px"
  input:
    backgroundColor: "#fcfdfb"
    textColor: "{colors.content}"
    rounded: "{rounded.control}"
    padding: "10px 13px"
    width: "100%"
  nav-active:
    backgroundColor: "#e9f0df"
    textColor: "#1b573a"
    rounded: "{rounded.nav}"
    padding: "10px 16px"
  badge-green:
    backgroundColor: "rgba(23, 105, 76, 0.15)"
    textColor: "{colors.volt}"
    rounded: "{rounded.badge}"
    padding: "4px 9px"
  card:
    backgroundColor: "{colors.panel}"
    textColor: "{colors.content}"
    rounded: "{rounded.card}"
    padding: "{spacing.panel}"
---

# Design System: 羽你有约

## Overview

**Creative North Star: "校园球场工作空间"**

以球场绿、米白纸面和清晰场地线建立识别度。颜色和几何来自羽毛球场，页面结构由预约、比赛、交流和复盘的实际任务决定。

这是供用户持续操作的界面：中文使用本机无衬线字体，数字对齐，列表与表格保留信息密度。品牌表达集中在色彩、球场几何和短暂发球弧线，常用控件保持熟悉。

**Key Characteristics:**

- 球场绿主操作，纸白与淡绿承载内容。
- 中文界面与等宽数字特性共用本机字体。
- 同一控件系统，按任务使用目录、表格、记分面板或消息区域。
- 触控、键盘和减少动态效果偏好均属于基础体验。

## Colors

灰白底色略带绿色，深绿承担主要操作；蓝、红、琥珀分别服务辅助信息、风险和提醒。上方令牌沿用代码名称；例如 `ink` 在当前浅色界面中实际表示页面背景。

### Primary

球场绿（`volt`）用于主按钮、选择与正向状态；`volt-ink` 和 `on-brand` 是品牌色上的文字。`green-400` 是现有兼容别名，不新增另一套绿色。

### Secondary

复盘蓝（`flash`）用于辅助链接、数据及记分另一方；提醒琥珀（`amber-300` / `amber-400`）分别承担深色文字与淡色提醒底。`heat` 服务失败、风险和危险操作。

### Neutral

纸白背景（`ink`）、纯白面板（`panel`）、淡绿面（`panel-2`、`surface-muted`、`surface-soft`）划分工作区。正文、次级文字、辅助文字分别使用 `content`、`subtle`、`muted`，边界使用 `edge`。

**The Action Color Rule.** 球场绿用于主要操作、当前选择与正向状态；蓝色区分次要数据或记分另一方，红色表示风险与失败。状态同时提供文字。

## Typography

本机中文无衬线字体贯穿导航、正文和标题，依次使用苹方、微软雅黑、Noto Sans SC和系统字体。标题通过字号与字重建立层级；不另设装饰性拉丁展示字体。

页面标题采用上方 `headline` 范围；通用区块标题为 `section`，正文为 `body`，字段标签和辅助信息分别为 `label` 与 `meta`。部分任务标题使用固定字号：常规页面（30px）、手机（26px），区块标题在手机缩至（17px）。首页横幅标题单独随布局缩放，不成为所有功能页的标题模板。

表单文字在小于480px时放大至（16px），避免手机输入时意外缩放。中文标题允许平衡换行，长内容可断行。

**The Numeric Alignment Rule.** 比分、日期、人数、胜率和表格数字使用等宽数字特性，不为营造技术感改用等宽字体。

## Layout

桌面采用固定侧栏与顶部栏。侧栏宽（232px），1280px以下为（205px），1024px以下切换到手机菜单。顶部栏高（78px），平板（70px），480px以下（66px）。主内容最大宽（1450px）；桌面水平内边距（42px），1280px以下（28px），1024px以下（23px），480px以下（16px）。

内容使用紧凑组内间距与较大的区块间隔。普通面板内边距（24px），手机（20px）。移动布局先保留核心任务，再折叠次要信息；宽表格和标签在自身容器滚动，整页保持在视口内。

导航、表单和小按钮的主要触控目标至少（44px）。记分面板在手机上使用紧凑场次选择器，保持加分操作靠前；聊天消息区域单独滚动。

## Elevation & Depth

主要内容面板以浅底色和细边框区分。弹窗使用柔和的偏移阴影（`0 24px 80px #16372433`）；手机菜单使用方向性阴影（`-15px 15px 45px #1d342222`）。输入框的细环用于焦点反馈，不表示悬浮高度。

**The Flat Surface Rule.** 静止内容面板以边框和底色分层；明显的柔和阴影只服务弹窗与浮层。

## Shapes

控件保持轻微圆角，内容面板使用更柔和的中等圆角，弹窗圆角更大。圆形仅用于头像或小状态点。球场线、发球路径和羽毛球标志使用清晰的SVG几何；操作图标使用统一线宽（1.65px）的SVG图标，路径来源与许可见图标组件。

## Components

### Buttons

主按钮使用球场绿，描边按钮承担次级动作，幽灵按钮服务低优先级动作；蓝色、红色和琥珀变体分别保留对应语义。默认内边距见令牌；小按钮（8px 13px）仍保持44px高度，大按钮高度至少48px。悬停改变底色或边框，按下轻微缩小；键盘焦点有清楚外环，禁用同时限制操作。

### Fields

字段使用浅白底、细边框、固定标签和可选提示。高度至少44px，textarea允许纵向调整。焦点通过边框和细环反馈；错误保留文字说明及重新操作入口。

### Navigation and tabs

当前导航项使用淡绿色底、深绿文字和字重强调。手机菜单管理焦点、锁定背景滚动，并支持Escape关闭和焦点归还。任务标签可以独立横向滚动，当前项始终有文字和底色反馈。

### Cards, lists and states

卡片只在信息确实组成一个单元时使用。赛事日期目录、讨论列表、预约时段表、排名表格及消息列表保留各自结构。徽章用简短文字表达状态，空状态说明当前情况及恢复路径；不以空图形代替任务说明。

### Dialogs and motion

弹窗用于预约确认、分享等需要聚焦的任务；提供标题、关闭按钮、焦点约束、Escape和关闭后的焦点归还。控件过渡通常（160ms），弹窗进入（190ms），手机菜单进入（180ms）。发球弧线只播放一次（1000ms），加载骨架的循环只表示等待。所有动画和按压变化响应减少动态效果偏好。

## Do's and Don'ts

### Do

- 复用已有颜色、按钮和表单字段，保留清楚的动作名称与状态文字。
- 按任务组织信息：赛事用日期目录，预约用时段表，比赛用比分与操作，聊天用独立消息区。
- 在小屏上让操作和正文换行，宽表格在自身容器滚动。
- 保留键盘焦点、触控尺寸、错误恢复入口和减少动态效果支持。

### Don't

- 不要编造参赛人数、成绩、场地照片或统计数据来填充页面。
- 不要把场地几何扩展为每页的装饰背景，或让动效阻挡日常操作。
- 不要将当前页面的特殊构图强制套用到全站。
- 不要用emoji替代导航和操作图标；聊天内容与真实成就记录中的emoji保留其内容意义。

