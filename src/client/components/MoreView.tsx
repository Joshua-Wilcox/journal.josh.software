import React from 'react';
import {
  Smile,
  Grid,
  FileText,
  Image,
  Palette,
  ShieldCheck,
  Cpu,
  ArrowDownUp,
  LogOut,
  ChevronRight,
  ArrowLeft,
} from 'lucide-react';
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

  const items: Array<{
    id: Exclude<MoreSection, null>;
    title: string;
    subtitle: string;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
  }> = [
    {
      id: 'moods',
      title: t(locale, 'more.editMoods'),
      subtitle: '5 categories, custom sub-moods, archive & replace',
      icon: Smile,
      color: 'text-emerald-500',
    },
    {
      id: 'activities',
      title: t(locale, 'more.editActivities'),
      subtitle: 'Activity groups, icons & tags',
      icon: Grid,
      color: 'text-sky-500',
    },
    {
      id: 'templates',
      title: t(locale, 'more.writingTemplates'),
      subtitle: 'Gratitude, Idea, To-Do, Night Brain Dump & custom',
      icon: FileText,
      color: 'text-violet-500',
    },
    {
      id: 'gallery',
      title: t(locale, 'more.photoGallery'),
      subtitle: 'Browse all entry photos and jump to their day',
      icon: Image,
      color: 'text-amber-500',
    },
    {
      id: 'appearance',
      title: t(locale, 'more.appearance'),
      subtitle: 'Dark mode, color themes, font size, high contrast, language & week start',
      icon: Palette,
      color: 'text-pink-500',
    },
    {
      id: 'security',
      title: t(locale, 'more.remindersSecurity'),
      subtitle: 'Daily reminders, Web Push, PIN lock, Passkeys & synced devices',
      icon: ShieldCheck,
      color: 'text-indigo-500',
    },
    {
      id: 'mcp',
      title: t(locale, 'more.mcpTokens'),
      subtitle: 'Remote Streamable HTTP MCP endpoint, OAuth 2.1 & scoped tokens',
      icon: Cpu,
      color: 'text-cyan-500',
    },
    {
      id: 'portability',
      title: t(locale, 'more.exportImport'),
      subtitle: 'Export PDF/CSV, import Daylio CSV, full backup, clear data & account',
      icon: ArrowDownUp,
      color: 'text-orange-500',
    },
  ];

  if (section) {
    const current = items.find((i) => i.id === section);
    return (
      <div className="space-y-5">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onSelectSection(null)}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div>
            <h1 className="text-lg font-bold">{current?.title}</h1>
            <p className="text-xs text-slate-500">{current?.subtitle}</p>
          </div>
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
    <div className="space-y-5">
      <div className="hc-card rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex items-center justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold">{user?.displayName}</h1>
          <p className="text-xs text-slate-500">{user?.email}</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold cursor-pointer"
        >
          <LogOut className="w-4 h-4" /> Sign Out
        </button>
      </div>

      <div className="grid sm:grid-cols-2 gap-3">
        {items.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className="hc-card text-left p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-400 flex items-center gap-3.5 transition cursor-pointer"
            >
              <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                <Icon className={`w-5 h-5 ${item.color}`} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-bold text-sm">{item.title}</div>
                <div className="text-xs text-slate-500 line-clamp-2 mt-0.5">{item.subtitle}</div>
              </div>
              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
            </button>
          );
        })}
      </div>
    </div>
  );
}
