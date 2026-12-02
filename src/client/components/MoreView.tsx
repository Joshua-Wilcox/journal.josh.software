import React from 'react';
import { t } from '@shared/i18n';
import type { Entry } from '@shared/types';
import { useApp } from '../context/AppContext';
import { MoodsManager } from './more/MoodsManager';
import { ActivitiesManager } from './more/ActivitiesManager';
import { TemplatesManager } from './more/TemplatesManager';
import { PhotoGallery } from './more/PhotoGallery';
import { AppearanceSettings } from './more/AppearanceSettings';
import { RemindersSecuritySettings } from './more/RemindersSecuritySettings';
import { McpSettings } from './more/McpSettings';
import { PortabilitySettings } from './more/PortabilitySettings';

export type MoreSection =
  | null
  | 'moods'
  | 'activities'
  | 'templates'
  | 'gallery'
  | 'appearance'
  | 'security'
  | 'mcp'
  | 'portability';

interface MoreViewProps {
  section: MoreSection;
  onSelectSection: (s: MoreSection) => void;
  onOpenEntry: (entry: Entry) => void;
}

export function MoreView({ section, onSelectSection, onOpenEntry }: MoreViewProps) {
  const { user, settings, logout } = useApp();
  const locale = settings?.locale || 'en';

  const items: Array<{ id: Exclude<MoreSection, null>; title: string }> = [
    { id: 'moods', title: t(locale, 'more.editMoods') },
    { id: 'activities', title: t(locale, 'more.editActivities') },
    { id: 'templates', title: t(locale, 'more.writingTemplates') },
    { id: 'gallery', title: t(locale, 'more.photoGallery') },
    { id: 'appearance', title: t(locale, 'more.appearance') },
    { id: 'security', title: t(locale, 'more.remindersSecurity') },
    { id: 'mcp', title: t(locale, 'more.mcpTokens') },
    { id: 'portability', title: t(locale, 'more.exportImport') },
  ];

  if (section) {
    const current = items.find((i) => i.id === section);
    return (
      <div className="space-y-8">
        <div className="space-y-3">
          <button
            type="button"
            onClick={() => onSelectSection(null)}
            className="text-xs font-medium text-[var(--ink-secondary)] hover:text-[var(--ink)] cursor-pointer"
          >
            ← {t(locale, 'more.title')}
          </button>
          <h1>{current?.title}</h1>
        </div>

        {section === 'moods' && <MoodsManager />}
        {section === 'activities' && <ActivitiesManager />}
        {section === 'templates' && <TemplatesManager />}
        {section === 'gallery' && <PhotoGallery onOpenEntry={onOpenEntry} />}
        {section === 'appearance' && <AppearanceSettings />}
        {section === 'security' && <RemindersSecuritySettings />}
        {section === 'mcp' && <McpSettings />}
        {section === 'portability' && <PortabilitySettings />}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex items-baseline justify-between gap-4">
        <div>
          <h1>{t(locale, 'more.title')}</h1>
          <p className="meta mt-1">
            {user?.displayName} · {user?.email}
          </p>
        </div>
        <button type="button" onClick={logout} className="btn-secondary py-1.5 px-3 text-xs shrink-0">
          Sign out
        </button>
      </div>

      <nav aria-label="Settings" className="divide-y divide-[var(--border)] border-y border-[var(--border)] hc-border">
        {items.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelectSection(item.id)}
            className="w-full py-4 px-1 flex items-center justify-between text-left hover:bg-[var(--bg-subtle)] transition cursor-pointer"
          >
            <span className="text-[15px] font-medium text-[var(--ink)]">{item.title}</span>
            <span className="meta" aria-hidden="true">
              →
            </span>
          </button>
        ))}
      </nav>
    </div>
  );
}
