import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { resolveTierColors } from '@shared/defaults';
import type {
  Activity,
  ActivityGroup,
  BootstrapPayload,
  GoalWithStats,
  Mood,
  MoodTier,
  NoteTemplate,
  UserProfile,
  UserSettings,
} from '@shared/types';
import { apiFetch } from '../lib/api';
import { flushOfflineQueue, listOfflineEntries } from '../lib/offlineQueue';

interface AppContextValue {
  loading: boolean;
  user: UserProfile | null;
  settings: UserSettings | null;
  moods: Mood[];
  activityGroups: ActivityGroup[];
  activities: Activity[];
  templates: NoteTemplate[];
  goals: GoalWithStats[];
  vapidPublicKey: string | null;
  tierColors: Record<MoodTier, string>;
  isDark: boolean;
  isOnline: boolean;
  pendingOfflineCount: number;
  isLocked: boolean;
  lockNow: () => void;
  unlockApp: () => void;
  refreshBootstrap: () => Promise<void>;
  logout: () => Promise<void>;
  updateSettings: (patch: Partial<Omit<UserSettings, 'userId' | 'updatedAt'>>) => Promise<void>;
  syncOfflineQueue: () => Promise<number>;
  toast: string | null;
  showToast: (message: string) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<BootstrapPayload | null>(null);
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [pendingOfflineCount, setPendingOfflineCount] = useState(0);
  const [isLocked, setIsLocked] = useState(false);
  const [isDark, setIsDark] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | null>(null);
  const lastActivityRef = useRef<number>(Date.now());

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const refreshBootstrap = useCallback(async () => {
    try {
      const payload = await apiFetch<BootstrapPayload>('/api/bootstrap');
      setData(payload);
    } catch {
      setData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
    listOfflineEntries().then((rows) => setPendingOfflineCount(rows.length)).catch(() => undefined);
  }, [refreshBootstrap]);

  // Apply theme, font-size, and high-contrast to <html>
  useEffect(() => {
    const settings = data?.settings;
    const html = document.documentElement;
    const fontSize = settings?.fontSize || 'md';
    html.setAttribute('data-font-size', fontSize);
    html.setAttribute('data-contrast', settings?.highContrast ? 'high' : 'normal');

    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const applyDark = () => {
      const dark =
        settings?.themeMode === 'dark' ||
        ((!settings || settings.themeMode === 'system') && mql.matches);
      html.classList.toggle('dark', dark);
      setIsDark(dark);
    };
    applyDark();
    mql.addEventListener('change', applyDark);
    return () => mql.removeEventListener('change', applyDark);
  }, [data?.settings]);

  // Auto-lock timer when PIN is configured
  useEffect(() => {
    const user = data?.user;
    if (!user?.hasPinLock) {
      setIsLocked(false);
      return;
    }
    const timeoutMs = (user.pinLockTimeoutMinutes || 5) * 60 * 1000;
    if (timeoutMs === 0) return;

    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    const events = ['pointerdown', 'keydown', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));

    const interval = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current > timeoutMs) {
        setIsLocked(true);
      }
    }, 15000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump));
      window.clearInterval(interval);
    };
  }, [data?.user]);

  const syncOfflineQueue = useCallback(async () => {
    const { synced, remaining } = await flushOfflineQueue(async (item) => {
      await apiFetch('/api/entries', {
        method: 'POST',
        body: JSON.stringify(item),
      });
    });
    setPendingOfflineCount(remaining);
    if (synced > 0) {
      showToast(`Synced ${synced} offline ${synced === 1 ? 'entry' : 'entries'}`);
      await refreshBootstrap();
    }
    return synced;
  }, [refreshBootstrap, showToast]);

  // Monitor online/offline status & auto-flush queue on reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      syncOfflineQueue().catch(() => undefined);
    };
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncOfflineQueue]);

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => undefined);
    setData(null);
    setIsLocked(false);
  }, []);

  const updateSettings = useCallback(
    async (patch: Partial<Omit<UserSettings, 'userId' | 'updatedAt'>>) => {
      const { settings } = await apiFetch<{ settings: UserSettings }>('/api/settings', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      setData((prev) => (prev ? { ...prev, settings } : prev));
    },
    []
  );

  const tierColors = useMemo(() => {
    if (!data?.settings) return resolveTierColors('default');
    return resolveTierColors(data.settings.colorPalette, data.settings.customTierColors);
  }, [data?.settings]);

  const value: AppContextValue = {
    loading,
    user: data?.user ?? null,
    settings: data?.settings ?? null,
    moods: data?.moods ?? [],
    activityGroups: data?.activityGroups ?? [],
    activities: data?.activities ?? [],
    templates: data?.templates ?? [],
    goals: data?.goals ?? [],
    vapidPublicKey: data?.vapidPublicKey ?? null,
    tierColors,
    isDark,
    isOnline,
    pendingOfflineCount,
    isLocked,
    lockNow: () => setIsLocked(true),
    unlockApp: () => {
      lastActivityRef.current = Date.now();
      setIsLocked(false);
    },
    refreshBootstrap,
    logout,
    updateSettings,
    syncOfflineQueue,
    toast,
    showToast,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
