import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, AlertTriangle, Clock } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { Account, Business, Transaction, TransactionType } from '../../types/fundmate';
import { submitTransaction } from '../../services/fundmateApi';
import { formatBDT, getTodayDhakaISO } from '../../utils/formatters';
import { validateTransactionSubmission } from '../../utils/financialCalculations';
import { Modal } from '../common/Modal';
import { formatSupabaseError } from '../../utils/supabaseError';

interface TransactionModalProps {
  open: boolean;
  onClose: () => void;
  supabase: SupabaseClient;
  groupId: string;
  userId: string;
  accounts: Account[];
  businesses: Business[];
  transactions?: Transaction[];
  initialType?: TransactionType;
  onSuccess: () => Promise<void> | void;
}

const TX_TYPES: TransactionType[] = ['deposit', 'income', 'expense', 'transfer'];

const DEFAULT_CATEGORIES: Record<TransactionType, string[]> = {
  deposit: ['Monthly Contribution', 'Capital Share', 'Emergency Fund', 'Other Deposit'],
  income: ['Profit Share', 'Commission', 'Dividend', 'Service Revenue', 'Other Income'],
  expense: ['Operations', 'Utilities', 'Rent', 'Supplies', 'Travel', 'Maintenance', 'Other Expense'],
  transfer: ['Internal Transfer', 'Wallet Top-up', 'Bank Deposit', 'Cash Withdrawal'],
};

