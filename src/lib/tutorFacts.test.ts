import { describe, expect, it } from 'vitest';
import { PROPERTY_ROWS } from '../content/properties';
import { buildPhotoPrompt } from './photoSolve';
import { propertyFacts, tutorFacts } from './tutorFacts';
import { buildSystemPrompt } from './tutorPrompt';

const general = {
  topic: 'Pertanyaan umum segiempat',
  question: 'jajargenjang itu trapesium bukan?',
  correctAnswer: '',
  solutionSteps: [],
  attempts: 0,
  solutionShown: false,
  general: true,
};

describe('tutor fact sheet', () => {
  it('has one line for every property row, taken from PROPERTY_ROWS', () => {
    const lines = propertyFacts();
    expect(lines).toHaveLength(PROPERTY_ROWS.length);
    expect(lines.find((l) => l.startsWith('Banyak simetri lipat'))).toContain('jajargenjang 0');
    expect(lines.find((l) => l.startsWith('Tepat sepasang sisi sejajar'))).toContain('jajargenjang tidak');
    expect(lines.find((l) => l.startsWith('Tingkat simetri putar'))).toContain('layang-layang tidak ada');
  });
  it('states the definitions students most often get wrong', () => {
    const text = tutorFacts().join('\n');
    expect(text).toContain('TEPAT sepasang sisi sejajar');
    expect(text).toMatch(/jajargenjang.*BUKAN trapesium/);
    expect(text).toMatch(/Belah ketupat ADALAH layang-layang/);
    expect(text).toMatch(/persegi ADALAH persegi panjang/);
  });
  it('is part of the tutor and Foto Soal prompts', () => {
    expect(buildSystemPrompt(general)).toContain('FAKTA ACUAN');
    const photo = buildPhotoPrompt();
    expect(photo).toContain('FAKTA ACUAN');
    // Foto Soal writes fractions as a/b, so its fact block carries no ½ formulas.
    expect(photo).not.toContain('L = ½');
  });
});
