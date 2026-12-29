// 读取不可信 JSON 的小工具：类型不符一律当作没有
export type Dict = Record<string, unknown>;
export const HANDLE = /^[A-Za-z0-9_]{1,15}$/;

export const dict = (v: unknown): Dict | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Dict) : null);
export const str = (...vs: unknown[]): string | null => (vs.find((v) => typeof v === 'string') as string | undefined) ?? null;
export const num = (...vs: unknown[]): number | null => (vs.find((v) => typeof v === 'number' && Number.isFinite(v)) as number | undefined) ?? null;
export const bool = (...vs: unknown[]): boolean | null => (vs.find((v) => typeof v === 'boolean') as boolean | undefined) ?? null;
/** 只认字符串形式的数字 ID；数字类型可能已经丢精度，不用 */
export const id = (...vs: unknown[]): string | null => (vs.find((v) => typeof v === 'string' && /^\d{1,25}$/.test(v)) as string | undefined) ?? null;

const EPOCH = 1288834974657n;
/** 2016 年以后注册的账号 ID 也是雪花 ID，能推出注册时间；更早的短 ID 不行 */
export const accountTime = (userId: string): number | null => (userId.length >= 16 ? snowflakeTime(userId) : null);
/** 从推文 ID 推出发布时间 */
export const snowflakeTime = (tweetId: string): number | null => {
  const n = BigInt(tweetId);
  return n > 1n << 32n ? Number((n >> 22n) + EPOCH) : null;
};
