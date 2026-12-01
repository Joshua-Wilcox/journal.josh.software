import type { LocaleCode, TimeFormat, WeekStart } from './types';

export const SUPPORTED_LOCALES: Array<{ code: LocaleCode; label: string; nativeName: string }> = [
  { code: 'en', label: 'English', nativeName: 'English' },
  { code: 'es', label: 'Spanish', nativeName: 'Español' },
  { code: 'fr', label: 'French', nativeName: 'Français' },
  { code: 'de', label: 'German', nativeName: 'Deutsch' },
  { code: 'cs', label: 'Czech', nativeName: 'Čeština' },
];

type TranslationKeys =
  | 'nav.entries'
  | 'nav.stats'
  | 'nav.calendar'
  | 'nav.goals'
  | 'nav.more'
  | 'action.newEntry'
  | 'action.save'
  | 'action.cancel'
  | 'action.delete'
  | 'action.archive'
  | 'action.edit'
  | 'action.search'
  | 'entry.howAreYou'
  | 'entry.whatHaveYouBeenUpTo'
  | 'entry.quickNote'
  | 'entry.fullNote'
  | 'entry.addPhoto'
  | 'entry.recordAudio'
  | 'entry.templates'
  | 'stats.yearInPixels'
  | 'stats.moodChart'
  | 'stats.moodCount'
  | 'stats.correlations'
  | 'stats.achievements'
  | 'goals.title'
  | 'goals.newGoal'
  | 'goals.streak'
  | 'goals.level'
  | 'more.title'
  | 'more.editMoods'
  | 'more.editActivities'
  | 'more.writingTemplates'
  | 'more.photoGallery'
  | 'more.appearance'
  | 'more.remindersSecurity'
  | 'more.mcpTokens'
  | 'more.exportImport';

