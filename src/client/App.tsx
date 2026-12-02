import React, { useEffect, useState } from 'react';
import type { Entry } from '@shared/types';
import { AppProvider, useApp } from './context/AppContext';
import { AuthScreen } from './components/AuthScreen';
import { LockScreen } from './components/LockScreen';
import { Layout, type NavTab } from './components/Layout';
import { EntriesView } from './components/EntriesView';
import { CalendarView } from './components/CalendarView';
import { StatsView } from './components/StatsView';
import { GoalsView } from './components/GoalsView';
import { MoreView, type MoreSection } from './components/MoreView';
import { EntryModal } from './components/EntryModal';

function JournalShell() {
  const { loading, user, isLocked, refreshBootstrap } = useApp();
  const [activeTab, setActiveTab] = useState<NavTab>('entries');
  const [moreSection, setMoreSection] = useState<MoreSection>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<Entry | null>(null);
  const [modalDefaultDate, setModalDefaultDate] = useState<string | undefined>(undefined);
  const [refreshSignal, setRefreshSignal] = useState(0);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab && ['entries', 'stats', 'calendar', 'goals', 'more'].includes(tab)) {
      setActiveTab(tab as NavTab);
    }
    if (params.get('action') === 'new-entry') {
      setModalOpen(true);
    }
  }, []);

  useEffect(() => {
    if (!user) return;
    const params = new URLSearchParams(window.location.search);
    const returnTo = params.get('returnTo');
    if (
      returnTo &&
      ((returnTo.startsWith('/oauth/') && !returnTo.startsWith('//')) ||
        returnTo.startsWith(window.location.origin + '/oauth/'))
    ) {
      window.location.href = returnTo;
    }
  }, [user]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg-canvas)] text-[var(--ink-secondary)] text-sm">
        Loading…
      </div>
    );
  }

  if (!user) return <AuthScreen />;

  const openNewEntry = (defaultDate?: string) => {
    setEditingEntry(null);
    setModalDefaultDate(defaultDate);
    setModalOpen(true);
  };

  const openEditEntry = (entry: Entry) => {
    setEditingEntry(entry);
    setModalDefaultDate(undefined);
    setModalOpen(true);
  };

  return (
    <>
      {isLocked && <LockScreen />}
      <Layout
        activeTab={activeTab}
        onSelectTab={(tab) => {
          setActiveTab(tab);
          if (tab !== 'more') setMoreSection(null);
        }}
        onNewEntry={() => openNewEntry()}
      >
        {activeTab === 'entries' && (
          <EntriesView
            refreshSignal={refreshSignal}
            onEditEntry={openEditEntry}
            onNewEntry={openNewEntry}
          />
        )}
        {activeTab === 'stats' && <StatsView refreshSignal={refreshSignal} />}
        {activeTab === 'calendar' && (
          <CalendarView
            refreshSignal={refreshSignal}
            onEditEntry={openEditEntry}
            onNewEntry={openNewEntry}
          />
        )}
        {activeTab === 'goals' && <GoalsView />}
        {activeTab === 'more' && (
          <MoreView
            section={moreSection}
            onSelectSection={setMoreSection}
            onOpenEntry={openEditEntry}
          />
        )}
      </Layout>

      {modalOpen && (
        <EntryModal
          existingEntry={editingEntry}
          defaultDate={modalDefaultDate}
          onClose={() => setModalOpen(false)}
          onSaved={() => {
            setRefreshSignal((n) => n + 1);
            refreshBootstrap();
          }}
          onOpenMoodEditor={() => {
            setActiveTab('more');
            setMoreSection('moods');
          }}
        />
      )}
    </>
  );
}

export function App() {
  return (
    <AppProvider>
      <JournalShell />
    </AppProvider>
  );
}
