import React, { useMemo, useState } from 'react';
import { AlertCircle, ArrowDownLeft, ArrowUpRight, CheckCircle2, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Account, Loan, LoanDirection, LoanPayment, LoanStatus } from '../../types/fundmate';
import { formatBDT, formatDhakaDate, getTodayDhakaISO } from '../../utils/formatters';
import { summarizeLoans, validateLoanRepayment } from '../../utils/financialCalculations';
import { createLoan, deleteLoan, recordLoanRepayment, updateLoan } from '../../services/fundmateApi';
import { computeLoanRemaining, createClientRequestId } from '../../utils/ledgerMappers';
import { Modal } from '../common/Modal';
import { formatSupabaseError } from '../../utils/supabaseError';

interface LoansViewProps {
  supabase: SupabaseClient;
  groupId: string;
  userId: string;
  canManage?: boolean;
  accounts: Account[];
  loans: Loan[];
  loanPayments: LoanPayment[];
  paymentsTableMissing?: boolean;
  onRefresh: () => Promise<void> | void;
}

export function LoansView({
  supabase,
  groupId,
  userId,
  canManage = true,
  accounts,
  loans,
  loanPayments,
  paymentsTableMissing = false,
  onRefresh,
}: LoansViewProps) {
  const { lang, t } = useLanguage();
  const [loanModal, setLoanModal] = useState(false);
  const [editingLoan, setEditingLoan] = useState<Loan | null>(null);
  const [payModal, setPayModal] = useState(false);
  const [activeLoan, setActiveLoan] = useState<Loan | null>(null);

  const [borrowerName, setBorrowerName] = useState('');
  const [direction, setDirection] = useState<LoanDirection>('given');
  const [principalAmount, setPrincipalAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [notes, setNotes] = useState('');
  const [loanStatus, setLoanStatus] = useState<LoanStatus>('active');
  const [search, setSearch] = useState('');
  const [directionFilter, setDirectionFilter] = useState<'all' | LoanDirection>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | LoanStatus>('all');

  const [payAccountId, setPayAccountId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payDate, setPayDate] = useState(() => getTodayDhakaISO());
  const [payNote, setPayNote] = useState('');
  const [payRequestId, setPayRequestId] = useState('');

  const [saving, setSaving] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const summary = useMemo(() => summarizeLoans(loans), [loans]);

  const filteredLoans = useMemo(() => {
    const q = search.trim().toLowerCase();
    return loans.filter((loan) => {
      if (directionFilter !== 'all' && loan.direction !== directionFilter) return false;
      if (statusFilter !== 'all' && loan.status !== statusFilter) return false;
      if (!q) return true;
      return (
        loan.borrower_name.toLowerCase().includes(q) ||
        (loan.notes || '').toLowerCase().includes(q)
      );
    });
  }, [loans, search, directionFilter, statusFilter]);

  const openCreateLoan = () => {
    setEditingLoan(null);
    setBorrowerName('');
    setDirection('given');
    setPrincipalAmount('');
    setDueDate('');
    setNotes('');
    setLoanStatus('active');
    setModalError(null);
    setLoanModal(true);
  };

  const openEditLoan = (loan: Loan) => {
    setEditingLoan(loan);
    setBorrowerName(loan.borrower_name);
    setDirection(loan.direction);
    setPrincipalAmount(String(loan.principal_amount));
    setDueDate(loan.due_date ? loan.due_date.slice(0, 10) : '');
    setNotes(loan.notes || '');
    setLoanStatus(loan.status);
    setModalError(null);
    setLoanModal(true);
  };

  const handleSaveLoan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setModalError(null);
    setSuccess(null);

    const cleanBorrower = borrowerName.trim();
    if (!cleanBorrower) {
      setModalError(lang === 'bn' ? 'ব্যক্তি বা প্রতিষ্ঠানের নাম লিখুন।' : 'Please enter a person or entity name.');
      return;
    }

    if (!editingLoan) {
      const amt = parseFloat(principalAmount);
      if (!Number.isFinite(amt) || amt <= 0) {
        setModalError(lang === 'bn' ? 'সঠিক ঋণের পরিমাণ দিন।' : 'Enter a valid loan amount.');
        return;
      }
    }

    setSaving(true);
    try {
      if (editingLoan) {
        await updateLoan(supabase, editingLoan.id, {
          borrowerName: cleanBorrower,
          direction: editingLoan.direction,
          dueDate: dueDate || null,
          notes: notes || null,
          status: loanStatus,
        });
        setSuccess(lang === 'bn' ? 'ঋণের তথ্য হালনাগাদ হয়েছে।' : 'Loan record updated successfully.');
      } else {
        await createLoan(supabase, {
          groupId,
          borrowerName: cleanBorrower,
          direction,
          principalAmount: parseFloat(principalAmount),
          dueDate: dueDate || undefined,
          notes,
          userId,
        });
        setSuccess(lang === 'bn' ? 'নতুন ঋণ রেকর্ড যুক্ত হয়েছে।' : 'Loan recorded successfully.');
      }
      setLoanModal(false);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setModalError(formatSupabaseError(err, lang, 'Unable to save loan record.'));
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteLoan = async (loanId: string) => {
    if (busyDeleteId) return;
    setPageError(null);
    setSuccess(null);
    setBusyDeleteId(loanId);
    try {
      await deleteLoan(supabase, loanId);
      setConfirmDeleteId(null);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'ঋণ রেকর্ড মুছে ফেলা হয়েছে।' : 'Loan record deleted.');
    } catch (err) {
      setPageError(formatSupabaseError(err, lang, 'Unable to delete loan record.'));
      setConfirmDeleteId(null);
    } finally {
      setBusyDeleteId(null);
    }
  };

  const openRepay = (loan: Loan) => {
    setActiveLoan(loan);
    setPayAccountId(loan.account_id || accounts[0]?.id || '');
    setPayAmount('');
    setPayDate(getTodayDhakaISO());
    setPayNote('');
    setPayRequestId(createClientRequestId());
    setModalError(null);
    setPayModal(true);
  };

  const handleRepay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || !activeLoan) return;
    setModalError(null);
    setSuccess(null);
    if (!payAccountId) {
      setModalError(lang === 'bn' ? 'অনুগ্রহ করে একটি অ্যাকাউন্ট নির্বাচন করুন।' : 'Please select an account.');
      return;
    }
    const amt = parseFloat(payAmount);
    const check = validateLoanRepayment({
      principalAmount: activeLoan.principal_amount,
      paidAmount: activeLoan.paid_amount,
      amount: amt,
      status: activeLoan.status,
    });
    if (!check.ok) {
      if (check.errorCode === 'already_settled') {
        setModalError(lang === 'bn' ? 'এই ঋণ ইতোমধ্যে সম্পূর্ণ পরিশোধিত হয়েছে।' : 'This loan is already settled.');
      } else if (check.errorCode === 'exceeds_remaining') {
        setModalError(
          lang === 'bn'
            ? `পরিশোধের পরিমাণ বকেয়া (${formatBDT(check.remaining, lang, false)})-এর বেশি হতে পারবে না।`
            : `Payment cannot exceed remaining due (${formatBDT(check.remaining, lang, false)}).`
        );
      } else {
        setModalError(lang === 'bn' ? 'সঠিক কিস্তির পরিমাণ দিন।' : 'Enter a valid repayment amount.');
      }
      return;
    }

    setSaving(true);
    try {
      await recordLoanRepayment(supabase, {
        loanId: activeLoan.id,
        accountId: payAccountId,
        amount: amt,
        userId,
        note: payNote,
        paymentDate: payDate || getTodayDhakaISO(),
        clientRequestId: payRequestId || createClientRequestId(),
      });
      setPayModal(false);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'কিস্তি পরিশোধ সফলভাবে যুক্ত হয়েছে।' : 'Loan repayment recorded.');
    } catch (err) {
      setModalError(formatSupabaseError(err, lang, 'Unable to record repayment.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.loans.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.loans.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={openCreateLoan}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap self-start"
        >
          <Plus className="w-4 h-4" />
          <span>{t.loans.addLoan}</span>
        </button>
      </div>

      {/* Loans KPI Summary */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.loans.given}</p>
          <p className="font-mono-nums text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {formatBDT(summary.receivable, lang)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.loans.taken}</p>
          <p className="font-mono-nums text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">
            {formatBDT(summary.payable, lang)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.common.active}</p>
          <p className="font-mono-nums text-xl font-bold text-[#0A192F] dark:text-blue-300 mt-1">
            {summary.activeCount}
          </p>
        </div>
      </div>

      {loans.length > 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={t.loans.direction}
              value={directionFilter}
              onChange={(e) => setDirectionFilter(e.target.value as 'all' | LoanDirection)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <option value="all">{t.transactions.filterAll}</option>
              <option value="given">{t.loans.given}</option>
              <option value="taken">{t.loans.taken}</option>
            </select>

            <select
              aria-label={t.common.status}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | LoanStatus)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
            >
              <option value="all">{t.transactions.filterAll}</option>
              <option value="active">{t.loans.statuses.active}</option>
              <option value="partially_paid">{t.loans.statuses.partially_paid}</option>
              <option value="overdue">{t.loans.statuses.overdue}</option>
              <option value="settled">{t.loans.statuses.settled}</option>
            </select>
          </div>

          <div className="relative w-full sm:w-64">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={lang === 'bn' ? 'ব্যক্তি বা নোট খুঁজুন...' : 'Search borrower or note...'}
              className="w-full h-10 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          </div>
        </div>
      )}

      {pageError && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{pageError}</span>
        </div>
      )}

      {success && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {loans.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm text-slate-500 dark:text-slate-400">{t.loans.noLoans}</p>
          <button
            type="button"
            onClick={openCreateLoan}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-2"
          >
            <Plus className="w-4 h-4" />
            <span>{t.loans.addLoan}</span>
          </button>
        </div>
      ) : filteredLoans.length === 0 ? (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center">
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'ফিল্টার অনুযায়ী কোনো ঋণ রেকর্ড মেলেনি।' : 'No loan records match your filters.'}
          </p>
        </div>
      ) : (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800">
          {filteredLoans.map((loan) => {
            const remaining = computeLoanRemaining(loan.principal_amount, loan.paid_amount);
            const isGiven = loan.direction === 'given';
            const isSettled = loan.status === 'settled' || remaining <= 0;

            return (
              <div key={loan.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                      isGiven
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400'
                        : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {isGiven ? <ArrowUpRight className="w-5 h-5" /> : <ArrowDownLeft className="w-5 h-5" />}
                  </div>

                  <div>
                    <p className="text-base font-bold text-slate-900 dark:text-slate-100">{loan.borrower_name}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {isGiven ? t.loans.given : t.loans.taken}
                      {loan.due_date ? ` · ${t.loans.dueDate}: ${formatDhakaDate(loan.due_date, lang)}` : ''}
                      {` · ${t.loans.statuses[loan.status] || loan.status}`}
                    </p>
                    {loan.notes && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{loan.notes}</p>}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 justify-between lg:justify-end">
                  <div className="grid grid-cols-3 gap-5 text-right">
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t.loans.principal}</p>
                      <p className="font-mono-nums text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatBDT(loan.principal_amount, lang, false)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t.loans.paid}</p>
                      <p className="font-mono-nums text-sm font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatBDT(loan.paid_amount, lang, false)}
                      </p>
                    </div>
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{t.loans.remaining}</p>
                      <p className="font-mono-nums text-sm font-bold text-[#0A192F] dark:text-blue-300">
                        {formatBDT(remaining, lang, false)}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openEditLoan(loan)}
                      aria-label={`${t.common.edit} ${loan.borrower_name}`}
                      className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    {canManage &&
                      (confirmDeleteId === loan.id ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyDeleteId === loan.id}
                            onClick={() => handleDeleteLoan(loan.id)}
                            className="min-h-[40px] px-2.5 rounded-xl bg-red-600 text-white text-xs font-medium"
                          >
                            {t.common.delete}?
                          </button>
                          <button
                            type="button"
                            disabled={busyDeleteId === loan.id}
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300"
                          >
                            {t.common.cancel}
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(loan.id)}
                          aria-label={`${t.common.delete} ${loan.borrower_name}`}
                          className="min-h-[40px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:border-red-200 dark:hover:border-red-900 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}
                    {!isSettled && (
                      <button
                        type="button"
                        onClick={() => openRepay(loan)}
                        className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 text-white text-xs font-medium whitespace-nowrap"
                      >
                        {t.loans.recordPayment}
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Loan Payments History */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
        <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100 mb-4">{t.common.history}</h2>
        {paymentsTableMissing ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'ডাটাবেজে loan_payments টেবিল ও record_loan_payment RPC এখনো যোগ করা হয়নি।'
              : 'Loan payments history table (loan_payments) is not provisioned in this database yet. Apply the migration SQL to record and view itemized payments.'}
          </p>
        ) : loanPayments.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? 'এখনো কোনো কিস্তি পরিশোধ রেকর্ড করা হয়নি।' : 'No loan payments recorded yet.'}
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {loanPayments.slice(0, 20).map((p) => {
              const loan = loans.find((l) => l.id === p.loan_id);
              const accountName = p.account_id ? accounts.find((a) => a.id === p.account_id)?.name : null;
              const displayDate = formatDhakaDate(p.payment_date || p.created_at, lang);
              return (
                <div key={p.id} className="py-3 flex items-center justify-between gap-4">
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      {loan?.borrower_name || t.nav.loans}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {[displayDate, accountName, p.note].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <span className="font-mono-nums text-sm font-bold text-[#0A192F] dark:text-blue-300">
                    {formatBDT(p.amount, lang)}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Create / Edit Loan Modal */}
      <Modal
        open={loanModal}
        onClose={() => setLoanModal(false)}
        title={editingLoan ? `${t.common.edit}: ${editingLoan.borrower_name}` : t.loans.addLoan}
      >
        <form onSubmit={handleSaveLoan} className="space-y-4">
          {!editingLoan && (
            <div className="grid grid-cols-2 gap-2">
              {(['given', 'taken'] as const).map((dir) => (
                <button
                  key={dir}
                  type="button"
                  onClick={() => setDirection(dir)}
                  className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium ${
                    direction === dir
                      ? 'bg-[#0A192F] dark:bg-[#1D4ED8] text-white border-[#0A192F] dark:border-[#1D4ED8]'
                      : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  {dir === 'given' ? t.loans.given : t.loans.taken}
                </button>
              ))}
            </div>
          )}

          <div>
            <label htmlFor="loan-borrower" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.loans.borrower}
            </label>
            <input
              id="loan-borrower"
              type="text"
              required
              value={borrowerName}
              onChange={(e) => setBorrowerName(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            {!editingLoan ? (
              <div>
                <label htmlFor="loan-principal" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                  {t.loans.principal}
                </label>
                <input
                  id="loan-principal"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={principalAmount}
                  onChange={(e) => setPrincipalAmount(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
                />
              </div>
            ) : (
              <div>
                <label htmlFor="loan-status" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                  {t.common.status}
                </label>
                <select
                  id="loan-status"
                  value={loanStatus}
                  onChange={(e) => setLoanStatus(e.target.value as LoanStatus)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
                >
                  <option value="active">{t.loans.statuses.active}</option>
                  <option value="partially_paid">{t.loans.statuses.partially_paid}</option>
                  <option value="overdue">{t.loans.statuses.overdue}</option>
                  <option value="settled">{t.loans.statuses.settled}</option>
                </select>
              </div>
            )}

            <div>
              <label htmlFor="loan-due" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.loans.dueDate}
              </label>
              <input
                id="loan-due"
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="loan-notes" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.description}
            </label>
            <textarea
              id="loan-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          {modalError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setLoanModal(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
            >
              {saving ? t.common.loading : editingLoan ? t.common.update : t.common.save}
            </button>
          </div>
        </form>
      </Modal>

      {/* Repayment Modal */}
      <Modal
        open={payModal}
        onClose={() => setPayModal(false)}
        title={t.loans.recordPayment}
        subtitle={activeLoan?.borrower_name}
      >
        <form onSubmit={handleRepay} className="space-y-4">
          {activeLoan && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-xs text-slate-700 dark:text-slate-300">
              <span>{t.loans.remaining}</span>
              <span className="font-mono-nums font-bold text-[#0A192F] dark:text-blue-300">
                {formatBDT(computeLoanRemaining(activeLoan.principal_amount, activeLoan.paid_amount), lang)}
              </span>
            </div>
          )}

          <div>
            <label htmlFor="pay-acc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.account}
            </label>
            <select
              id="pay-acc"
              required
              value={payAccountId}
              onChange={(e) => setPayAccountId(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pay-amt" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.transactions.amount}
              </label>
              <input
                id="pay-amt"
                type="number"
                step="0.01"
                min="1"
                required
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="pay-date" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.common.date}
              </label>
              <input
                id="pay-date"
                type="date"
                required
                value={payDate}
                onChange={(e) => setPayDate(e.target.value)}
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div>
            <label htmlFor="pay-note" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.description}
            </label>
            <input
              id="pay-note"
              type="text"
              value={payNote}
              onChange={(e) => setPayNote(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100"
            />
          </div>

          {modalError && (
            <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{modalError}</span>
            </div>
          )}

          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setPayModal(false)}
              className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200"
            >
              {t.common.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="min-h-[44px] px-5 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-sm font-medium"
            >
              {saving ? t.common.loading : t.common.save}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
