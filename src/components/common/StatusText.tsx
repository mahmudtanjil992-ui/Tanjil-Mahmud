import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import { useLanguage } from '../../i18n/LanguageContext';
import type { TransactionStatus } from '../../types/fundmate';

export function TransactionStatusText({ status }: { status: TransactionStatus }) {
  const { t } = useLanguage();

  if (status === 'approved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>{t.transactions.status.approved}</span>
      </span>
    );
  }

  if (status === 'rejected') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        <span>{t.transactions.status.rejected}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      <span>{t.transactions.status.pending}</span>
    </span>
  );
}
