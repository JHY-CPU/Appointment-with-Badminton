// Next.js 启动钩子（Node 运行时，服务启动时执行一次）
export async function register() {
  // 全站的「今天 / 几点」都按服务器本地时区计算。部署在 UTC 时区的服务器或容器里时，
  // 预约时段、日期分组、学期判断都会差 8 小时。这里统一成北京时间；部署者显式配置了 TZ 则以配置为准。
  // register 在服务开始处理请求之前执行，早于任何日期计算。
  process.env.TZ ||= 'Asia/Shanghai';
}
