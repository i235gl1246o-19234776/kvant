export const fmt2 = (value: number): string => value.toFixed(2);

export const fmtSigned = (value: number, digits = 2): string => {
  const rounded = Number(value.toFixed(digits));
  if (rounded === 0) return (0).toFixed(digits);
  return `${rounded > 0 ? '+' : '−'}${Math.abs(rounded).toFixed(digits)}`;
};

export const fmtSignedPct = (value: number, digits = 2): string =>
  `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}%`;

export const fmtMoneySigned = (value: number, digits = 2): string =>
  `${value >= 0 ? '+' : '−'}$${Math.abs(value).toFixed(digits)}`;

export const fmtMoney = (value: number, digits = 2): string =>
  `$${value.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })}`;

export const fmtSignedBps = (value: number, digits = 2): string =>
  `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}`;

export const fmtInt = (value: number): string => Math.round(value).toLocaleString('en-US');

export const fmtCompact = (value: number): string => {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(2)}M`;
  if (abs >= 10_000) return `${(value / 1000).toFixed(1)}K`;
  if (abs >= 1000) return `${(value / 1000).toFixed(2)}K`;
  return `${Math.round(value)}`;
};

/** Simulated session clock. Pure arithmetic avoids local-time surprises across machines. */
export const fmtTime = (timeSec: number, withSeconds = true): string => {
  const whole = Math.floor(timeSec);
  const day = 24 * 3600;
  const wrapped = ((whole % day) + day) % day;
  const hh = Math.floor(wrapped / 3600);
  const mm = Math.floor((wrapped % 3600) / 60);
  const ss = Math.floor(wrapped % 60);
  const base = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  return withSeconds ? `${base}:${String(ss).padStart(2, '0')}` : base;
};

export const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));
