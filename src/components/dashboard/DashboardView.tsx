import {
  ArrowDownLeft,
  ArrowLeftRight,
  ArrowUpRight,
  Briefcase,
  CheckCircle2,
  Clock,
  Landmark,
  PiggyBank,
  Smartphone,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type {
  Account,
  AccountType,
  AppTab,
  Business,
  BusinessTransaction,
  Loan,
  MemberRole,
  SavingsGoal,
  Transaction,
  TransactionType,
} from '../../types/fundmate';
import { formatBDT, formatDhakaDate } from '../../utils/formatters';
import {
  calculateBusinessMetrics,
  roundCurrency,
  summarizeApprovedLedger,
  summarizeLoans,
} from '../../utils/financialCalculations';
import { TransactionStatusText } from '../common/StatusText';

interface DashboardViewProps {
  groupName: string;
  inviteCode: string | null;
  currentUserRole: MemberRole;
  newlyCreatedGroupName?: string | null;
  onDismissCreatedNotice?: () => void;
  accounts: Account[];
  transactions: Transaction[];
  businesses: Business[];
  businessTransactions: BusinessTransaction[];
  savingsGoals: SavingsGoal[];
  loans: Loan[];
  canApprove: boolean;
  onNavigate: (tab: AppTab) => void;
  onQuickTransaction: (type: TransactionType) => void;
}

function getAccountIcon(type: AccountType) {
  switch (type) {
    case 'bank':
      return Landmark;
    case 'bkash':
    case 'nagad':
    case 'rocket':
      return Smartphone;
    default:
      return Wallet;
  }
}

export function DashboardView({
  groupName,
  inviteCode,
  currentUserRole,
  newlyCreatedGroupName,
  onDismissCreatedNotice,
  accounts,
  transactions,
  businesses,
  businessTransactions,
  savingsGoals,
  loans,
  canApprove,
  onNavigate,
  onQuickTransaction,
}: DashboardViewProps) {
  const { lang, t } = useLanguage();
  const roleLabel = t.members.roles[currentUserRole] || currentUserRole;

  const totalApprovedBalance = roundCurrency(
    accounts.reduce((sum, acc) => sum + Number(acc.balance || 0), 0)
  );
  const pendingTransactions = transactions.filter((tx) => tx.status === 'pending');

  const nowDhakaMonth = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());

  const monthSummary = summarizeApprovedLedger(
    transactions,
    `${nowDhakaMonth}-01`,
    `${nowDhakaMonth}-31`
  );
  const monthlyInflow = monthSummary.inflow;
  const monthlyOutflow = monthSummary.outflow;

  const bizMetrics = calculateBusinessMetrics(businessTransactions);
  const totalSaved = roundCurrency(
    savingsGoals.reduce((sum, g) => sum + Number(g.current_amount || 0), 0)
  );
  const totalSavingsTarget = roundCurrency(
    savingsGoals.reduce((sum, g) => sum + Number(g.target_amount || 0), 0)
  );
  const loanSummary = summarizeLoans(loans);

  return (
    <div className="space-y-6">
      {newlyCreatedGroupName && (
        <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between gap-3 text-sm text-emerald-900 dark:text-emerald-200">
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <span>
              <span className="font-semibold">{newlyCreatedGroupName}</span>
              {' · '}
              <span>{t.members.role}: </span>
              <span className="font-semibold">{roleLabel}</span>
            </span>
          </div>
          {onDismissCreatedNotice && (
            <button
              type="button"
              onClick={onDismissCreatedNotice}
              aria-label={t.common.close}
              className="p-1 rounded-lg text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/50"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      )}

      {/* Primary Hero Balance Strip — Single Dominant Anchor */}
      <section className="bg-[#0A192F] dark:bg-slate-900 border border-[#0A192F] dark:border-slate-800 text-white rounded-2xl p-6 sm:p-8">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
          <div>
            <p className="text-xs font-medium text-blue-200">
              {groupName}
              {' · '}
              <span className="text-white font-semibold">{roleLabel}</span>
              {inviteCode ? ` · ${inviteCode}` : ''} · {t.timezoneLabel}
            </p>
            <p className="text-sm text-slate-300 mt-3">{t.dashboard.totalApprovedBalance}</p>
            <h1 className="font-mono-nums text-3xl sm:text-5xl font-bold tracking-tight text-white mt-1">
              {formatBDT(totalApprovedBalance, lang)}
            </h1>
            <p className="text-xs text-slate-300 mt-3 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-300 shrink-0" />
              <span>{t.dashboard.pendingNotice}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onQuickTransaction('deposit')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-[#1D4ED8] hover:bg-blue-600 text-white text-sm font-medium transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <ArrowDownLeft className="w-4 h-4" />
              <span>{t.dashboard.quickDeposit}</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickTransaction('expense')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <ArrowUpRight className="w-4 h-4" />
              <span>{t.dashboard.quickExpense}</span>
            </button>
            <button
              type="button"
              onClick={() => onQuickTransaction('transfer')}
              className="min-h-[44px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-sm font-medium transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <ArrowLeftRight className="w-4 h-4" />
              <span>{t.dashboard.quickTransfer}</span>
            </button>
          </div>
        </div>

        {/* 3-Metric Ledger Summary Bar */}
        <div className="mt-7 pt-6 border-t border-white/15 grid grid-cols-1 sm:grid-cols-3 gap-5">
          <div>
            <p className="text-xs text-slate-300">{t.dashboard.monthlyInflow}</p>
            <p className="font-mono-nums text-xl font-semibold text-emerald-300 mt-1">
              {formatBDT(monthlyInflow, lang)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-300">{t.dashboard.monthlyOutflow}</p>
            <p className="font-mono-nums text-xl font-semibold text-rose-300 mt-1">
              {formatBDT(monthlyOutflow, lang)}
            </p>
          </div>
          <div>
            <p className="text-xs text-slate-300">{t.dashboard.pendingApprovals}</p>
            <button
              type="button"
              onClick={() => onNavigate(canApprove ? 'admin' : 'transactions')}
              className="font-mono-nums text-xl font-semibold text-amber-300 mt-1 hover:underline text-left"
            >
              {pendingTransactions.length}
            </button>
          </div>
        </div>
      </section>

      {/* Main Two-Column Grid: Accounts + Recent Ledger */}
      <div className="grid lg:grid-cols-12 gap-6">
        {/* Group Accounts List */}
        <section className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {t.dashboard.accountsOverview}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('accounts')}
              className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              {t.dashboard.viewAll}
            </button>
          </div>

          {accounts.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">{t.accounts.noAccounts}</p>
              <button
                type="button"
                onClick={() => onNavigate('accounts')}
                className="mt-3 min-h-[40px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium"
              >
                {t.accounts.addAccount}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {accounts.map((acc) => {
                const Icon = getAccountIcon(acc.account_type);
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => onNavigate('accounts')}
                    className="w-full py-3.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/60 rounded-lg px-1.5 -mx-1.5 transition-colors"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-slate-800 text-[#0A192F] dark:text-blue-300 flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">{acc.name}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {t.accounts.types[acc.account_type] || acc.account_type}
                          {acc.account_number_masked ? ` · ${acc.account_number_masked}` : ''}
                        </p>
                      </div>
                    </div>
                    <p className="font-mono-nums text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                      {formatBDT(acc.balance, lang)}
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Recent Transactions */}
        <section className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6">
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
              {t.dashboard.recentTransactions}
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('transactions')}
              className="text-xs font-medium text-[#1D4ED8] dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              {t.dashboard.viewAll}
            </button>
          </div>

          {transactions.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">{t.transactions.noTransactions}</p>
              <button
                type="button"
                onClick={() => onQuickTransaction('deposit')}
                className="mt-3 min-h-[40px] px-4 py-2 rounded-xl bg-[#0A192F] dark:bg-[#1D4ED8] text-white text-xs font-medium"
              >
                {t.transactions.newTransaction}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {transactions.slice(0, 7).map((tx) => {
                const isCredit = tx.type === 'deposit' || tx.type === 'income';
                const isTransfer = tx.type === 'transfer';
                return (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() => onNavigate('transactions')}
                    className="w-full py-3.5 flex items-center justify-between gap-4 text-left hover:bg-slate-50/80 dark:hover:bg-slate-800/60 rounded-lg px-1.5 -mx-1.5 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {tx.description || tx.category}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        <span>{t.transactions.types[tx.type]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{formatDhakaDate(tx.transaction_date, lang)}</span>
                        <span aria-hidden="true">·</span>
                        <TransactionStatusText status={tx.status} />
                      </div>
                    </div>

                    <p
                      className={`font-mono-nums text-sm font-semibold whitespace-nowrap ${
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
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>

      {/* Bottom Summary Strip: Businesses, Savings, Loans */}
      <div className="grid md:grid-cols-3 gap-6">
        <button
          type="button"
          onClick={() => onNavigate('businesses')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-6 transition-colors"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.businessSummary}
            </span>
            <Briefcase className="w-4 h-4 text-[#0A192F] dark:text-blue-400" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatBDT(bizMetrics.netProfit, lang)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {businesses.length} {t.nav.businesses} · {t.businesses.revenue}:{' '}
            {formatBDT(bizMetrics.approvedIncome, lang, false)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('savings')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-6 transition-colors"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.savingsProgress}
            </span>
            <PiggyBank className="w-4 h-4 text-[#0A192F] dark:text-blue-400" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatBDT(totalSaved, lang)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {t.savings.targetAmount}: {formatBDT(totalSavingsTarget, lang, false)}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('loans')}
          className="text-left bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700 rounded-2xl p-6 transition-colors"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              {t.dashboard.activeLoans}
            </span>
            <Landmark className="w-4 h-4 text-[#0A192F] dark:text-blue-400" />
          </div>
          <p className="font-mono-nums text-2xl font-bold text-slate-900 dark:text-slate-100">
            {formatBDT(loanSummary.receivable, lang)}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
            {t.loans.taken}: {formatBDT(loanSummary.payable, lang, false)}
          </p>
        </button>
      </div>
    </div>
  );
}

