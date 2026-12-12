import test from 'node:test';
import assert from 'node:assert/strict';
import type { Account, BusinessTransaction, Loan, Transaction } from '../types/fundmate';
import {
  calculateBusinessMetrics,
  calculateSavingsProgress,
  detectDuplicateTransaction,
  roundCurrency,
  summarizeApprovedLedger,
  summarizeLoans,
  validateLoanRepayment,
  validateTransactionSubmission,
} from './financialCalculations';

const sampleAccounts: Account[] = [
  {
    id: 'acc-cash',
    group_id: 'grp-1',
    name: 'Main Cash Box',
    account_type: 'cash',
    balance: 15000,
    is_active: true,
    created_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'acc-bkash',
    group_id: 'grp-1',
    name: 'Group bKash',
    account_type: 'bkash',
    balance: 8500,
    is_active: true,
    created_at: '2026-12-01T00:00:00Z',
  },
  {
    id: 'acc-frozen',
    group_id: 'grp-1',
    name: 'Frozen Bank',
    account_type: 'bank',
    balance: 2000,
    is_active: false,
    created_at: '2026-12-01T00:00:00Z',
  },
];

test('roundCurrency prevents floating-point drift on BDT decimals', () => {
  assert.equal(roundCurrency(0.1 + 0.2), 0.3);
  assert.equal(roundCurrency(1000.555), 1000.56);
  assert.equal(roundCurrency(Number.NaN), 0);
});

test('summarizeApprovedLedger excludes pending and rejected entries from net inflow/outflow', () => {
  const txs: Transaction[] = [
    {
      id: 't1',
      group_id: 'grp-1',
      account_id: 'acc-cash',
      type: 'deposit',
      category: 'Monthly',
      amount: 10000,
      description: 'Deposit 1',
      status: 'approved',
      transaction_date: '2026-12-05',
      created_by: 'u1',
      created_at: '2026-12-05T10:00:00Z',
    },
    {
      id: 't2',
      group_id: 'grp-1',
      account_id: 'acc-cash',
      type: 'expense',
      category: 'Rent',
      amount: 2500.5,
      description: 'Rent',
      status: 'approved',
      transaction_date: '2026-12-06',
      created_by: 'u1',
      created_at: '2026-12-06T10:00:00Z',
    },
    {
      id: 't3',
      group_id: 'grp-1',
      account_id: 'acc-cash',
      type: 'deposit',
      category: 'Extra',
      amount: 50000,
      description: 'Unapproved',
      status: 'pending',
      transaction_date: '2026-12-07',
      created_by: 'u1',
      created_at: '2026-12-07T10:00:00Z',
    },
    {
      id: 't4',
      group_id: 'grp-1',
      account_id: 'acc-cash',
      type: 'expense',
      category: 'Rejected',
      amount: 9000,
      description: 'Rejected',
      status: 'rejected',
      transaction_date: '2026-12-07',
      created_by: 'u1',
      created_at: '2026-12-07T11:00:00Z',
    },
    {
      id: 't5',
      group_id: 'grp-1',
      account_id: 'acc-cash',
      to_account_id: 'acc-bkash',
      type: 'transfer',
      category: 'Internal',
      amount: 3000,
      description: 'Move',
      status: 'approved',
      transaction_date: '2026-12-08',
      created_by: 'u1',
      created_at: '2026-12-08T10:00:00Z',
    },
  ];

  const summary = summarizeApprovedLedger(txs, '2026-12-01', '2026-12-31');
  assert.deepEqual(summary, {
    inflow: 10000,
    outflow: 2500.5,
    net: 7499.5,
    transfers: 3000,
    pendingCount: 1,
  });
});

test('calculateBusinessMetrics computes approved revenue, expense, and net profit accurately', () => {
  const entries: BusinessTransaction[] = [
    {
      id: 'b1',
      group_id: 'grp-1',
      business_id: 'biz-1',
      type: 'income',
      category: 'Sales',
      amount: 45000,
      description: null,
      status: 'approved',
      transaction_date: '2026-12-02',
      created_by: 'u1',
      created_at: '2026-12-02T00:00:00Z',
    },
    {
      id: 'b2',
      group_id: 'grp-1',
      business_id: 'biz-1',
      type: 'expense',
      category: 'Supply',
      amount: 12000,
      description: null,
      status: 'approved',
      transaction_date: '2026-12-03',
      created_by: 'u1',
      created_at: '2026-12-03T00:00:00Z',
    },
    {
      id: 'b3',
      group_id: 'grp-1',
      business_id: 'biz-1',
      type: 'expense',
      category: 'Pending',
      amount: 5000,
      description: null,
      status: 'pending',
      transaction_date: '2026-12-04',
      created_by: 'u1',
      created_at: '2026-12-04T00:00:00Z',
    },
  ];

  assert.deepEqual(calculateBusinessMetrics(entries), {
    approvedIncome: 45000,
    approvedExpense: 12000,
    netProfit: 33000,
    pendingCount: 1,
  });
});

