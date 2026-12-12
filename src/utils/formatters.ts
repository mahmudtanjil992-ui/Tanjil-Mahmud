import type { Language } from '../types/fundmate';

export const DHAKA_TIMEZONE = 'Asia/Dhaka';

const EN_BD_CURRENCY = new Intl.NumberFormat('en-BD', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const BN_BD_CURRENCY = new Intl.NumberFormat('bn-BD', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const EN_COMPACT_NUM = new Intl.NumberFormat('en-BD', {
  maximumFractionDigits: 0,
});

const BN_COMPACT_NUM = new Intl.NumberFormat('bn-BD', {
  maximumFractionDigits: 0,
});

export function formatBDT(amount: number | string | null | undefined, lang: Language = 'en', showDecimals = true): string {
  const numeric = typeof amount === 'string' ? parseFloat(amount) : Number(amount ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  const sign = safe < 0 ? '-' : '';
  const absVal = Math.abs(safe);

  if (lang === 'bn') {
    const formatted = showDecimals ? BN_BD_CURRENCY.format(absVal) : BN_COMPACT_NUM.format(absVal);
    return `${sign}৳${formatted}`;
  }

  const formatted = showDecimals ? EN_BD_CURRENCY.format(absVal) : EN_COMPACT_NUM.format(absVal);
  return `${sign}৳${formatted}`;
}

export function formatDhakaDate(dateInput: string | Date | null | undefined, lang: Language = 'en'): string {
  if (!dateInput) return '—';
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    timeZone: DHAKA_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatDhakaDateTime(dateInput: string | Date | null | undefined, lang: Language = 'en'): string {
  if (!dateInput) return '—';
  const date = typeof dateInput === 'string' ? new Date(dateInput) : dateInput;
  if (Number.isNaN(date.getTime())) return '—';

  return new Intl.DateTimeFormat(lang === 'bn' ? 'bn-BD' : 'en-GB', {
    timeZone: DHAKA_TIMEZONE,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function getTodayDhakaISO(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function generateInviteCode(prefix = 'FM'): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i += 1) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${code}`;
}

export function maskAccountNumber(input: string): string {
  const clean = input.replace(/\s+/g, '');
  if (clean.length <= 4) return clean;
  return `•••• ${clean.slice(-4)}`;
}

export function isUuid(input: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input.trim());
}
