import { useMemo, useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Plus, Search, Trash2, X } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Account, Transaction, TransactionStatus, TransactionType } from '../../types/fundmate';
import { formatBDT, formatDhakaDate } from '../../utils/formatters';
import { summarizeApprovedLedger } from '../../utils/financialCalculations';
import { approveTransactionRpc, deletePendingTransaction, rejectTransactionRpc } from '../../services/fundmateApi';
import { TransactionStatusText } from '../common/StatusText';
import { formatSupabaseError } from '../../utils/supabaseError';

interface TransactionsViewProps {
  supabase: SupabaseClient;
  userId: string;
  accounts: Account[];
  transactions: Transaction[];
  canApprove: boolean;
  onOpenNew: (type?: TransactionType) => void;
  onRefresh: () => Promise<void> | void;
}

export function TransactionsView({
  supabase,
  userId,
  accounts,
  transactions,
  canApprove,
  onOpenNew,
  onRefresh,
}: TransactionsViewProps) {
  const { lang, t } = useLanguage();
  const [statusFilter, setStatusFilter] = useState<'all' | TransactionStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | TransactionType>('all');
  const [search, setSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [openRejectId, setOpenRejectId] = useState<string | null>(null);
  const [rejectReasonMap, setRejectReasonMap] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const accountNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const acc of accounts) {
      map.set(acc.id, acc.name);
    }
    return map;
  }, [accounts]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (statusFilter !== 'all' && tx.status !== statusFilter) return false;
      if (typeFilter !== 'all' && tx.type !== typeFilter) return false;
      if (!q) return true;
      return (
        (tx.description || '').toLowerCase().includes(q) ||
        (tx.category || '').toLowerCase().includes(q) ||
        (tx.reference_no || '').toLowerCase().includes(q)
      );
    });
  }, [transactions, statusFilter, typeFilter, search]);

  const summary = useMemo(() => summarizeApprovedLedger(filtered), [filtered]);

  const handleApprove = async (txId: string) => {
    setError(null);
    setSuccess(null);
    setBusyId(txId);
    try {
      await approveTransactionRpc(supabase, txId);
      setOpenRejectId(null);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'লেনদেন অনুমোদিত হয়েছে।' : 'Transaction approved and ledger updated.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Approval failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (txId: string) => {
    setError(null);
    setSuccess(null);
    setBusyId(txId);
    const reason = (rejectReasonMap[txId] || '').trim() || 'Declined by admin';
    try {
      await rejectTransactionRpc(supabase, txId, reason);
      setOpenRejectId(null);
      setRejectReasonMap((prev) => {
        const next = { ...prev };
        delete next[txId];
        return next;
      });
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'লেনদেন বাতিল করা হয়েছে।' : 'Transaction rejected.');
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Rejection failed.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeletePending = async (txId: string) => {
    setError(null);
    setSuccess(null);
    setBusyId(txId);
    try {
      await deletePendingTransaction(supabase, txId);
      setConfirmDeleteId(null);
      await Promise.resolve(onRefresh());
      setSuccess(lang === 'bn' ? 'অপেক্ষমাণ এন্ট্রি মুছে ফেলা হয়েছে।' : 'Pending transaction deleted.');
    } catch (err) {
      setConfirmDeleteId(null);
      setError(formatSupabaseError(err, lang, 'Unable to delete pending transaction.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">{t.transactions.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.transactions.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => onOpenNew('deposit')}
            className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>{t.transactions.newTransaction}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenNew('expense')}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium whitespace-nowrap"
          >
            {t.dashboard.quickExpense}
          </button>
          <button
            type="button"
            onClick={() => onOpenNew('transfer')}
            className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-medium whitespace-nowrap"
          >
            {t.dashboard.quickTransfer}
          </button>
        </div>
      </div>

      {/* Ledger Summary KPIs */}
      <div className="grid sm:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.dashboard.monthlyInflow}</p>
          <p className="font-mono-nums text-xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">
            {formatBDT(summary.inflow, lang)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.dashboard.monthlyOutflow}</p>
          <p className="font-mono-nums text-xl font-bold text-red-700 dark:text-rose-400 mt-1">
            {formatBDT(summary.outflow, lang)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">{t.dashboard.pendingApprovals}</p>
          <p className="font-mono-nums text-xl font-bold text-amber-700 dark:text-amber-400 mt-1">
            {summary.pendingCount}
          </p>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {success && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center gap-2.5 text-sm text-emerald-800 dark:text-emerald-300">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{success}</span>
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col lg:flex-row gap-3 lg:items-center justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            {(['all', 'pending', 'approved', 'rejected'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {st === 'all' ? t.transactions.filterAll : t.transactions.status[st]}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter transaction type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | TransactionType)}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          >
            <option value="all">{t.transactions.filterAll}</option>
            <option value="deposit">{t.transactions.types.deposit}</option>
            <option value="income">{t.transactions.types.income}</option>
            <option value="expense">{t.transactions.types.expense}</option>
            <option value="transfer">{t.transactions.types.transfer}</option>
          </select>
        </div>

        <div className="relative w-full lg:w-72">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t.transactions.searchPlaceholder}
            className="w-full h-10 pl-9 pr-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
        </div>
      </div>

      {/* Ledger Table (Desktop) & Card Rows (Mobile) */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
            <button
              type="button"
              onClick={() => onOpenNew('deposit')}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>{t.transactions.newTransaction}</span>
            </button>
          </div>
        ) : (
          <>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="py-3 px-4">{t.common.date}</th>
                    <th className="py-3 px-4">{t.transactions.description}</th>
                    <th className="py-3 px-4">{t.transactions.account}</th>
                    <th className="py-3 px-4">{t.common.status}</th>
                    <th className="py-3 px-4 text-right">{t.common.amount}</th>
                    <th className="py-3 px-4 text-right">{t.common.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-sm">
                  {filtered.map((tx) => {
                    const fromName = tx.account?.name || accountNameMap.get(tx.account_id) || 'Account';
                    const toName =
                      tx.to_account?.name || (tx.to_account_id ? accountNameMap.get(tx.to_account_id) : '');
                    const isCredit = tx.type === 'deposit' || tx.type === 'income';
                    const isTransfer = tx.type === 'transfer';
                    const isOwnPending = tx.status === 'pending' && tx.created_by === userId;
                    const isRejectOpen = openRejectId === tx.id;

                    return (
                      <tr key={tx.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/50 transition-colors">
                        <td className="py-3.5 px-4 font-mono-nums text-xs text-slate-600 dark:text-slate-400 whitespace-nowrap">
                          {formatDhakaDate(tx.transaction_date, lang)}
                        </td>
                        <td className="py-3.5 px-4">
                          <p className="font-semibold text-slate-900 dark:text-slate-100">{tx.description || tx.category}</p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {t.transactions.types[tx.type]} · {tx.category}
                            {tx.reference_no ? ` · ${tx.reference_no}` : ''}
                          </p>
                          {tx.status === 'rejected' && tx.rejection_reason && (
                            <p className="text-xs text-red-600 dark:text-rose-400 mt-0.5">{tx.rejection_reason}</p>
                          )}
                        </td>
                        <td className="py-3.5 px-4 text-xs text-slate-700 dark:text-slate-300">
                          {isTransfer && toName ? `${fromName} -> ${toName}` : fromName}
                        </td>
                        <td className="py-3.5 px-4">
                          <TransactionStatusText status={tx.status} />
                        </td>
                        <td
                          className={`py-3.5 px-4 text-right font-mono-nums font-semibold whitespace-nowrap ${
                            isTransfer
                              ? 'text-[#0A192F] dark:text-blue-300'
                              : isCredit
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-red-700 dark:text-rose-400'
                          }`}
                        >
                          {isTransfer ? '' : isCredit ? '+' : '-'}
                          {formatBDT(tx.amount, lang)}
                        </td>
                        <td className="py-3.5 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5 justify-end flex-wrap">
                            {canApprove && tx.status === 'pending' && (
                              isRejectOpen ? (
                                <div className="inline-flex items-center gap-1.5">
                                  <input
                                    type="text"
                                    value={rejectReasonMap[tx.id] || ''}
                                    onChange={(e) =>
                                      setRejectReasonMap((prev) => ({ ...prev, [tx.id]: e.target.value }))
                                    }
                                    placeholder={lang === 'bn' ? 'কারণ (ঐচ্ছিক)' : 'Reason (optional)'}
                                    className="h-9 w-36 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                                  />
                                  <button
                                    type="button"
                                    disabled={busyId === tx.id}
                                    onClick={() => handleReject(tx.id)}
                                    className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-medium"
                                  >
                                    {t.transactions.reject}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setOpenRejectId(null)}
                                    className="min-h-[36px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                                  >
                                    {t.common.cancel}
                                  </button>
                                </div>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={busyId === tx.id}
                                    onClick={() => handleApprove(tx.id)}
                                    className="min-h-[36px] px-3 py-1 rounded-lg bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600 disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1"
                                  >
                                    <Check className="w-3.5 h-3.5" />
                                    <span>{t.transactions.approve}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyId === tx.id}
                                    onClick={() => setOpenRejectId(tx.id)}
                                    className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-red-50 dark:hover:bg-red-950/50 hover:text-red-700 dark:hover:text-red-300 hover:border-red-200 dark:hover:border-red-900 disabled:opacity-50 text-slate-700 dark:text-slate-200 text-xs font-medium inline-flex items-center gap-1"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    <span>{t.transactions.reject}</span>
                                  </button>
                                </>
                              )
                            )}
                            {isOwnPending &&
                              (confirmDeleteId === tx.id ? (
                                <button
                                  type="button"
                                  disabled={busyId === tx.id}
                                  onClick={() => handleDeletePending(tx.id)}
                                  className="min-h-[36px] px-2.5 py-1 rounded-lg bg-red-600 text-white text-xs font-medium"
                                >
                                  {t.common.delete}?
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(tx.id)}
                                  aria-label={t.common.delete}
                                  className="min-h-[36px] px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-red-700 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              ))}
                            {!(canApprove && tx.status === 'pending') && !isOwnPending && (
                              <span className="text-xs text-slate-400 dark:text-slate-600">—</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile List Layout */}
            <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
              {filtered.map((tx) => {
                const fromName = tx.account?.name || accountNameMap.get(tx.account_id) || 'Account';
                const isCredit = tx.type === 'deposit' || tx.type === 'income';
                const isTransfer = tx.type === 'transfer';
                const isOwnPending = tx.status === 'pending' && tx.created_by === userId;
                const isRejectOpen = openRejectId === tx.id;

                return (
                  <div key={tx.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {tx.description || tx.category}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          {fromName} · {formatDhakaDate(tx.transaction_date, lang)}
                        </p>
                        {tx.status === 'rejected' && tx.rejection_reason && (
                          <p className="text-xs text-red-600 dark:text-rose-400 mt-0.5">{tx.rejection_reason}</p>
                        )}
                      </div>
                      <p
                        className={`font-mono-nums text-sm font-bold whitespace-nowrap ${
                          isTransfer
                            ? 'text-[#0A192F] dark:text-blue-300'
                            : isCredit
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-700 dark:text-rose-400'
                        }`}
                      >
                        {isTransfer ? '' : isCredit ? '+' : '-'}
                        {formatBDT(tx.amount, lang)}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <TransactionStatusText status={tx.status} />

                      <div className="flex items-center gap-2 flex-wrap">
                        {canApprove && tx.status === 'pending' && (
                          isRejectOpen ? (
                            <>
                              <input
                                type="text"
                                value={rejectReasonMap[tx.id] || ''}
                                onChange={(e) =>
                                  setRejectReasonMap((prev) => ({ ...prev, [tx.id]: e.target.value }))
                                }
                                placeholder={lang === 'bn' ? 'কারণ (ঐচ্ছিক)' : 'Reason (optional)'}
                                className="h-9 w-32 px-2.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs text-slate-900 dark:text-slate-100"
                              />
                              <button
                                type="button"
                                disabled={busyId === tx.id}
                                onClick={() => handleReject(tx.id)}
                                className="min-h-[38px] px-3 py-1 rounded-lg bg-red-600 text-white text-xs font-medium"
                              >
                                {t.transactions.reject}
                              </button>
                              <button
                                type="button"
                                onClick={() => setOpenRejectId(null)}
                                className="min-h-[38px] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300"
                              >
                                {t.common.cancel}
                              </button>
                            </>
                          ) : (
                            <>
                              <button
                                type="button"
                                disabled={busyId === tx.id}
                                onClick={() => handleApprove(tx.id)}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium"
                              >
                                {t.transactions.approve}
                              </button>
                              <button
                                type="button"
                                disabled={busyId === tx.id}
                                onClick={() => setOpenRejectId(tx.id)}
                                className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium"
                              >
                                {t.transactions.reject}
                              </button>
                            </>
                          )
                        )}
                        {isOwnPending && (
                          <button
                            type="button"
                            disabled={busyId === tx.id}
                            onClick={() =>
                              confirmDeleteId === tx.id
                                ? handleDeletePending(tx.id)
                                : setConfirmDeleteId(tx.id)
                            }
                            className="min-h-[40px] px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-700 dark:text-rose-400"
                          >
                            {confirmDeleteId === tx.id ? `${t.common.delete}?` : t.common.delete}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