export function TransactionModal({
  open,
  onClose,
  supabase,
  groupId,
  userId,
  accounts,
  businesses,
  transactions = [],
  initialType = 'deposit',
  onSuccess,
}: TransactionModalProps) {
  const { lang, t } = useLanguage();
  const [type, setType] = useState<TransactionType>(initialType);
  const [accountId, setAccountId] = useState('');
  const [toAccountId, setToAccountId] = useState('');
  const [businessId, setBusinessId] = useState('');
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState(DEFAULT_CATEGORIES[initialType][0]);
  const [transactionDate, setTransactionDate] = useState(getTodayDhakaISO());
  const [description, setDescription] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmDuplicate, setConfirmDuplicate] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const prevOpenRef = useRef(false);

  const activeAccounts = useMemo(() => accounts.filter((a) => a.is_active !== false), [accounts]);

  useEffect(() => {
    const justOpened = open && !prevOpenRef.current;
    prevOpenRef.current = open;
    if (justOpened) {
      const firstAcc = activeAccounts[0] || accounts[0];
      const secondAcc = activeAccounts[1] || accounts.find((a) => a.id !== firstAcc?.id) || firstAcc;
      setType(initialType);
      setCategory(DEFAULT_CATEGORIES[initialType][0]);
      setTransactionDate(getTodayDhakaISO());
      setAccountId(firstAcc?.id || '');
      setToAccountId(secondAcc?.id || '');
      setConfirmDuplicate(false);
      setError(null);
    } else if (open) {
      if (!accountId && (activeAccounts[0]?.id || accounts[0]?.id)) {
        setAccountId(activeAccounts[0]?.id || accounts[0]?.id || '');
      }
      if (!toAccountId && (activeAccounts[1]?.id || accounts[1]?.id || accounts[0]?.id)) {
        setToAccountId(activeAccounts[1]?.id || accounts[1]?.id || accounts[0]?.id || '');
      }
    }
  }, [open, initialType, accounts, activeAccounts, accountId, toAccountId]);

  useEffect(() => {
    setConfirmDuplicate(false);
  }, [type, accountId, toAccountId, amount, transactionDate, referenceNo, open]);

  const numericAmount = useMemo(() => {
    const parsed = parseFloat(amount);
    return Number.isFinite(parsed) ? parsed : NaN;
  }, [amount]);

  const liveValidation = useMemo(() => {
    if (!open || !accountId || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      return null;
    }
    return validateTransactionSubmission({
      accounts,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : null,
      type,
      amount: numericAmount,
      transactionDate,
      referenceNo,
      existingTransactions: transactions,
    });
  }, [open, accounts, accountId, toAccountId, type, numericAmount, transactionDate, referenceNo, transactions]);

  const selectedSourceAccount = useMemo(
    () => accounts.find((a) => a.id === accountId) || null,
    [accounts, accountId]
  );

  const handleTypeChange = (nextType: TransactionType) => {
    setType(nextType);
    setCategory(DEFAULT_CATEGORIES[nextType][0]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);

    const validation = validateTransactionSubmission({
      accounts,
      accountId,
      toAccountId: type === 'transfer' ? toAccountId : null,
      type,
      amount: numericAmount,
      transactionDate,
      referenceNo,
      existingTransactions: transactions,
    });

    if (!validation.ok) {
      switch (validation.errorCode) {
        case 'missing_account':
          setError(
            lang === 'bn'
              ? 'অনুগ্রহ করে প্রথমে একটি অ্যাকাউন্ট তৈরি বা নির্বাচন করুন।'
              : 'Please create or select an account first.'
          );
          return;
        case 'inactive_account':
          setError(
            lang === 'bn'
              ? 'নির্বাচিত অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয়। সক্রিয় অ্যাকাউন্ট নির্বাচন করুন।'
              : 'The selected account is inactive. Please choose an active account.'
          );
          return;
        case 'amount_too_large':
          setError(
            lang === 'bn'
              ? 'পরিমাণটি অনুমোদিত সর্বোচ্চ সীমা অতিক্রম করেছে।'
              : 'Entered amount exceeds the maximum supported limit.'
          );
          return;
        case 'same_transfer_account':
        case 'missing_destination_account':
          setError(
            lang === 'bn'
              ? 'ট্রান্সফারের জন্য উৎস ও গন্তব্য অ্যাকাউন্ট ভিন্ন হতে হবে।'
              : 'Destination account must differ from source account.'
          );
          return;
        case 'invalid_date':
          setError(lang === 'bn' ? 'সঠিক তারিখ নির্বাচন করুন।' : 'Please select a valid transaction date.');
          return;
        default:
          setError(lang === 'bn' ? '৳০-এর বেশি সঠিক পরিমাণ দিন।' : 'Enter a valid amount greater than ৳0.');
          return;
      }
    }

    if (validation.warningCodes.includes('possible_duplicate') && !confirmDuplicate) {
      setConfirmDuplicate(true);
      return;
    }

    const selectedBusiness = businessId ? businesses.find((b) => b.id === businessId) : undefined;
    setSaving(true);
    try {
      await submitTransaction(supabase, {
        groupId,
        accountId,
        toAccountId: type === 'transfer' ? toAccountId : null,
        businessId: businessId || null,
        businessName: selectedBusiness?.name || null,
        type,
        category,
        amount: numericAmount,
        description,
        referenceNo,
        transactionDate,
        userId,
      });

      setAmount('');
      setDescription('');
      setReferenceNo('');
      setBusinessId('');
      setConfirmDuplicate(false);
      await Promise.resolve(onSuccess());
      onClose();
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to submit transaction.'));
    } finally {
      setSaving(false);
    }
  };

  const hasInsufficientBalance = liveValidation?.warningCodes.includes('insufficient_balance') ?? false;
  const hasDuplicateWarning = liveValidation?.warningCodes.includes('possible_duplicate') ?? false;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={t.transactions.newTransaction}
      subtitle={t.dashboard.pendingNotice}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {TX_TYPES.map((txType) => (
            <button
              key={txType}
              type="button"
              onClick={() => handleTypeChange(txType)}
              className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-xs font-medium transition-colors ${
                type === txType
                  ? 'bg-[#0A192F] dark:bg-[#1D4ED8] text-white border-[#0A192F] dark:border-[#1D4ED8]'
                  : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-700'
              }`}
            >
              {t.transactions.types[txType]}
            </button>
          ))}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="tx-account" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {type === 'transfer' ? t.transactions.fromAccount : t.transactions.account}
            </label>
            <select
              id="tx-account"
              required
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id} disabled={acc.is_active === false}>
                  {acc.name} ({t.accounts.types[acc.account_type]})
                  {acc.is_active === false ? ` · ${t.common.inactive}` : ''}
                </option>
              ))}
            </select>
          </div>

          {type === 'transfer' ? (
            <div>
              <label htmlFor="tx-to-account" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.transactions.toAccount}
              </label>
              <select
                id="tx-to-account"
                required
                value={toAccountId}
                onChange={(e) => setToAccountId(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id} disabled={acc.is_active === false}>
                    {acc.name} ({t.accounts.types[acc.account_type]})
                    {acc.is_active === false ? ` · ${t.common.inactive}` : ''}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div>
              <label htmlFor="tx-category" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
                {t.transactions.category}
              </label>
              <select
                id="tx-category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
              >
                {DEFAULT_CATEGORIES[type].map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="tx-amount" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.amount}
            </label>
            <input
              id="tx-amount"
              type="number"
              step="0.01"
              min="1"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="5000.00"
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>

          <div>
            <label htmlFor="tx-date" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.transactions.date}
            </label>
            <input
              id="tx-date"
              type="date"
              required
              value={transactionDate}
              onChange={(e) => setTransactionDate(e.target.value)}
              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 font-mono-nums text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            />
          </div>
        </div>

        {businesses.length > 0 && type !== 'transfer' && (
          <div>
            <label htmlFor="tx-business" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
              {t.nav.businesses} ({lang === 'bn' ? 'ঐচ্ছিক' : 'Optional'})
            </label>
            <select
              id="tx-business"
              value={businessId}
              onChange={(e) => setBusinessId(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
            >
              <option value="">{lang === 'bn' ? 'সাধারণ গ্রুপ তহবিল' : 'General Group Fund'}</option>
              {businesses.map((biz) => (
                <option key={biz.id} value={biz.id}>
                  {biz.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="tx-ref" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
            {t.transactions.reference}
          </label>
          <input
            id="tx-ref"
            type="text"
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
            placeholder="TrxID / Voucher # (No PINs or OTPs)"
            className="w-full h-11 px-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>

        <div>
          <label htmlFor="tx-desc" className="block text-sm font-medium text-slate-800 dark:text-slate-200 mb-1.5">
            {t.transactions.description}
          </label>
          <textarea
            id="tx-desc"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Monthly group deposit or expense purpose"
            className="w-full p-3.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#1D4ED8]"
          />
        </div>

        {hasInsufficientBalance && selectedSourceAccount && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 flex items-start gap-2 text-xs text-amber-800 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {lang === 'bn'
                ? `সতর্কতা: "${selectedSourceAccount.name}" অ্যাকাউন্টের বর্তমান ব্যালেন্স (${formatBDT(
                    selectedSourceAccount.balance,
                    lang
                  )}) এই পরিমাণের চেয়ে কম।`
                : `Warning: "${selectedSourceAccount.name}" currently holds ${formatBDT(
                    selectedSourceAccount.balance,
                    lang
                  )}, which is less than this amount.`}
            </span>
          </div>
        )}

        {hasDuplicateWarning && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 flex items-start gap-2 text-xs text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {confirmDuplicate
                ? lang === 'bn'
                  ? 'সম্ভাব্য ডুপ্লিকেট লেনদেন শনাক্ত হয়েছে। নিশ্চিত হলে নিচের "নিশ্চিত করে জমা দিন" বোতামে আবার ক্লিক করুন।'
                  : 'Possible duplicate entry detected. Click "Submit Anyway" below if you are sure this is a separate transaction.'
                : lang === 'bn'
                  ? 'একই অ্যাকাউন্ট, তারিখ বা রেফারেন্সে সাম্প্রতিক অনুরূপ লেনদেন পাওয়া গেছে।'
                  : 'A matching recent or pending entry exists for this account, amount, and date/reference.'}
            </span>
          </div>
        )}

        <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 flex items-center gap-2 text-xs text-amber-800 dark:text-amber-300">
          <Clock className="w-4 h-4 shrink-0" />
          <span>{t.dashboard.pendingNotice}</span>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 flex items-start gap-2 text-xs text-red-700 dark:text-red-300">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {t.common.cancel}
          </button>
          <button
            type="submit"
            disabled={saving}
            className={`min-h-[44px] px-5 py-2 rounded-xl disabled:opacity-60 text-white text-sm font-medium ${
              confirmDuplicate
                ? 'bg-amber-600 hover:bg-amber-700'
                : 'bg-[#0A192F] hover:bg-[#163461] dark:bg-[#1D4ED8] dark:hover:bg-blue-600'
            }`}
          >
            {saving
              ? t.common.loading
              : confirmDuplicate
                ? lang === 'bn'
                  ? 'নিশ্চিত করে জমা দিন'
                  : 'Submit Anyway'
                : t.transactions.submitEntry}
          </button>
        </div>
      </form>
    </Modal>
  );
}

