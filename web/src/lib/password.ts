// 密码长度校验
// bcrypt 只处理前 72 字节（UTF-8），超出部分会被静默截断：用户以为设了更长的密码，
// 实际只有前 72 字节有效。所以必须按字节数而不是字符数来限制——一个汉字占 3 字节，
// 30 个汉字的密码「字符数」没超限，但后面 6 个字不起任何作用。
export const PASSWORD_MIN_CHARS = 8;
export const PASSWORD_MAX_BYTES = 72;

/** 密码不符合要求时返回错误提示，合法返回 null */
export function passwordPolicyError(password: string): string | null {
  if (password.length < PASSWORD_MIN_CHARS || Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_BYTES) {
    return '密码至少 8 位，且不超过 72 字节（一个汉字占 3 字节）';
  }
  return null;
}
