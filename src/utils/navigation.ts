import type { AppTab } from '../types/fundmate';

export const APP_TABS: readonly AppTab[] = [
  'dashboard',
  'accounts',
  'transactions',
  'businesses',
  'savings',
  'loans',
  'reports',
  'members',
  'admin',
  'notifications',
  'profile',
] as const;

export function isValidAppTab(value: string): value is AppTab {
  return (APP_TABS as readonly string[]).includes(value);
}

/**
 * Resolves the active AppTab from window.location.hash (e.g. `#/accounts` or `#accounts`)
 * or window.location.pathname (e.g. `/accounts`), defaulting to `'dashboard'`.
 */
export function resolveTabFromLocation(): AppTab {
  if (typeof window === 'undefined') return 'dashboard';

  const rawHash = window.location.hash.replace(/^#\/?/, '').split('?')[0].trim().toLowerCase();
  if (rawHash && isValidAppTab(rawHash)) {
    return rawHash;
  }

  const pathSegment = window.location.pathname.replace(/^\/+|\/+$/g, '').split('/')[0]?.toLowerCase() || '';
  if (pathSegment && isValidAppTab(pathSegment)) {
    return pathSegment;
  }

  return 'dashboard';
}

export function buildHashForTab(tab: AppTab): string {
  return `#/${tab}`;
}

export function navigateToTabHash(tab: AppTab, replace = false): void {
  if (typeof window === 'undefined') return;
  const targetHash = buildHashForTab(tab);
  if (window.location.hash === targetHash) return;

  if (replace) {
    window.history.replaceState(null, '', targetHash);
  } else {
    window.location.hash = targetHash;
  }
}

export function readStoredGroupId(userId: string): string {
  if (typeof window === 'undefined' || !userId) return '';
  try {
    return (window.localStorage.getItem(`fundmate_active_group_${userId}`) || '').trim();
  } catch {
    return '';
  }
}

export function writeStoredGroupId(userId: string, groupId: string): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    if (groupId) {
      window.localStorage.setItem(`fundmate_active_group_${userId}`, groupId);
    } else {
      window.localStorage.removeItem(`fundmate_active_group_${userId}`);
    }
  } catch {
    // ignore storage errors
  }
}
