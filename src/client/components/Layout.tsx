import React from 'react';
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

  const navItems: Array<{ id: NavTab; label: string }> = [
    { id: 'entries', label: t(locale, 'nav.entries') },
    { id: 'stats', label: t(locale, 'nav.stats') },
    { id: 'calendar', label: t(locale, 'nav.calendar') },
    { id: 'goals', label: t(locale, 'nav.goals') },
    { id: 'more', label: t(locale, 'nav.more') },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row bg-[var(--bg-canvas)] text-[var(--ink)]">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-52 md:fixed md:inset-y-0 border-r border-[var(--border)] hc-border bg-[var(--bg-canvas)] px-5 py-8 z-30">
        <div className="mb-8">
          <span className="font-serif font-medium text-[1.125rem] tracking-[-0.01em] text-[var(--ink)]">
            Journal
          </span>
        </div>

        <button type="button" onClick={onNewEntry} className="btn-primary w-full mb-8">
          {t(locale, 'action.newEntry')}
        </button>

        <nav aria-label="Primary" className="space-y-1 flex-1">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`w-full text-left py-2 pl-3 pr-2 text-sm border-l-2 transition cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] text-[var(--ink)] font-semibold'
                    : 'border-transparent text-[var(--ink-secondary)] hover:text-[var(--ink)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {(pendingOfflineCount > 0 || !isOnline || user?.hasPinLock) && (
          <div className="pt-4 border-t border-[var(--border)] space-y-2">
            {!isOnline && <div className="meta">Offline</div>}
            {pendingOfflineCount > 0 && (
              <button
                type="button"
                onClick={() => syncOfflineQueue()}
                className="btn-secondary w-full text-xs py-1.5"
              >
                Sync ({pendingOfflineCount})
              </button>
            )}
            {user?.hasPinLock && (
              <button
                type="button"
                onClick={lockNow}
                className="w-full text-left py-1.5 text-sm text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
              >
                Lock
              </button>
            )}
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 md:pl-52 pb-20 md:pb-12 min-h-screen">
        {/* Mobile Top Bar */}
        <header className="md:hidden sticky top-0 z-20 flex items-center justify-between px-4 py-3 bg-[var(--bg-canvas)] border-b border-[var(--border)] hc-border">
          <span className="font-serif font-medium text-[1.125rem] text-[var(--ink)]">Journal</span>
          <div className="flex items-center gap-2">
            {!isOnline && <span className="meta">Offline</span>}
            {pendingOfflineCount > 0 && (
              <button
                type="button"
                onClick={() => syncOfflineQueue()}
                className="btn-secondary py-1 px-2.5 text-xs"
              >
                Sync {pendingOfflineCount}
              </button>
            )}
            {user?.hasPinLock && (
              <button type="button" onClick={lockNow} className="btn-ghost py-1 px-2 text-xs">
                Lock
              </button>
            )}
            <button type="button" onClick={onNewEntry} className="btn-primary py-1.5 px-3 text-xs">
              {t(locale, 'action.newEntry')}
            </button>
          </div>
        </header>

        <div className="max-w-[760px] px-5 py-6 md:px-10 md:py-10">{children}</div>
      </main>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Primary"
        className="md:hidden fixed bottom-0 inset-x-0 z-30 bg-[var(--bg-canvas)] border-t border-[var(--border)] hc-border pb-safe"
      >
        <div className="grid grid-cols-5">
          {navItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => onSelectTab(item.id)}
                className={`py-3 text-xs border-t-2 -mt-px transition cursor-pointer ${
                  active
                    ? 'border-[var(--accent)] text-[var(--ink)] font-semibold'
                    : 'border-transparent text-[var(--ink-secondary)]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-16 md:bottom-6 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-[4px] bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] text-xs font-medium"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
