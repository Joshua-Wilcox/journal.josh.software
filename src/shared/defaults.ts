import type { ColorPaletteId, EmojiStyle, MoodTier } from './types';

export const TIER_ORDER: MoodTier[] = [5, 4, 3, 2, 1];

export const COLOR_PALETTES: Record<
  Exclude<ColorPaletteId, 'custom'>,
  { name: string; description: string; colors: Record<MoodTier, string> }
> = {
  default: {
    name: 'Daylio Classic',
    description: 'Vibrant emerald to crimson scale',
    colors: {
      5: '#10b981',
      4: '#84cc16',
      3: '#38bdf8',
      2: '#f59e0b',
      1: '#ef4444',
    },
  },
  pastel: {
    name: 'Soft Pastel',
    description: 'Gentle low-saturation hues',
    colors: {
      5: '#34d399',
      4: '#a3e635',
      3: '#7dd3fc',
      2: '#fbbf24',
      1: '#fb7185',
    },
  },
  ocean: {
    name: 'Ocean Breeze',
    description: 'Cool teal to deep indigo tones',
    colors: {
      5: '#06b6d4',
      4: '#0ea5e9',
      3: '#6366f1',
      2: '#8b5cf6',
      1: '#475569',
    },
  },
  warm: {
    name: 'Sunset Warmth',
    description: 'Golden sun to terracotta dusk',
    colors: {
      5: '#f59e0b',
      4: '#fb923c',
      3: '#f472b6',
      2: '#c084fc',
      1: '#9f1239',
    },
  },
  colorblind: {
    name: 'Colorblind Safe (Okabe-Ito)',
    description: 'Distinguishable for protanopia, deuteranopia & tritanopia',
    colors: {
      5: '#009E73',
      4: '#56B4E9',
      3: '#F0E442',
      2: '#E69F00',
      1: '#D55E00',
    },
  },
  high_contrast: {
    name: 'High Contrast',
    description: 'Maximum luminance separation',
    colors: {
      5: '#059669',
      4: '#0284c7',
      3: '#7c3aed',
      2: '#d97706',
      1: '#dc2626',
    },
  },
};

export function resolveTierColors(
  palette: ColorPaletteId,
  custom: Partial<Record<MoodTier, string>> = {}
): Record<MoodTier, string> {
  if (palette === 'custom') {
    const base = COLOR_PALETTES.default.colors;
    return {
      5: custom[5] || base[5],
      4: custom[4] || base[4],
      3: custom[3] || base[3],
      2: custom[2] || base[2],
      1: custom[1] || base[1],
    };
  }
  return COLOR_PALETTES[palette]?.colors ?? COLOR_PALETTES.default.colors;
}

export const EMOJI_STYLE_PRESETS: Record<EmojiStyle, Record<MoodTier, string>> = {
  classic: { 5: '😄', 4: '🙂', 3: '😐', 2: '🙁', 1: '😣' },
  expressive: { 5: '🤩', 4: '😊', 3: '😶', 2: '😔', 1: '😭' },
  minimal: { 5: '✦', 4: '●', 3: '◐', 2: '◔', 1: '✕' },
};

export const DEFAULT_MOODS: Array<{ tier: MoodTier; name: string; emoji: string }> = [
  { tier: 5, name: 'Rad', emoji: '😄' },
  { tier: 4, name: 'Good', emoji: '🙂' },
  { tier: 3, name: 'Meh', emoji: '😐' },
  { tier: 2, name: 'Bad', emoji: '🙁' },
  { tier: 1, name: 'Awful', emoji: '😣' },
];

export const MOOD_EMOJI_LIBRARY: string[] = [
  '😄', '🤩', '🥳', '😁', '😍', '🥰', '😎', '😇', '🤗', '🔥',
  '🙂', '😊', '😌', '😉', '🙂‍↕️', '☀️', '🌿', '💪', '✨', '🎯',
  '😐', '😶', '🤔', '😴', '🥱', '😬', '🫠', '🌫️', '⚖️', '☕',
  '🙁', '😔', '😕', '😟', '😣', '😫', '😩', '😤', '😠', '🌧️',
  '😭', '😢', '😰', '😱', '🤯', '🤒', '🤕', '💔', '⛈️', '🪫',
];

