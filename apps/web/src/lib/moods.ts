import type { Mood } from '@journalink/shared';

export interface MoodOption {
  key: Mood;
  label: string;
}

export const MOOD_OPTIONS: MoodOption[] = [
  { key: 'calm', label: 'Tenang' },
  { key: 'happy', label: 'Senang' },
  { key: 'focused', label: 'Fokus' },
  { key: 'grateful', label: 'Bersyukur' },
  { key: 'tired', label: 'Lelah' },
  { key: 'stressed', label: 'Penat' },
];

export const MOOD_LABEL_MAP: Record<Mood, string> = {
  calm: 'Tenang',
  happy: 'Senang',
  focused: 'Fokus',
  grateful: 'Bersyukur',
  tired: 'Lelah',
  stressed: 'Penat',
};

export function getMoodLabel(mood: Mood | null | undefined): string {
  if (!mood) return '';
  return MOOD_LABEL_MAP[mood] ?? '';
}
