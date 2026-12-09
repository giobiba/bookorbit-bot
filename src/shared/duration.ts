// Durations written the way people type them: "90m", "1h", "1h30m", "2d". Used for UNDO_WINDOW (#15)
// and, later, the per-server Undo setting.

const UNIT_MS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;
type Unit = keyof typeof UNIT_MS;

const DURATION = /^(?:\d+[mhd])+$/;
const PART = /(\d+)([mhd])/g;

/** Parses "1h30m" into milliseconds. Returns undefined for anything else, including "0m". */
export function parseDuration(text: string): number | undefined {
  // Spaces may separate parts ("1h 30m"), never split a number ("1 0m").
  const compact = text
    .trim()
    .toLowerCase()
    .replace(/(?<=[mhd])\s+(?=\d)/g, '');
  if (!DURATION.test(compact)) return undefined;
  let total = 0;
  for (const [, amount, unit] of compact.matchAll(PART)) {
    total += Number(amount) * UNIT_MS[unit as Unit];
  }
  return total > 0 && Number.isSafeInteger(total) ? total : undefined;
}

/** Formats milliseconds as the shortest duration string, such as "1h30m". Rounds down to the minute. */
export function formatDuration(ms: number): string {
  let rest = Math.floor(ms / UNIT_MS.m) * UNIT_MS.m;
  if (rest <= 0) return '0m';
  let out = '';
  for (const unit of ['d', 'h', 'm'] as const) {
    const amount = Math.floor(rest / UNIT_MS[unit]);
    if (amount > 0) out += `${amount}${unit}`;
    rest -= amount * UNIT_MS[unit];
  }
  return out;
}
