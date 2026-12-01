import React from 'react';
import { COLOR_PALETTES, EMOJI_STYLE_PRESETS, TIER_ORDER } from '@shared/defaults';
import { SUPPORTED_LOCALES } from '@shared/i18n';
import type { ColorPaletteId, EmojiStyle, FontSize, LocaleCode, MoodTier, ThemeMode, TimeFormat, WeekStart } from '@shared/types';
import { useApp } from '../../context/AppContext';
import { apiFetch } from '../../lib/api';

export function AppearanceSettings() {
  const { settings, moods, updateSettings, refreshBootstrap, showToast } = useApp();
  if (!settings) return null;

  const applyEmojiPreset = async (style: EmojiStyle) => {
    await updateSettings({ emojiStyle: style });
    const preset = EMOJI_STYLE_PRESETS[style];
    // Update the 5 default moods' emojis to match the chosen emoji theme
    await Promise.all(
      moods
        .filter((m) => m.isDefault)
        .map((m) =>
          apiFetch(`/api/moods/${m.id}`, {
            method: 'PATCH',
            body: JSON.stringify({ emoji: preset[m.tier] }),
          })
        )
    );
    await refreshBootstrap();
    showToast(`Applied ${style} emoji style`);
  };

  return (
    <div className="space-y-5">
      {/* Theme Mode */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="font-bold text-sm">Theme Mode</h3>
        <div className="grid grid-cols-3 gap-2">
          {(['system', 'light', 'dark'] as ThemeMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => updateSettings({ themeMode: mode })}
              className={`py-2 rounded-xl border text-xs font-semibold capitalize cursor-pointer ${
                settings.themeMode === mode
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Color Themes & Custom Tier Colors */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="font-bold text-sm">Mood Color Palette</h3>
        <div className="grid sm:grid-cols-2 gap-2.5">
          {(Object.keys(COLOR_PALETTES) as Array<Exclude<ColorPaletteId, 'custom'>>).map((pid) => {
            const pal = COLOR_PALETTES[pid];
            const active = settings.colorPalette === pid;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => updateSettings({ colorPalette: pid })}
                className={`p-3 rounded-xl border text-left space-y-2 cursor-pointer ${
                  active ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-slate-200 dark:border-slate-700'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-xs">{pal.name}</span>
                  <div className="flex gap-1">
                    {TIER_ORDER.map((t) => (
                      <span key={t} style={{ backgroundColor: pal.colors[t] }} className="w-3.5 h-3.5 rounded-full" />
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-slate-500">{pal.description}</p>
              </button>
            );
          })}
        </div>

        {/* Custom Hex Pickers */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Custom Colors</span>
            <button
              type="button"
              onClick={() => updateSettings({ colorPalette: 'custom' })}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold cursor-pointer ${
                settings.colorPalette === 'custom'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800'
              }`}
            >
              Use Custom
            </button>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {TIER_ORDER.map((tier) => (
              <label key={tier} className="flex flex-col items-center gap-1 text-[11px] text-slate-500">
                <span>Lvl {tier}</span>
                <input
                  type="color"
                  value={settings.customTierColors[tier] || COLOR_PALETTES.default.colors[tier]}
                  onChange={(e) =>
                    updateSettings({
                      colorPalette: 'custom',
                      customTierColors: { ...settings.customTierColors, [tier as MoodTier]: e.target.value },
                    })
                  }
                  className="w-10 h-8 rounded cursor-pointer"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      {/* Emoji Style */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 className="font-bold text-sm">Emoji Style</h3>
        <div className="grid grid-cols-3 gap-2">
          {(['classic', 'expressive', 'minimal'] as EmojiStyle[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => applyEmojiPreset(st)}
              className={`p-3 rounded-xl border text-center space-y-1 cursor-pointer ${
                settings.emojiStyle === st ? 'border-emerald-500 bg-emerald-50/50 dark:bg-emerald-950/30' : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              <div className="text-lg tracking-widest">
                {TIER_ORDER.map((t) => EMOJI_STYLE_PRESETS[st][t]).join(' ')}
              </div>
              <div className="text-xs font-semibold capitalize">{st}</div>
            </button>
          ))}
        </div>
      </div>

      {/* Accessibility: Font Size & High Contrast */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h3 className="font-bold text-sm">Font Size & Contrast</h3>
        <div className="grid grid-cols-4 gap-2">
          {([
            ['sm', 'Small'],
            ['md', 'Default'],
            ['lg', 'Large'],
            ['xl', 'Extra Large'],
          ] as Array<[FontSize, string]>).map(([sz, label]) => (
            <button
              key={sz}
              type="button"
              onClick={() => updateSettings({ fontSize: sz })}
              className={`py-2 rounded-xl border text-xs font-semibold cursor-pointer ${
                settings.fontSize === sz
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'border-slate-200 dark:border-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between cursor-pointer">
          <div>
            <div className="text-sm font-semibold">High Contrast Mode</div>
            <div className="text-xs text-slate-500">Pure black/white surfaces and stronger borders</div>
          </div>
          <input
            type="checkbox"
            checked={settings.highContrast}
            onChange={(e) => updateSettings({ highContrast: e.target.checked })}
            className="w-5 h-5 accent-emerald-600"
          />
        </label>
      </div>

      {/* Language, Start of Week & Time Format */}
      <div className="hc-card p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
        <h3 className="font-bold text-sm">Language, Start of Week & Time Format</h3>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Language</label>
            <select
              value={settings.locale}
              onChange={(e) => updateSettings({ locale: e.target.value as LocaleCode })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            >
              {SUPPORTED_LOCALES.map((loc) => (
                <option key={loc.code} value={loc.code}>
                  {loc.nativeName} ({loc.label})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Start of Week</label>
            <select
              value={settings.weekStart}
              onChange={(e) => updateSettings({ weekStart: Number(e.target.value) as WeekStart })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            >
              <option value={1}>Monday</option>
              <option value={0}>Sunday</option>
              <option value={6}>Saturday</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-500 mb-1">Time Format</label>
            <select
              value={settings.timeFormat}
              onChange={(e) => updateSettings({ timeFormat: e.target.value as TimeFormat })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm"
            >
              <option value="24h">24-hour (14:30)</option>
              <option value="12h">12-hour (2:30 PM)</option>
            </select>
          </div>
        </div>
      </div>
    </div>
  );
}
