import { AssessmentQuestion } from '../../shared/types';

export interface DraftQuestion {
  id: string;
  prompt: string;
  isOpen: boolean;
  options: string[];
  /** Posição da alternativa correta. */
  correct: number;
  points: number;
}

export const newQuestion = (): DraftQuestion => ({
  id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
  prompt: '', isOpen: false, options: ['', ''], correct: 0, points: 10,
});

/** Separa o que o aluno pode ler (perguntas) do gabarito. */
export function buildAssessment(drafts: DraftQuestion[]):
  { problem: string } | { questions: AssessmentQuestion[]; answers: Record<string, string>; maxScore: number } {
  if (!drafts.length) return { problem: 'Adicione pelo menos uma pergunta.' };
  const questions: AssessmentQuestion[] = [];
  const answers: Record<string, string> = {};
  for (const [index, draft] of drafts.entries()) {
    const number = index + 1;
    const prompt = draft.prompt.trim();
    if (!prompt) return { problem: `Escreva o enunciado da pergunta ${number}.` };
    if (!(draft.points > 0)) return { problem: `Defina os pontos da pergunta ${number}.` };
    if (draft.isOpen) {
      questions.push({ id: draft.id, prompt, type: 'open_text', points: draft.points });
      continue;
    }
    const options = draft.options.map((option) => option.trim());
    if (options.length < 2 || options.some((option) => !option)) return { problem: `Preencha as alternativas da pergunta ${number}.` };
    // A correção compara o texto da alternativa: textos iguais seriam a mesma resposta.
    if (new Set(options).size !== options.length) return { problem: `A pergunta ${number} tem alternativas repetidas.` };
    questions.push({ id: draft.id, prompt, type: 'multiple_choice', options, points: draft.points });
    answers[draft.id] = options[draft.correct];
  }
  return { questions, answers, maxScore: questions.reduce((sum, question) => sum + question.points, 0) };
}
