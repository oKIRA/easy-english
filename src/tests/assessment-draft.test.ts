import { describe, expect, it } from 'vitest';
import { buildAssessment, DraftQuestion } from '../modules/teacher/assessmentDraft';

const choice: DraftQuestion = { id: 'a', prompt: ' She ___ ', isOpen: false, options: [' go', 'goes '], correct: 1, points: 10 };

describe('buildAssessment', () => {
  it('separa o gabarito das perguntas que o aluno lê', () => {
    const built = buildAssessment([choice, { ...choice, id: 'b', isOpen: true, points: 5 }]);
    expect(built).toEqual({
      questions: [
        { id: 'a', prompt: 'She ___', type: 'multiple_choice', options: ['go', 'goes'], points: 10 },
        { id: 'b', prompt: 'She ___', type: 'open_text', points: 5 },
      ],
      answers: { a: 'goes' },
      maxScore: 15,
    });
  });

  it('recusa avaliação vazia, alternativa em branco, repetida e sem pontos', () => {
    const drafts = [[], [{ ...choice, options: ['go', ' '] }], [{ ...choice, options: ['go', 'go '] }], [{ ...choice, points: 0 }]];
    for (const draft of drafts) expect(buildAssessment(draft)).toHaveProperty('problem');
  });
});