export const DEFAULT_ACTIVITY_GROUPS: Array<{
  name: string;
  activities: Array<{ name: string; icon: string }>;
}> = [
  {
    name: 'Emotions & Mind',
    activities: [
      { name: 'Meditation', icon: 'brain' },
      { name: 'Journaling', icon: 'book-open' },
      { name: 'Gratitude', icon: 'heart' },
      { name: 'Focused', icon: 'target' },
      { name: 'Stressed', icon: 'zap' },
    ],
  },
  {
    name: 'Health & Fitness',
    activities: [
      { name: 'Exercise', icon: 'dumbbell' },
      { name: 'Walk', icon: 'footprints' },
      { name: 'Run', icon: 'flame' },
      { name: 'Yoga', icon: 'flower-2' },
      { name: 'Good Sleep', icon: 'moon' },
      { name: 'Hydrated', icon: 'droplets' },
    ],
  },
  {
    name: 'Food & Drink',
    activities: [
      { name: 'Healthy Meal', icon: 'salad' },
      { name: 'Home Cooking', icon: 'utensils' },
      { name: 'Coffee', icon: 'coffee' },
      { name: 'No Alcohol', icon: 'cup-soda' },
      { name: 'Fast Food', icon: 'pizza' },
    ],
  },
  {
    name: 'Social',
    activities: [
      { name: 'Family', icon: 'home' },
      { name: 'Friends', icon: 'users' },
      { name: 'Date', icon: 'heart-handshake' },
      { name: 'Party', icon: 'party-popper' },
      { name: 'Alone Time', icon: 'user' },
    ],
  },
  {
    name: 'Hobbies & Leisure',
    activities: [
      { name: 'Reading', icon: 'book' },
      { name: 'Gaming', icon: 'gamepad-2' },
      { name: 'Music', icon: 'music' },
      { name: 'Movies', icon: 'film' },
      { name: 'Outdoors', icon: 'trees' },
      { name: 'Travel', icon: 'plane' },
    ],
  },
  {
    name: 'Work & Chores',
    activities: [
      { name: 'Work', icon: 'briefcase' },
      { name: 'Coding', icon: 'code-2' },
      { name: 'Study', icon: 'graduation-cap' },
      { name: 'Cleaning', icon: 'sparkles' },
      { name: 'Shopping', icon: 'shopping-bag' },
    ],
  },
  {
    name: 'Weather',
    activities: [
      { name: 'Sunny', icon: 'sun' },
      { name: 'Cloudy', icon: 'cloud' },
      { name: 'Rainy', icon: 'cloud-rain' },
      { name: 'Snowy', icon: 'snowflake' },
    ],
  },
];

export const DEFAULT_TEMPLATES: Array<{ name: string; icon: string; bodyMarkdown: string }> = [
  {
    name: 'Gratitude Entry',
    icon: 'heart',
    bodyMarkdown:
      '### 3 Things I am grateful for today\n- \n- \n- \n\n### One small moment that made me smile\n',
  },
  {
    name: 'Idea',
    icon: 'lightbulb',
    bodyMarkdown:
      '### The Idea\n\n### Why it matters\n\n### Next tiny step\n- [ ] ',
  },
  {
    name: 'To-Do List',
    icon: 'check-square',
    bodyMarkdown:
      '### Top Priorities\n- [ ] \n- [ ] \n- [ ] \n\n### Nice to have\n- [ ] ',
  },
  {
    name: 'Night Brain Dump',
    icon: 'moon',
    bodyMarkdown:
      "### What is on my mind right now?\n\n### What can wait until tomorrow?\n- \n\n### How I'm closing today\n",
  },
];

export const GOAL_CHALLENGES: Array<{
  title: string;
  icon: string;
  color: string;
  repetitionType: 'daily' | 'weekly' | 'monthly';
  targetPerPeriod: number;
  description: string;
}> = [
  {
    title: 'Meditate 10 minutes',
    icon: 'brain',
    color: '#8b5cf6',
    repetitionType: 'daily',
    targetPerPeriod: 1,
    description: 'Build calm and clarity with a daily pause.',
  },
  {
    title: 'Move your body',
    icon: 'dumbbell',
    color: '#10b981',
    repetitionType: 'weekly',
    targetPerPeriod: 3,
    description: 'Hit 3 workouts or active walks every week.',
  },
  {
    title: 'Drink 2L of water',
    icon: 'droplets',
    color: '#0ea5e9',
    repetitionType: 'daily',
    targetPerPeriod: 1,
    description: 'Stay hydrated from morning to evening.',
  },
  {
    title: 'Read before bed',
    icon: 'book-open',
    color: '#f59e0b',
    repetitionType: 'weekly',
    targetPerPeriod: 5,
    description: 'Swap late scrolling for 15 pages of a book.',
  },
  {
    title: 'Sleep 8 hours',
    icon: 'moon',
    color: '#6366f1',
    repetitionType: 'daily',
    targetPerPeriod: 1,
    description: 'Protect a consistent wind-down routine.',
  },
  {
    title: 'Write gratitude note',
    icon: 'heart',
    color: '#ec4899',
    repetitionType: 'daily',
    targetPerPeriod: 1,
    description: 'Capture one highlight or thing you appreciate.',
  },
];

export const ACTIVITY_ICON_NAMES: string[] = [
  'sparkles', 'brain', 'book-open', 'heart', 'target', 'zap',
  'dumbbell', 'footprints', 'flame', 'flower-2', 'moon', 'droplets',
  'salad', 'utensils', 'coffee', 'cup-soda', 'pizza', 'apple',
  'home', 'users', 'heart-handshake', 'party-popper', 'user', 'baby',
  'book', 'gamepad-2', 'music', 'film', 'trees', 'plane',
  'briefcase', 'code-2', 'graduation-cap', 'shopping-bag', 'wallet', 'wrench',
  'sun', 'cloud', 'cloud-rain', 'snowflake', 'wind', 'umbrella',
  'bike', 'car', 'train', 'camera', 'palette', 'pen-tool',
  'pill', 'stethoscope', 'bed', 'alarm-clock', 'phone', 'mail',
  'tv', 'headphones', 'guitar', 'dog', 'cat', 'leaf',
  'trophy', 'star', 'award', 'lightbulb', 'check-square', 'smile',
];
