/**
 * Fact sheet for the AI tutor, built from the app's own validated content
 * (PROPERTY_ROWS, docs/04-spesifikasi-konten.md). The model must follow these facts, so its
 * answers to general questions match the lessons (e.g. inclusive definitions, and a
 * trapezoid has EXACTLY one pair of parallel sides, so a parallelogram is not a trapezoid).
 */
import { PROPERTY_ROWS } from '../content/properties';
import type { PropertyRow, ShapeId } from '../types';

const NAMES: Record<ShapeId, string> = {
  square: 'persegi',
  rectangle: 'persegi panjang',
  parallelogram: 'jajargenjang',
  rhombus: 'belah ketupat',
  kite: 'layang-layang',
  trapezoid: 'trapesium',
};
const ORDER: ShapeId[] = ['square', 'rectangle', 'parallelogram', 'rhombus', 'kite', 'trapezoid'];

const cell = (v: PropertyRow['values'][ShapeId]): string => (v === true ? 'ya' : v === false ? 'tidak' : v);

/** Definitions and hierarchy (spec §1). */
export const DEFINITION_FACTS = [
  'Definisi inklusif: persegi ADALAH persegi panjang dan juga belah ketupat.',
  'Persegi panjang dan belah ketupat ADALAH jajargenjang.',
  'Belah ketupat ADALAH layang-layang (kasus khusus). Jadi jawab "iya" jika ditanya apakah belah ketupat termasuk layang-layang.',
  'Trapesium memiliki TEPAT sepasang sisi sejajar. Jadi jajargenjang, persegi panjang, belah ketupat, dan persegi BUKAN trapesium.',
  'Tingkat simetri putar 1 (kembali sama hanya setelah satu putaran penuh) dianggap TIDAK memiliki simetri putar.',
  'Sebut dengan istilah buku: "simetri putar tingkat 4" (bukan "4 simetri putar"), "2 simetri lipat".',
  '"tidak" pada daftar sifat berarti TIDAK HARUS berlaku. Contoh: sudut belah ketupat tidak harus siku-siku; jika keempatnya siku-siku, bangun itu persegi.',
];

/** Perimeter and area formulas (spec §4). */
export const FORMULA_FACTS = [
  'Persegi: K = 4 × s, L = s × s.',
  'Persegi panjang: K = 2 × (p + l), L = p × l.',
  'Jajargenjang: K = 2 × (a + b), L = a × t (t tegak lurus alas, bukan sisi miring).',
  'Belah ketupat: K = 4 × s, L = ½ × d₁ × d₂.',
  'Layang-layang: K = 2 × (a + b), L = ½ × d₁ × d₂.',
  'Trapesium: K = jumlah keempat sisi, L = ½ × (a + b) × t (a, b sisi sejajar).',
];

/** One line per property: "Label: persegi ya, persegi panjang tidak, …". */
export const propertyFacts = (): string[] =>
  PROPERTY_ROWS.map((r) => `${r.label}: ${ORDER.map((id) => `${NAMES[id]} ${cell(r.values[id])}`).join(', ')}.`);

/** The fact block for a system prompt. Foto Soal has its own formula rules (fractions as a/b). */
export function tutorFacts({ formulas = true } = {}): string[] {
  return [
    'FAKTA ACUAN (sesuai materi aplikasi; WAJIB diikuti, jangan pernah bertentangan):',
    ...DEFINITION_FACTS.map((f) => `- ${f}`),
    ...propertyFacts().map((f) => `- ${f}`),
    ...(formulas ? FORMULA_FACTS.map((f) => `- ${f}`) : []),
  ];
}
