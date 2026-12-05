/** Canonical identity for the temporary Gmail / numeric QQ login policy. */
export function normalizeEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length <= 254 && /^[a-z0-9]+(?:\.[a-z0-9]+)*(?:\+[a-z0-9_.+\-]+)?@gmail\.com$/.test(email))
    return email.split('@')[0]!.split('+')[0]!.replaceAll('.', '') + '@gmail.com';
  if (/^[1-9][0-9]{4,19}@qq\.com$/.test(email)) return email;
  throw new Error('暂时仅支持 Gmail 或数字账号的 QQ 邮箱。');
}
