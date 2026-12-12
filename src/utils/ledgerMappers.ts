import type { LoanDirection } from '../types/fundmate';
import { DHAKA_TIMEZONE } from './formatters';

export interface ParsedCombinedDescription {
  category: string;
  referenceNo: string | null;
  businessTag: string | null;
  displayDesc: string;
}

/**
 * Parses serialized descriptions like:
 * - "Monthly Contribution — [Dhaka Agro] — April deposit — Ref: TRX123"
 * - "Retail — Wholesale supply"
 * without duplicating the extracted category or reference number into `displayDesc`.
 */
export function parseCombinedDescription(
  rawDesc: unknown,
  explicitCategory?: unknown,
  explicitRef?: unknown
): ParsedCombinedDescription {
  const descText = typeof rawDesc === 'string' ? rawDesc.trim() : '';
  const parts = descText ? descText.split(' — ').map((p) => p.trim()).filter(Boolean) : [];
  const hasExplicitCategory = typeof explicitCategory === 'string' && explicitCategory.trim().length > 0;
  let category = hasExplicitCategory ? String(explicitCategory).trim() : '';
  let ref = typeof explicitRef === 'string' && explicitRef.trim() ? explicitRef.trim() : null;
  let businessTag: string | null = null;
  const remainingParts: string[] = [];

  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (!ref && /^ref:\s*/i.test(part)) {
      ref = part.replace(/^ref:\s*/i, '').trim() || null;
      continue;
    }
    if (!businessTag && /^\[.+\]$/.test(part)) {
      businessTag = part.slice(1, -1).trim() || null;
      continue;
    }
    if (!category && i === 0) {
      category = part;
      continue;
    }
    remainingParts.push(part);
  }

  return {
    category,
    referenceNo: ref,
    businessTag,
    displayDesc: remainingParts.join(' — '),
  };
}

export interface ParsedLoanDescription {
  borrowerName: string;
  direction: LoanDirection;
  notes: string | null;
}

/**
 * Parses serialized loan descriptions formatted as:
 * "<Borrower Name> — (Lent|Borrowed) — <Optional notes>"
 */
export function parseLoanDescription(
  rawDesc: unknown,
  explicitBorrowerName?: unknown,
  explicitDirection?: unknown,
  fallbackBorrower?: string
): ParsedLoanDescription {
  const descText = typeof rawDesc === 'string' ? rawDesc.trim() : '';
  const parts = descText ? descText.split(' — ').map((p) => p.trim()).filter(Boolean) : [];

  let direction: LoanDirection =
    explicitDirection === 'taken' || explicitDirection === 'given'
      ? explicitDirection
      : descText.includes('(Borrowed')
      ? 'taken'
      : 'given';

  let borrowerName =
    typeof explicitBorrowerName === 'string' && explicitBorrowerName.trim()
      ? explicitBorrowerName.trim()
      : '';

  const noteParts: string[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part === '(Borrowed)' || part === '(Lent)') {
      if (part === '(Borrowed)') direction = 'taken';
      continue;
    }
    if (!borrowerName && i === 0) {
      borrowerName = part;
      continue;
    }
    noteParts.push(part);
  }

  return {
    borrowerName: borrowerName || fallbackBorrower || 'Loan',
    direction,
    notes: noteParts.length > 0 ? noteParts.join(' — ') : null,
  };
}

export function buildLoanDescription(params: {
  borrowerName: string;
  direction: LoanDirection;
  notes?: string | null;
}): string | null {
  const tag = params.direction === 'taken' ? '(Borrowed)' : '(Lent)';
  const parts = [params.borrowerName.trim(), tag, params.notes?.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(' — ') : null;
}

/**
 * Returns YYYY-MM-DD for N days ago in Asia/Dhaka timezone.
 */
export function getDhakaDaysAgoISO(daysAgo: number, now: Date = new Date()): string {
  const target = new Date(now.getTime() - daysAgo * 24 * 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: DHAKA_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(target);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  return `"${str.replace(/"/g, '""')}"`;
}

export function computeSavingsTotalsByGoal(
  contributions: ReadonlyArray<{ goal_id: string; amount: number }>
): Record<string, number> {
  const totals: Record<string, number> = {};
  for (const item of contributions) {
    if (!item.goal_id) continue;
    const amt = Number(item.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    totals[item.goal_id] = Math.round(((totals[item.goal_id] || 0) + amt) * 100) / 100;
  }
  return totals;
}

export function computeLoanRemaining(principalAmount: number, paidAmount: number): number {
  const principal = Number(principalAmount);
  const paid = Number(paidAmount);
  if (!Number.isFinite(principal) || principal <= 0) return 0;
  if (!Number.isFinite(paid) || paid <= 0) return Math.round(principal * 100) / 100;
  return Math.max(0, Math.round((principal - paid) * 100) / 100);
}

export function createClientRequestId(): string {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `req-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

