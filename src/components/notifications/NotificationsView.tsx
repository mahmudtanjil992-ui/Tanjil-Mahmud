import { useMemo, useState } from 'react';
import { AlertCircle, Bell, CheckCheck, Search, Trash2 } from 'lucide-react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useLanguage } from '../../i18n/LanguageContext';
import type { AppTab, NotificationItem } from '../../types/fundmate';
import { formatDhakaDateTime } from '../../utils/formatters';
import { deleteNotification, markAllNotificationsRead, markNotificationRead } from '../../services/fundmateApi';
import { formatSupabaseError } from '../../utils/supabaseError';

interface NotificationsViewProps {
  supabase: SupabaseClient;
  userId: string;
  notifications: NotificationItem[];
  onNavigate: (tab: AppTab) => void;
  onRefresh: () => Promise<void> | void;
}

function targetTabForNotification(type: NotificationItem['type']): AppTab {
  switch (type) {
    case 'member_request':
      return 'members';
    case 'loan':
      return 'loans';
    case 'savings':
      return 'savings';
    case 'approval':
    case 'transaction':
      return 'transactions';
    default:
      return 'dashboard';
  }
}

export function NotificationsView({
  supabase,
  userId,
  notifications,
  onNavigate,
  onRefresh,
}: NotificationsViewProps) {
  const { lang, t } = useLanguage();
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [search, setSearch] = useState('');
  const [busyAll, setBusyAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  const visibleNotifications = useMemo(() => {
    const q = search.trim().toLowerCase();
    return notifications.filter((n) => {
      if (filter === 'unread' && n.is_read) return false;
      if (!q) return true;
      return `${n.title} ${n.message}`.toLowerCase().includes(q);
    });
  }, [notifications, filter, search]);

  const handleMarkAll = async () => {
    setError(null);
    setBusyAll(true);
    try {
      await markAllNotificationsRead(supabase, userId);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to update notifications.'));
    } finally {
      setBusyAll(false);
    }
  };

  const handleMarkOne = async (id: string) => {
    setError(null);
    setBusyId(id);
    try {
      await markNotificationRead(supabase, id);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to mark notification read.'));
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteOne = async (id: string) => {
    setError(null);
    setBusyId(id);
    try {
      await deleteNotification(supabase, id);
      await Promise.resolve(onRefresh());
    } catch (err) {
      setError(formatSupabaseError(err, lang, 'Unable to delete notification.'));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">{t.notifications.title}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">{t.notifications.subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.common.search}
              aria-label={t.common.search}
              className="h-10 pl-9 pr-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg ${
                filter === 'all'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t.transactions.filterAll} ({notifications.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('unread')}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-lg ${
                filter === 'unread'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {lang === 'bn' ? 'অপঠিত' : 'Unread'} ({unreadCount})
            </button>
          </div>

          {unreadCount > 0 && (
            <button
              type="button"
              disabled={busyAll}
              onClick={handleMarkAll}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-800 dark:text-slate-200 inline-flex items-center gap-2 whitespace-nowrap"
            >
              <CheckCheck className="w-4 h-4 text-[#0A192F] dark:text-blue-400" />
              <span>{t.notifications.markAllRead}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 flex items-start gap-2.5 text-sm text-red-700 dark:text-red-300">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden">
        {visibleNotifications.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <Bell className="w-7 h-7 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm text-slate-500 dark:text-slate-400">{t.notifications.empty}</p>
          </div>
        ) : (
          visibleNotifications.map((item) => (
            <div
              key={item.id}
              className={`p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                item.is_read ? 'bg-white dark:bg-slate-900' : 'bg-blue-50/40 dark:bg-blue-950/30'
              }`}
            >
              <button
                type="button"
                onClick={() => onNavigate(targetTabForNotification(item.type))}
                className="text-left min-w-0 flex-1"
              >
                <p className="text-sm font-bold text-slate-900 dark:text-white hover:text-[#1D4ED8] dark:hover:text-blue-400 transition-colors">
                  {item.title}
                </p>
                <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{item.message}</p>
                <p className="text-xs text-slate-400 dark:text-slate-500 mt-1">{formatDhakaDateTime(item.created_at, lang)}</p>
              </button>

              <div className="flex items-center gap-2 self-start sm:self-center">
                {!item.is_read ? (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleMarkOne(item.id)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap"
                  >
                    {t.notifications.markRead}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busyId === item.id}
                    onClick={() => handleDeleteOne(item.id)}
                    aria-label={t.common.delete}
                    className="min-h-[38px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50 text-slate-500 dark:text-slate-400"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
