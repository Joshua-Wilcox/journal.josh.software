import React from 'react';
import {
  BookOpen,
  BarChart3,
  CalendarDays,
  Target,
  MoreHorizontal,
  Plus,
  WifiOff,
  RefreshCw,
  Lock,
  Sparkles,
} from 'lucide-react';
import { t } from '@shared/i18n';
import { useApp } from '../context/AppContext';

export type NavTab = 'entries' | 'stats' | 'calendar' | 'goals' | 'more';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  onNewEntry: () => void;
  children: React.ReactNode;
}

export function Layout({ activeTab, onSelectTab, onNewEntry, children }: LayoutProps) {
  const { user, settings, isOnline, pendingOfflineCount, syncOfflineQueue, lockNow, toast } = useApp();
  const locale = settings?.locale || 'en';

  const navItems: Array<{ id: NavTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'entries', label: t(locale, 'nav.entries'), icon: BookOpen },
    { id: 'stats', label: t(locale, 'nav.stats'), icon: BarChart3 },
    { id: 'calendar', label: t(locale, 'nav.calendar'), icon: CalendarDays },
    { id: 'goals', label: t(locale, 'nav.goals'), icon: Target },
    { id: 'more', label: t(locale, 'nav.more'), icon: MoreHorizontal },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 md:fixed md:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 z-30">
        <div className="flex items-center gap-2.5 px-2 py-1 mb-6">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-emerald-500 to-sky-500 text-white flex items-center justify-center shadow">
            <Sparkles className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="font-bold text-sm leading-tight truncate">Daylio Cloud</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{user?.email}</div>
          </div>
        </div>

        <button
          type="button"
          onClick={onNewEntry}
          className="w-full mb-5 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-sm flex items-center justify-center gap-2 shadow-md shadow-emerald-600/20 transition cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          {t(locale, 'action.newEntry')}
        </button>

        <nav className="space-y-1 flex-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition cursor-pointer ${
                  active
                    ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 font-semibold'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
          {!isOnline && (
            <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 text-xs font-medium">
              <WifiOff className="w-3.5 h-3.5" /> Offline mode
            </div>
          )}
          {pendingOfflineCount > 0 && (
            <button
              type="button"
              onClick={() => syncOfflineQueue()}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-xl bg-sky-50 dark:bg-sky-950/50 text-sky-700 dark:text-sky-300 text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Sync {pendingOfflineCount} pending
            </button>
          )}
          {user?.hasPinLock && (
            <button
              type="button"
              onClick={lockNow}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-medium text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" /> Lock Diary
            </button>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 md:pl-64 pb-24 md:pb-8 min-h-screen">
        {/* Mobile status banner if offline or PIN lock active */}
        <div className="md:hidden sticky top-0 z-20 flex items-center justify-between px-4 py-3 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-emerald-500 to-sky-500 text-white flex items-center justify-center">
              <Sparkles className="w-4 h-4" />
            </div>
            <span className="font-bold text-sm">Daylio Cloud</span>
          </div>
          <div className="flex items-center gap-2">
            {!isOnline && (
              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300 text-[11px] font-semibold">
                <WifiOff className="w-3 h-3" /> Offline
              </span>
            )}
            {pendingOfflineCount > 0 && (
              <button
                type="button"
                onClick={() => syncOfflineQueue()}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-full bg-sky-100 dark:bg-sky-950 text-sky-700 dark:text-sky-300 text-[11px] font-semibold"
              >
                <RefreshCw className="w-3 h-3" /> {pendingOfflineCount}
              </button>
            )}
            {user?.hasPinLock && (
              <button
                type="button"
                onClick={lockNow}
                aria-label="Lock Diary"
                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300"
              >
                <Lock className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        <div className="max-w-4xl mx-auto px-4 py-5 md:px-8 md:py-7">{children}</div>
      </main>

      {/* Mobile Floating Check-In Button */}
      <button
        type="button"
        onClick={onNewEntry}
        aria-label="New Entry"
        className="md:hidden fixed right-4 bottom-20 z-30 w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white shadow-xl shadow-emerald-600/30 flex items-center justify-center cursor-pointer"
      >
        <Plus className="w-7 h-7" />
      </button>

      {/* Mobile Bottom Navigation */}
      <nav className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 pb-safe">
        <div className="grid grid-cols-5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`py-2.5 flex flex-col items-center gap-0.5 text-[11px] font-medium cursor-pointer ${
                  active ? 'text-emerald-600 dark:text-emerald-400 font-semibold' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Global Toast */}
      {toast && (
        <div className="fixed bottom-24 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2.5 rounded-2xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold shadow-xl">
          {toast}
        </div>
      )}
    </div>
  );
}
