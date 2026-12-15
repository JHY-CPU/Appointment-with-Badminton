// 计分规则预设。BWF 于 2026 年通过改革：2027-01-04 起实施 3×15 新计分制。
// 业务代码不硬编码分数规则，一律从预设读取；未来 BWF 调整规则时在此新增预设即可。
export type RulesId = 'BWF_15' | 'BWF_21';

export interface ScoringRules {
  id: RulesId;
  name: string;
  description: string;
  /** 每局制胜分数（先得 N 分且满足净胜分要求则该局结束） */
  pointsPerGame: number;
  /** 获胜需要的局数（三局两胜 = 2） */
  gamesToWin: number;
  /** 平分后是否需净胜 2 分 */
  winByTwo: boolean;
  /** 单局封顶分：双方打到 cap-1 平时，先得下一分者获胜 */
  hardCap: number;
  /** 局内技术间歇提示点：一方（领先方）先到达该分数时进入间歇 */
  intervalAt: number;
  /** 规则生效日期（ISO 日期），null 表示历史规则 */
  effectiveFrom: string | null;
}

export const SCORING_RULES: Record<RulesId, ScoringRules> = {
  // BWF 3×15 新计分制：2027-01-04 起。
  // 每局 15 分，三局两胜；14 平后净胜 2 分；20 平先得 21 分者胜（单局封顶 21）；
  // 一方先到 8 分进入 60 秒局内间歇；局间 120 秒；决胜局先到 8 分交换场地。
  BWF_15: {
    id: 'BWF_15',
    name: '3×15 新计分制',
    description:
      'BWF 2027 年 1 月 4 日起施行：每局 15 分，三局两胜；14 平后需净胜 2 分；20 平时先得第 21 分者胜（单局封顶 21 分）；一方先到 8 分进入局内间歇。',
    pointsPerGame: 15,
    gamesToWin: 2,
    winByTwo: true,
    hardCap: 21,
    intervalAt: 8,
    effectiveFrom: '2027-01-04',
  },
  // BWF 3×21 计分制：2006–2026 施行（2027-01-04 前举办的赛事仍沿用此规则）。
  // 每局 21 分，三局两胜；20 平后净胜 2 分；29 平先得 30 分者胜（单局封顶 30）；
  // 一方先到 11 分进入局内间歇。
  BWF_21: {
    id: 'BWF_21',
    name: '3×21 计分制',
    description:
      'BWF 2006–2026 年施行（2027 年 1 月前沿用）：每局 21 分，三局两胜；20 平后需净胜 2 分；29 平时先得第 30 分者胜（单局封顶 30 分）；一方先到 11 分进入局内间歇。',
    pointsPerGame: 21,
    gamesToWin: 2,
    winByTwo: true,
    hardCap: 30,
    intervalAt: 11,
    effectiveFrom: null,
  },
};

export const DEFAULT_RULES_ID: RulesId = 'BWF_15';

export function getRules(id: string | null | undefined): ScoringRules {
  if (isRulesId(id)) return SCORING_RULES[id];
  return SCORING_RULES[DEFAULT_RULES_ID];
}

export function isRulesId(id: string | null | undefined): id is RulesId {
  // 必须用 hasOwn 而不是 in：'toString'、'constructor' 等原型属性也会让 in 返回 true
  return typeof id === 'string' && Object.hasOwn(SCORING_RULES, id);
}
