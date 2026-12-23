import { callable } from './schedulingService';

export type OwnContent = 'courses' | 'modules' | 'lessons' | 'assessments';

/** Apaga também tudo o que depende do item (aulas do módulo, respostas da avaliação etc.). */
export const deleteContent = callable<{ collection: OwnContent; id: string }, { deleted: number }>('deleteContent');