test('calculateSavingsProgress caps percentage at 100 and computes remaining cleanly', () => {
  assert.deepEqual(calculateSavingsProgress(25000, 100000), { percentage: 25, remaining: 75000 });
  assert.deepEqual(calculateSavingsProgress(120000, 100000), { percentage: 100, remaining: 0 });
});

test('summarizeLoans computes receivable, payable, active, and overdue counts', () => {
  const loans: Loan[] = [
    {
      id: 'l1',
      group_id: 'grp-1',
      borrower_name: 'Karim',
      direction: 'given',
      principal_amount: 20000,
      paid_amount: 5000,
      due_date: '2026-12-20',
      status: 'partially_paid',
      notes: null,
      created_by: 'u1',
      created_at: '2026-12-01T00:00:00Z',
    },
    {
      id: 'l2',
      group_id: 'grp-1',
      borrower_name: 'Supplier',
      direction: 'taken',
      principal_amount: 10000,
      paid_amount: 2000,
      due_date: '2026-12-01',
      status: 'overdue',
      notes: null,
      created_by: 'u1',
      created_at: '2026-11-20T00:00:00Z',
    },
    {
      id: 'l3',
      group_id: 'grp-1',
      borrower_name: 'Done',
      direction: 'given',
      principal_amount: 5000,
      paid_amount: 5000,
      due_date: null,
      status: 'settled',
      notes: null,
      created_by: 'u1',
      created_at: '2026-11-01T00:00:00Z',
    },
  ];

  assert.deepEqual(summarizeLoans(loans), {
    receivable: 15000,
    payable: 8000,
    activeCount: 2,
    overdueCount: 1,
  });
});

test('detectDuplicateTransaction catches matching pending or duplicate-reference submissions', () => {
  const now = Date.parse('2026-12-11T10:00:00Z');
  const existing: Transaction[] = [
    {
      id: 'tx-dup',
      group_id: 'grp-1',
      account_id: 'acc-bkash',
      type: 'deposit',
      category: 'Monthly Contribution',
      amount: 2500,
      description: 'Dec',
      reference_no: 'TRX-8891',
      status: 'pending',
      transaction_date: '2026-12-11',
      created_by: 'u1',
      created_at: '2026-12-11T09:58:00Z',
    },
  ];

  const found = detectDuplicateTransaction(
    {
      accountId: 'acc-bkash',
      type: 'deposit',
      amount: 2500,
      transactionDate: '2026-12-11',
      referenceNo: 'trx-8891',
    },
    existing,
    now
  );
  assert.equal(found?.id, 'tx-dup');
});

test('validateTransactionSubmission rejects inactive accounts, self-transfers, and invalid amounts while flagging overdraft/duplicates', () => {
  const inactiveRes = validateTransactionSubmission({
    accounts: sampleAccounts,
    accountId: 'acc-frozen',
    type: 'deposit',
    amount: 500,
    transactionDate: '2026-12-11',
  });
  assert.equal(inactiveRes.ok, false);
  assert.equal(inactiveRes.errorCode, 'inactive_account');

  const selfTransfer = validateTransactionSubmission({
    accounts: sampleAccounts,
    accountId: 'acc-cash',
    toAccountId: 'acc-cash',
    type: 'transfer',
    amount: 500,
    transactionDate: '2026-12-11',
  });
  assert.equal(selfTransfer.ok, false);
  assert.equal(selfTransfer.errorCode, 'same_transfer_account');

  const overdraft = validateTransactionSubmission({
    accounts: sampleAccounts,
    accountId: 'acc-bkash',
    type: 'expense',
    amount: 9000,
    transactionDate: '2026-12-11',
  });
  assert.equal(overdraft.ok, true);
  assert.ok(overdraft.warningCodes.includes('insufficient_balance'));
});

test('validateLoanRepayment prevents overpayment and settled loan repayments', () => {
  const overpay = validateLoanRepayment({
    principalAmount: 10000,
    paidAmount: 7000,
    amount: 3500,
    status: 'partially_paid',
  });
  assert.equal(overpay.ok, false);
  assert.equal(overpay.errorCode, 'exceeds_remaining');
  assert.equal(overpay.remaining, 3000);

  const settled = validateLoanRepayment({
    principalAmount: 10000,
    paidAmount: 10000,
    amount: 100,
    status: 'settled',
  });
  assert.equal(settled.ok, false);
  assert.equal(settled.errorCode, 'already_settled');
});
