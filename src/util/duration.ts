const UNIT_MS: Record<string, number> = {
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000,
  m: 30 * 24 * 60 * 60 * 1000,
};

/**
 * `7d` / `48h` / `2w` / `3m` 形式の期間をミリ秒に変換する。
 * 単位なしの数値は日として扱う。解釈できなければ null。
 */
export function parseDuration(input: string): number | null {
  const match = /^\s*(\d+)\s*([hdwm]?)\s*$/i.exec(input);
  if (!match) return null;

  const amountText = match[1];
  if (!amountText) return null;

  const amount = Number.parseInt(amountText, 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const unit = (match[2] || "d").toLowerCase();
  const unitMs = UNIT_MS[unit];
  if (unitMs === undefined) return null;

  return amount * unitMs;
}

/** 期間を人間が読める文字列にする。 */
export function formatDuration(ms: number): string {
  const dayMs = UNIT_MS.d!;
  // 日単位で割り切れない場合は時間表記にする (12h を 1d と丸めない)。
  if (ms % dayMs === 0) {
    const days = ms / dayMs;
    if (days >= 30 && days % 30 === 0) return `${days / 30}mo`;
    if (days >= 7 && days % 7 === 0) return `${days / 7}w`;
    if (days >= 1) return `${days}d`;
  }
  return `${Math.round(ms / UNIT_MS.h!)}h`;
}
