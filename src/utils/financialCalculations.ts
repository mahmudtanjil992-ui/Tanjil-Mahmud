import type {
  Account,
  BusinessTransaction,
  Loan,
  Transaction,
  TransactionType,
} from '../types/fundmate';
import { computeLoanRemaining } from './ledgerMappers';

export function roundCurrency(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function summarizeApprovedLedger(
  transactions: Transaction[],
  dateFrom?: string,
  dateTo?: string
): {
  inflow: number;
  outflow: number;
  net: number;
  transfers: number;
  pendingCount: number;
} {
  let inflow = 0;
  let outflow = 0;
  let transfers = 0;
  let pendingCount = 0;

  for (const tx of transactions) {
    const d = (tx.transaction_date || '').slice(0, 10);
    if (dateFrom && d < dateFrom) continue;
    if (dateTo && d > dateTo) continue;

    if (tx.status === 'pending') {
      pendingCount += 1;
      continue;
    }
    if (tx.status !== 'approved') continue;

    const amt = Number(tx.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    if (tx.type === 'deposit' || tx.type === 'income') {
      inflow += amt;
    } else if (tx.type === 'expense') {
      outflow += amt;
    } else if (tx.type === 'transfer') {
      transfers += amt;
    }
  }

  const roundedInflow = roundCurrency(inflow);
  const roundedOutflow = roundCurrency(outflow);
  return {
    inflow: roundedInflow,
    outflow: roundedOutflow,
    net: roundCurrency(roundedInflow - roundedOutflow),
    transfers: roundCurrency(transfers),
    pendingCount,
  };
}

export function calculateBusinessMetrics(entries: BusinessTransaction[]): {
  approvedIncome: number;
  approvedExpense: number;
  netProfit: number;
  pendingCount: number;
} {
  let approvedIncome = 0;
  let approvedExpense = 0;
  let pendingCount = 0;

  for (const entry of entries) {
    if (entry.status === 'pending') {
      pendingCount += 1;
      continue;
    }
    if (entry.status !== 'approved') continue;

    const amt = Number(entry.amount || 0);
    if (!Number.isFinite(amt) || amt <= 0) continue;

    if (entry.type === 'income') approvedIncome += amt;
    else if (entry.type === 'expense') approvedExpense += amt;
  }

  const roundedIncome = roundCurrency(approvedIncome);
  const roundedExpense = roundCurrency(approvedExpense);
  return {
    approvedIncome: roundedIncome,
    approvedExpense: roundedExpense,
    netProfit: roundCurrency(roundedIncome - roundedExpense),
    pendingCount,
  };
}

export function calculateSavingsProgress(
  currentAmount: number,
  targetAmount: number
): { percentage: number; remaining: number } {
  const saved = Number.isFinite(currentAmount) && currentAmount > 0 ? roundCurrency(currentAmount) : 0;
  const target = Number.isFinite(targetAmount) && targetAmount > 0 ? roundCurrency(targetAmount) : 0;
  const percentage = target > 0 ? Math.min(100, roundCurrency((saved / target) * 100)) : 0;
  const remaining = roundCurrency(Math.max(0, target - saved));
  return { percentage, remaining };
}

export function summarizeLoans(loans: Loan[]): {
  receivable: number;
  payable: number;
  activeCount: number;
  overdueCount: number;
} {
  let receivable = 0;
  let payable = 0;
  let activeCount = 0;
  let overdueCount = 0;

  for (const loan of loans) {
    const rem = computeLoanRemaining(loan.principal_amount, loan.paid_amount);
    if (loan.status !== 'settled' && rem > 0) {
      activeCount += 1;
      if (loan.status === 'overdue') overdueCount += 1;
      if (loan.direction === 'given') receivable += rem;
      else payable += rem;
    }
  }

  return {
    receivable: roundCurrency(receivable),
    payable: roundCurrency(payable),
    activeCount,
    overdueCount,
  };
}

export function detectDuplicateTransaction(
  candidate: {
    accountId: string;
    toAccountId?: string | null;
    type: TransactionType;
    amount: number;
    transactionDate: string;
    referenceNo?: string | null;
  },
  existingTransactions: Transaction[],
  nowMs: number = Date.now(),
  windowMs: number = 5 * 60 * 1000
): Transaction | null {
  const cleanRef = (candidate.referenceNo || '').trim().toLowerCase();
  const targetAmt = roundCurrency(candidate.amount);
  const targetDate = candidate.transactionDate.slice(0, 10);

  for (const tx of existingTransactions) {
    if (tx.status === 'rejected') continue;
    const sameAccount = tx.account_id === candidate.accountId;
    const sameType = tx.type === candidate.type;
    const sameTo =
      candidate.type !== 'transfer' || (tx.to_account_id || '') === (candidate.toAccountId || '');
    const sameAmount = roundCurrency(Number(tx.amount || 0)) === targetAmt;
    const sameDate = (tx.transaction_date || '').slice(0, 10) === targetDate;

    // 1. Exact duplicate non-empty reference number on the same channel & amount
    if (
      cleanRef &&
      (tx.reference_no || '').trim().toLowerCase() === cleanRef &&
      sameAccount &&
      sameAmount
    ) {
      return tx;
    }

    // 2. Identical pending/recent entry submitted within the duplicate guard window
    if (sameAccount && sameType && sameTo && sameAmount && sameDate) {
      const createdAtMs = Date.parse(tx.created_at || '');
      if (tx.status === 'pending' || (Number.isFinite(createdAtMs) && nowMs - createdAtMs <= windowMs)) {
        return tx;
      }
    }
  }

  return null;
}

export type TransactionValidationError =
  | 'missing_account'
  | 'inactive_account'
  | 'invalid_amount'
  | 'amount_too_large'
  | 'same_transfer_account'
  | 'missing_destination_account'
  | 'invalid_date';

export function validateTransactionSubmission(params: {
  accounts: Account[];
  accountId: string;
  toAccountId?: string | null;
  type: TransactionType;
  amount: number;
  transactionDate: string;
  referenceNo?: string | null;
  existingTransactions?: Transaction[];
  nowMs?: number;
}): {
  ok: boolean;
  errorCode?: TransactionValidationError;
  warningCodes: Array<'insufficient_balance' | 'possible_duplicate'>;
  duplicateTx?: Transaction | null;
} {
  if (!params.accountId) {
    return { ok: false, errorCode: 'missing_account', warningCodes: [] };
  }

  const sourceAccount = params.accounts.find((a) => a.id === params.accountId);
  if (!sourceAccount) {
    return { ok: false, errorCode: 'missing_account', warningCodes: [] };
  }
  if (sourceAccount.is_active === false) {
    return { ok: false, errorCode: 'inactive_account', warningCodes: [] };
  }

  if (!Number.isFinite(params.amount) || roundCurrency(params.amount) <= 0) {
    return { ok: false, errorCode: 'invalid_amount', warningCodes: [] };
  }
  if (params.amount >= 1_000_000_000_000) {
    return { ok: false, errorCode: 'amount_too_large', warningCodes: [] };
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test((params.transactionDate || '').slice(0, 10))) {
    return { ok: false, errorCode: 'invalid_date', warningCodes: [] };
  }

  if (params.type === 'transfer') {
    if (!params.toAccountId) {
      return { ok: false, errorCode: 'missing_destination_account', warningCodes: [] };
    }
    if (params.toAccountId === params.accountId) {
      return { ok: false, errorCode: 'same_transfer_account', warningCodes: [] };
    }
    const destAccount = params.accounts.find((a) => a.id === params.toAccountId);
    if (!destAccount) {
      return { ok: false, errorCode: 'missing_destination_account', warningCodes: [] };
    }
    if (destAccount.is_active === false) {
      return { ok: false, errorCode: 'inactive_account', warningCodes: [] };
    }
  }

  const warningCodes: Array<'insufficient_balance' | 'possible_duplicate'> = [];

  if (
    (params.type === 'expense' || params.type === 'transfer') &&
    roundCurrency(params.amount) > roundCurrency(Number(sourceAccount.balance || 0))
  ) {
    warningCodes.push('insufficient_balance');
  }

  const duplicateTx = params.existingTransactions
    ? detectDuplicateTransaction(
        {
          accountId: params.accountId,
          toAccountId: params.toAccountId,
          type: params.type,
          amount: params.amount,
          transactionDate: params.transactionDate,
          referenceNo: params.referenceNo,
        },
        params.existingTransactions,
        params.nowMs
      )
    : null;

  if (duplicateTx) {
    warningCodes.push('possible_duplicate');
  }

  return { ok: true, warningCodes, duplicateTx };
}

export function validateLoanRepayment(params: {
  principalAmount: number;
  paidAmount: number;
  amount: number;
  status?: Loan['status'];
}): {
  ok: boolean;
  errorCode?: 'invalid_amount' | 'already_settled' | 'exceeds_remaining';
  remaining: number;
} {
  const remaining = computeLoanRemaining(params.principalAmount, params.paidAmount);
  if (!Number.isFinite(params.amount) || roundCurrency(params.amount) <= 0) {
    return { ok: false, errorCode: 'invalid_amount', remaining };
  }
  if (params.status === 'settled' || (params.principalAmount > 0 && remaining <= 0)) {
    return { ok: false, errorCode: 'already_settled', remaining };
  }
  if (params.principalAmount > 0 && roundCurrency(params.amount) > remaining) {
    return { ok: false, errorCode: 'exceeds_remaining', remaining };
  }
  return { ok: true, remaining };
}
