import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type {
  Account,
  Business,
  BusinessTransaction,
  GroupMember,
  Loan,
  SavingsGoal,
  Transaction,
} from '../../types/fundmate';
import { formatBDT, getTodayDhakaISO } from '../../utils/formatters';
import { escapeCsvCell, getDhakaDaysAgoISO } from '../../utils/ledgerMappers';
import {
  calculateBusinessMetrics,
  roundCurrency,
  summarizeApprovedLedger,
  summarizeLoans,
} from '../../utils/financialCalculations';

interface ReportsViewProps {
  groupName: string;
  accounts: Account[];
  transactions: Transaction[];
  members: GroupMember[];
  businesses: Business[];
  businessTransactions: BusinessTransaction[];
  savingsGoals: SavingsGoal[];
  loans: Loan[];
}

export function ReportsView({
  groupName,
  accounts,
  transactions,
  members,
  businesses,
  businessTransactions,
  savingsGoals,
  loans,
}: ReportsViewProps) {
  const { lang, t } = useLanguage();
  const todayDhaka = getTodayDhakaISO();
  const [dateFrom, setDateFrom] = useState(() => `${todayDhaka.slice(0, 7)}-01`);
  const [dateTo, setDateTo] = useState(todayDhaka);

  const applyPreset = (preset: 'month' | '90d' | 'all') => {
    if (preset === 'month') {
      setDateFrom(`${todayDhaka.slice(0, 7)}-01`);
      setDateTo(todayDhaka);
    } else if (preset === '90d') {
      setDateFrom(getDhakaDaysAgoISO(90));
      setDateTo(todayDhaka);
    } else {
      setDateFrom('');
      setDateTo('');
    }
  };

  const approvedInRange = useMemo(() => {
    return transactions.filter((tx) => {
      if (tx.status !== 'approved') return false;
      const d = (tx.transaction_date || '').slice(0, 10);
      if (dateFrom && d < dateFrom) return false;
      if (dateTo && d > dateTo) return false;
      return true;
    });
  }, [transactions, dateFrom, dateTo]);

  const totals = useMemo(() => summarizeApprovedLedger(approvedInRange), [approvedInRange]);

  const portfolioStats = useMemo(() => {
    const bizMetrics = calculateBusinessMetrics(businessTransactions);
    const saved = roundCurrency(
      savingsGoals.reduce((s, g) => s + Math.max(0, Number(g.current_amount || 0)), 0)
    );
    const savingsTarget = roundCurrency(
      savingsGoals.reduce((s, g) => s + Math.max(0, Number(g.target_amount || 0)), 0)
    );
    const loanStats = summarizeLoans(loans);

    return {
      bizNet: bizMetrics.netProfit,
      bizCount: businesses.length,
      saved,
      savingsTarget,
      loanReceivable: loanStats.receivable,
      loanPayable: loanStats.payable,
    };
  }, [businessTransactions, businesses.length, savingsGoals, loans]);

  const expenseCategories = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of approvedInRange) {
      if (tx.type !== 'expense') continue;
      map.set(tx.category, (map.get(tx.category) || 0) + Number(tx.amount || 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [approvedInRange]);

  const memberDeposits = useMemo(() => {
    const nameMap = new Map<string, string>();
    for (const m of members) {
      nameMap.set(m.user_id, m.profile?.full_name || m.profile?.email || m.user_id);
    }
    const totalsMap = new Map<string, number>();
    for (const tx of approvedInRange) {
      if (tx.type !== 'deposit') continue;
      totalsMap.set(tx.created_by, (totalsMap.get(tx.created_by) || 0) + Number(tx.amount || 0));
    }
    return Array.from(totalsMap.entries())
      .map(([uid, amount]) => ({
        userId: uid,
        name: nameMap.get(uid) || 'Member',
        amount,
      }))
      .sort((a, b) => b.amount - a.amount);
  }, [approvedInRange, members]);

  const accountBalancesByType = useMemo(() => {
    const map = new Map<string, number>();
    for (const acc of accounts) {
      map.set(acc.account_type, (map.get(acc.account_type) || 0) + Number(acc.balance || 0));
    }
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [accounts]);

  const maxFlow = Math.max(totals.inflow, totals.outflow, 1);
  const totalAccountsBalance = Math.max(
    accounts.reduce((sum, a) => sum + Math.max(0, Number(a.balance || 0)), 0),
    1
  );

  const handleDownloadCsv = () => {
    const headers = ['Date', 'Type', 'Category', 'Amount (BDT)', 'Status', 'Description', 'Reference'];
    const rows = approvedInRange.map((tx) => [
      escapeCsvCell(tx.transaction_date),
      escapeCsvCell(tx.type),
      escapeCsvCell(tx.category),
      escapeCsvCell(tx.amount),
      escapeCsvCell(tx.status),
      escapeCsvCell(tx.description || ''),
      escapeCsvCell(tx.reference_no || ''),
    ]);
    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${groupName.toLowerCase().replace(/\s+/g, '-')}-ledger-${dateFrom || 'all'}-to-${
      dateTo || 'latest'
    }.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{t.reports.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.reports.subtitle}</p>
        </div>

        <button
          type="button"
          onClick={handleDownloadCsv}
          className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-[#1e40af] text-white text-sm font-medium inline-flex items-center gap-2 whitespace-nowrap self-start transition-colors"
        >
          <Download className="w-4 h-4" />
          <span>{t.reports.exportCsv}</span>
        </button>
      </div>

      {/* Date Range Filter + Presets */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-wrap items-end gap-4">
          <div>
            <label htmlFor="rep-from" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {t.reports.dateFrom}
            </label>
            <input
              id="rep-from"
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rep-to" className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
              {t.reports.dateTo}
            </label>
            <input
              id="rep-to"
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono-nums text-sm text-slate-900 dark:text-slate-100"
            />
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => applyPreset('month')}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            {lang === 'bn' ? 'চলতি মাস' : 'This Month'}
          </button>
          <button
            type="button"
            onClick={() => applyPreset('90d')}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            {lang === 'bn' ? '৯০ দিন' : '90 Days'}
          </button>
          <button
            type="button"
            onClick={() => applyPreset('all')}
            className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200"
          >
            {t.transactions.filterAll}
          </button>
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid sm:grid-cols-3 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.dashboard.monthlyInflow}</p>
          <p className="font-mono-nums text-2xl font-bold text-emerald-700 dark:text-emerald-400 mt-1">{formatBDT(totals.inflow, lang)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.dashboard.monthlyOutflow}</p>
          <p className="font-mono-nums text-2xl font-bold text-red-700 dark:text-red-400 mt-1">{formatBDT(totals.outflow, lang)}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.businesses.netProfit}</p>
          <p className="font-mono-nums text-2xl font-bold text-[#0A192F] dark:text-white mt-1">{formatBDT(totals.net, lang)}</p>
        </div>
      </div>

      {/* Portfolio Overview: Businesses, Savings, Loans */}
      <div className="grid sm:grid-cols-3 gap-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {t.dashboard.businessSummary} ({portfolioStats.bizCount})
          </p>
          <p className="font-mono-nums text-lg font-bold text-slate-900 dark:text-white mt-1">
            {formatBDT(portfolioStats.bizNet, lang)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.dashboard.savingsProgress}</p>
          <p className="font-mono-nums text-lg font-bold text-slate-900 dark:text-white mt-1">
            {formatBDT(portfolioStats.saved, lang)} / {formatBDT(portfolioStats.savingsTarget, lang, false)}
          </p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{t.dashboard.activeLoans}</p>
          <p className="font-mono-nums text-sm font-bold text-slate-900 dark:text-white mt-1">
            +{formatBDT(portfolioStats.loanReceivable, lang, false)} / -
            {formatBDT(portfolioStats.loanPayable, lang, false)}
          </p>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        {/* Cashflow Visual Chart */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{t.reports.cashflowTrend}</h2>

          <div className="space-y-4">
            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{t.dashboard.monthlyInflow}</span>
                <span className="font-mono-nums">{formatBDT(totals.inflow, lang)}</span>
              </div>
              <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden">
                <div
                  className="h-full bg-emerald-600 rounded-lg transition-all"
                  style={{ width: `${(totals.inflow / maxFlow) * 100}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{t.dashboard.monthlyOutflow}</span>
                <span className="font-mono-nums">{formatBDT(totals.outflow, lang)}</span>
              </div>
              <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden">
                <div
                  className="h-full bg-red-600 rounded-lg transition-all"
                  style={{ width: `${(totals.outflow / maxFlow) * 100}%` }}
                />
              </div>
            </div>

            <div>
              <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                <span>{t.transactions.types.transfer}</span>
                <span className="font-mono-nums">{formatBDT(totals.transfers, lang)}</span>
              </div>
              <div className="h-4 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-hidden">
                <div
                  className="h-full bg-[#1D4ED8] rounded-lg transition-all"
                  style={{ width: `${Math.min(100, (totals.transfers / maxFlow) * 100)}%` }}
                />
              </div>
            </div>
          </div>
        </section>

        {/* Account Distribution */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">{t.reports.accountDistribution}</h2>
          {accountBalancesByType.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.accounts.noAccounts}</p>
          ) : (
            <div className="space-y-3.5">
              {accountBalancesByType.map(([type, bal]) => {
                const pct = Math.max(0, (bal / totalAccountsBalance) * 100);
                const label = t.accounts.types[type as keyof typeof t.accounts.types] || type;
                return (
                  <div key={type}>
                    <div className="flex justify-between text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                      <span>{label}</span>
                      <span className="font-mono-nums">
                        {formatBDT(bal, lang, false)} ({pct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div className="h-full bg-[#0A192F] dark:bg-[#1D4ED8] rounded-full" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Expense Breakdown */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-4">{t.reports.categoryBreakdown}</h2>
          {expenseCategories.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {expenseCategories.map(([cat, amt]) => (
                <div key={cat} className="py-3 flex items-center justify-between text-sm">
                  <span className="text-slate-700 dark:text-slate-300 font-medium">{cat}</span>
                  <span className="font-mono-nums font-semibold text-slate-900 dark:text-white">{formatBDT(amt, lang)}</span>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Member Contributions */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <h2 className="font-display text-base font-bold text-slate-900 dark:text-white mb-4">{t.reports.memberContributions}</h2>
          {memberDeposits.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {memberDeposits.map((item) => (
                <div key={item.userId} className="py-3 flex items-center justify-between text-sm">
                  <span className="text-slate-700 dark:text-slate-300 font-medium">{item.name}</span>
                  <span className="font-mono-nums font-semibold text-emerald-700 dark:text-emerald-400">{formatBDT(item.amount, lang)}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