const DICTIONARIES: Record<LocaleCode, Record<TranslationKeys, string>> = {
  en: {
    'nav.entries': 'Entries',
    'nav.stats': 'Stats',
    'nav.calendar': 'Calendar',
    'nav.goals': 'Goals',
    'nav.more': 'More',
    'action.newEntry': 'New Entry',
    'action.save': 'Save',
    'action.cancel': 'Cancel',
    'action.delete': 'Delete',
    'action.archive': 'Archive',
    'action.edit': 'Edit',
    'action.search': 'Search entries, notes, activities...',
    'entry.howAreYou': 'How are you?',
    'entry.whatHaveYouBeenUpTo': 'What have you been up to?',
    'entry.quickNote': 'Quick Note',
    'entry.fullNote': 'Full Note',
    'entry.addPhoto': 'Add Photos',
    'entry.recordAudio': 'Voice Memo',
    'entry.templates': 'Templates',
    'stats.yearInPixels': 'Year in Pixels',
    'stats.moodChart': 'Mood Chart',
    'stats.moodCount': 'Mood Count',
    'stats.correlations': 'Activity Correlations',
    'stats.achievements': 'Achievements',
    'goals.title': 'Goals',
    'goals.newGoal': 'New Goal',
    'goals.streak': 'Streak',
    'goals.level': 'Level',
    'more.title': 'More',
    'more.editMoods': 'Edit Moods',
    'more.editActivities': 'Edit Activities',
    'more.writingTemplates': 'Writing Templates',
    'more.photoGallery': 'Photo Gallery',
    'more.appearance': 'Appearance & Accessibility',
    'more.remindersSecurity': 'Reminders & Security Lock',
    'more.mcpTokens': 'MCP Server & API Tokens',
    'more.exportImport': 'Export, Import & Backups',
  },
  es: {
    'nav.entries': 'Entradas',
    'nav.stats': 'Estadísticas',
    'nav.calendar': 'Calendario',
    'nav.goals': 'Metas',
    'nav.more': 'Más',
    'action.newEntry': 'Nueva entrada',
    'action.save': 'Guardar',
    'action.cancel': 'Cancelar',
    'action.delete': 'Eliminar',
    'action.archive': 'Archivar',
    'action.edit': 'Editar',
    'action.search': 'Buscar entradas, notas, actividades...',
    'entry.howAreYou': '¿Cómo estás?',
    'entry.whatHaveYouBeenUpTo': '¿Qué has estado haciendo?',
    'entry.quickNote': 'Nota rápida',
    'entry.fullNote': 'Nota completa',
    'entry.addPhoto': 'Añadir fotos',
    'entry.recordAudio': 'Nota de voz',
    'entry.templates': 'Plantillas',
    'stats.yearInPixels': 'Año en píxeles',
    'stats.moodChart': 'Gráfico de ánimo',
    'stats.moodCount': 'Conteo de ánimos',
    'stats.correlations': 'Correlaciones de actividades',
    'stats.achievements': 'Logros',
    'goals.title': 'Metas',
    'goals.newGoal': 'Nueva meta',
    'goals.streak': 'Racha',
    'goals.level': 'Nivel',
    'more.title': 'Más',
    'more.editMoods': 'Editar ánimos',
    'more.editActivities': 'Editar actividades',
    'more.writingTemplates': 'Plantillas de escritura',
    'more.photoGallery': 'Galería de fotos',
    'more.appearance': 'Apariencia y accesibilidad',
    'more.remindersSecurity': 'Recordatorios y bloqueo',
    'more.mcpTokens': 'Servidor MCP y tokens API',
    'more.exportImport': 'Exportar, importar y copias',
  },
  fr: {
    'nav.entries': 'Entrées',
    'nav.stats': 'Stats',
    'nav.calendar': 'Calendrier',
    'nav.goals': 'Objectifs',
    'nav.more': 'Plus',
    'action.newEntry': 'Nouvelle entrée',
    'action.save': 'Enregistrer',
    'action.cancel': 'Annuler',
    'action.delete': 'Supprimer',
    'action.archive': 'Archiver',
    'action.edit': 'Modifier',
    'action.search': 'Rechercher entrées, notes, activités...',
    'entry.howAreYou': 'Comment allez-vous ?',
    'entry.whatHaveYouBeenUpTo': 'Qu’avez-vous fait ?',
    'entry.quickNote': 'Note rapide',
    'entry.fullNote': 'Note complète',
    'entry.addPhoto': 'Ajouter des photos',
    'entry.recordAudio': 'Mémo vocal',
    'entry.templates': 'Modèles',
    'stats.yearInPixels': 'Année en pixels',
    'stats.moodChart': 'Courbe d’humeur',
    'stats.moodCount': 'Répartition des humeurs',
    'stats.correlations': 'Corrélations d’activités',
    'stats.achievements': 'Succès',
    'goals.title': 'Objectifs',
    'goals.newGoal': 'Nouvel objectif',
    'goals.streak': 'Série',
    'goals.level': 'Niveau',
    'more.title': 'Plus',
    'more.editMoods': 'Modifier les humeurs',
    'more.editActivities': 'Modifier les activités',
    'more.writingTemplates': 'Modèles de notes',
    'more.photoGallery': 'Galerie photo',
    'more.appearance': 'Apparence et accessibilité',
    'more.remindersSecurity': 'Rappels et verrouillage',
    'more.mcpTokens': 'Serveur MCP et jetons API',
    'more.exportImport': 'Export, import et sauvegardes',
  },
  de: {
    'nav.entries': 'Einträge',
    'nav.stats': 'Statistik',
    'nav.calendar': 'Kalender',
    'nav.goals': 'Ziele',
    'nav.more': 'Mehr',
    'action.newEntry': 'Neuer Eintrag',
    'action.save': 'Speichern',
    'action.cancel': 'Abbrechen',
    'action.delete': 'Löschen',
    'action.archive': 'Archivieren',
    'action.edit': 'Bearbeiten',
    'action.search': 'Einträge, Notizen, Aktivitäten suchen...',
    'entry.howAreYou': 'Wie geht es dir?',
    'entry.whatHaveYouBeenUpTo': 'Was hast du gemacht?',
    'entry.quickNote': 'Kurznotiz',
    'entry.fullNote': 'Vollständige Notiz',
    'entry.addPhoto': 'Fotos hinzufügen',
    'entry.recordAudio': 'Sprachnotiz',
    'entry.templates': 'Vorlagen',
    'stats.yearInPixels': 'Jahr in Pixeln',
    'stats.moodChart': 'Stimmungsverlauf',
    'stats.moodCount': 'Stimmungsverteilung',
    'stats.correlations': 'Aktivitätskorrelationen',
    'stats.achievements': 'Erfolge',
    'goals.title': 'Ziele',
    'goals.newGoal': 'Neues Ziel',
    'goals.streak': 'Serie',
    'goals.level': 'Stufe',
    'more.title': 'Mehr',
    'more.editMoods': 'Stimmungen bearbeiten',
    'more.editActivities': 'Aktivitäten bearbeiten',
    'more.writingTemplates': 'Schreibvorlagen',
    'more.photoGallery': 'Fotogalerie',
    'more.appearance': 'Design & Barrierefreiheit',
    'more.remindersSecurity': 'Erinnerungen & Sperre',
    'more.mcpTokens': 'MCP-Server & API-Tokens',
    'more.exportImport': 'Export, Import & Backups',
  },
  cs: {
    'nav.entries': 'Záznamy',
    'nav.stats': 'Statistiky',
    'nav.calendar': 'Kalendář',
    'nav.goals': 'Cíle',
    'nav.more': 'Více',
    'action.newEntry': 'Nový záznam',
    'action.save': 'Uložit',
    'action.cancel': 'Zrušit',
    'action.delete': 'Smazat',
    'action.archive': 'Archivovat',
    'action.edit': 'Upravit',
    'action.search': 'Hledat záznamy, poznámky, aktivity...',
    'entry.howAreYou': 'Jak se máš?',
    'entry.whatHaveYouBeenUpTo': 'Co jsi dělal/a?',
    'entry.quickNote': 'Rychlá poznámka',
    'entry.fullNote': 'Plná poznámka',
    'entry.addPhoto': 'Přidat fotky',
    'entry.recordAudio': 'Hlasová poznámka',
    'entry.templates': 'Šablony',
    'stats.yearInPixels': 'Rok v pixelech',
    'stats.moodChart': 'Graf nálady',
    'stats.moodCount': 'Počet nálad',
    'stats.correlations': 'Korelace aktivit',
    'stats.achievements': 'Úspěchy',
    'goals.title': 'Cíle',
    'goals.newGoal': 'Nový cíl',
    'goals.streak': 'Série',
    'goals.level': 'Úroveň',
    'more.title': 'Více',
    'more.editMoods': 'Upravit nálady',
    'more.editActivities': 'Upravit aktivity',
    'more.writingTemplates': 'Šablony poznámek',
    'more.photoGallery': 'Fotogalerie',
    'more.appearance': 'Vzhled a přístupnost',
    'more.remindersSecurity': 'Připomínky a zámek',
    'more.mcpTokens': 'MCP server a API tokeny',
    'more.exportImport': 'Export, import a zálohy',
  },
};

export function t(locale: LocaleCode, key: TranslationKeys): string {
  return DICTIONARIES[locale]?.[key] ?? DICTIONARIES.en[key] ?? key;
}

export function formatTimeDisplay(hhmm: string, format: TimeFormat): string {
  const [hRaw, mRaw] = hhmm.split(':');
  const h = Number(hRaw);
  const m = Number(mRaw);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  if (format === '24h') {
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function formatDateDisplay(isoDate: string, locale: LocaleCode): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return new Intl.DateTimeFormat(locale, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(dt);
}

export function getOrderedWeekdays(weekStart: WeekStart, locale: LocaleCode): Array<{ index: number; short: string }> {
  // 2026-01-04 is a Sunday (index 0)
  const baseSunday = Date.UTC(2026, 0, 4);
  const fmt = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' });
  const days: Array<{ index: number; short: string }> = [];
  for (let i = 0; i < 7; i++) {
    const dayIdx = (weekStart + i) % 7;
    const label = fmt.format(new Date(baseSunday + dayIdx * 86400000));
    days.push({ index: dayIdx, short: label });
  }
  return days;
}
