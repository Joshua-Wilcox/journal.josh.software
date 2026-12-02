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
    showToast(`Applied ${style} symbols`);
  };

  return (
    <div className="space-y-8">
      {/* Theme Mode */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-3">
        <h2>Theme</h2>
        <div className="grid grid-cols-3 gap-2 max-w-sm">
          {(['system', 'light', 'dark'] as ThemeMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => updateSettings({ themeMode: mode })}
              className={`py-2 rounded-[4px] border text-xs font-medium capitalize cursor-pointer transition ${
                settings.themeMode === mode
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border-[var(--btn-primary-bg)]'
                  : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </section>

      {/* Mood Color Palette */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>Mood palette</h2>
        <div className="grid sm:grid-cols-2 gap-2.5">
          {(Object.keys(COLOR_PALETTES) as Array<Exclude<ColorPaletteId, 'custom'>>).map((pid) => {
            const pal = COLOR_PALETTES[pid];
            const active = settings.colorPalette === pid;
            return (
              <button
                key={pid}
                type="button"
                onClick={() => updateSettings({ colorPalette: pid })}
                className={`p-3 rounded-[4px] border text-left space-y-1.5 cursor-pointer transition ${
                  active
                    ? 'border-[var(--ink)] bg-[var(--bg-subtle)]'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm">{pal.name}</span>
                  <div className="flex gap-1.5 shrink-0">
                    {TIER_ORDER.map((t) => (
                      <span
                        key={t}
                        style={{ backgroundColor: pal.colors[t] }}
                        className="w-3 h-3 rounded-full"
                      />
                    ))}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="pt-3 border-t border-[var(--border)] space-y-3">
          <div className="flex items-center justify-between">
            <h3>Custom colors</h3>
            <button
              type="button"
              onClick={() => updateSettings({ colorPalette: 'custom' })}
              className={settings.colorPalette === 'custom' ? 'btn-primary py-1 px-2.5 text-xs' : 'btn-secondary py-1 px-2.5 text-xs'}
            >
              Use custom
            </button>
          </div>
          <div className="grid grid-cols-5 gap-3 max-w-md">
            {TIER_ORDER.map((tier) => (
              <label key={tier} className="flex flex-col items-start gap-1.5 meta">
                <span>Level {tier}</span>
                <input
                  type="color"
                  value={settings.customTierColors[tier] || COLOR_PALETTES.default.colors[tier]}
                  onChange={(e) =>
                    updateSettings({
                      colorPalette: 'custom',
                      customTierColors: { ...settings.customTierColors, [tier as MoodTier]: e.target.value },
                    })
                  }
                  className="w-12 h-8 p-0.5 rounded-[4px] border border-[var(--border)] bg-[var(--bg-canvas)] cursor-pointer"
                />
              </label>
            ))}
          </div>
        </div>
      </section>

      {/* Mood Symbols */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-3">
        <h2>Mood symbols</h2>
        <div className="grid grid-cols-3 gap-2">
          {(['classic', 'expressive', 'minimal'] as EmojiStyle[]).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => applyEmojiPreset(st)}
              className={`p-3 rounded-[4px] border text-left space-y-1.5 cursor-pointer transition ${
                settings.emojiStyle === st
                  ? 'border-[var(--ink)] bg-[var(--bg-subtle)]'
                  : 'border-[var(--border)] hover:border-[var(--border-strong)]'
              }`}
            >
              <div className="text-base tracking-widest">
                {TIER_ORDER.map((t) => EMOJI_STYLE_PRESETS[st][t]).join(' ')}
              </div>
              <div className="text-xs font-medium capitalize">{st}</div>
            </button>
          ))}
        </div>
      </section>

      {/* Font Size & High Contrast */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>Text & contrast</h2>
        <div className="grid grid-cols-4 gap-2 max-w-md">
          {([
            ['sm', 'Small'],
            ['md', 'Default'],
            ['lg', 'Large'],
            ['xl', 'Extra'],
          ] as Array<[FontSize, string]>).map(([sz, label]) => (
            <button
              key={sz}
              type="button"
              onClick={() => updateSettings({ fontSize: sz })}
              className={`py-2 rounded-[4px] border text-xs font-medium cursor-pointer transition ${
                settings.fontSize === sz
                  ? 'bg-[var(--btn-primary-bg)] text-[var(--btn-primary-fg)] border-[var(--btn-primary-bg)]'
                  : 'border-[var(--border)] text-[var(--ink)] hover:border-[var(--border-strong)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <label className="flex items-center justify-between max-w-md pt-2 cursor-pointer">
          <span className="text-sm font-medium">High contrast</span>
          <input
            type="checkbox"
            checked={settings.highContrast}
            onChange={(e) => updateSettings({ highContrast: e.target.checked })}
            className="w-4 h-4"
          />
        </label>
      </section>

      {/* Locale, Week Start & Time Format */}
      <section className="border-t border-[var(--border)] hc-border pt-6 space-y-4">
        <h2>Region</h2>
        <div className="grid sm:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label htmlFor="pref-locale" className="block text-xs font-medium text-[var(--ink-secondary)]">
              Language
            </label>
            <select
              id="pref-locale"
              value={settings.locale}
              onChange={(e) => updateSettings({ locale: e.target.value as LocaleCode })}
              className="field"
            >
              {SUPPORTED_LOCALES.map((loc) => (
                <option key={loc.code} value={loc.code}>
                  {loc.nativeName} ({loc.label})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-week" className="block text-xs font-medium text-[var(--ink-secondary)]">
              Week starts on
            </label>
            <select
              id="pref-week"
              value={settings.weekStart}
              onChange={(e) => updateSettings({ weekStart: Number(e.target.value) as WeekStart })}
              className="field"
            >
              <option value={1}>Monday</option>
              <option value={0}>Sunday</option>
              <option value={6}>Saturday</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-time" className="block text-xs font-medium text-[var(--ink-secondary)]">
              Time format
            </label>
            <select
              id="pref-time"
              value={settings.timeFormat}
              onChange={(e) => updateSettings({ timeFormat: e.target.value as TimeFormat })}
              className="field"
            >
              <option value="24h">24-hour</option>
              <option value="12h">12-hour</option>
            </select>
          </div>
        </div>
      </section>
    </div>
  );
}
