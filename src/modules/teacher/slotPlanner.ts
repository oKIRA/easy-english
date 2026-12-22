export interface SlotPlan {
  date: string; // AAAA-MM-DD, no fuso do navegador
  startTime: string;
  endTime: string;
  durationMinutes: number;
  weeks: number;
}

/** Divide o intervalo em aulas e repete nas semanas seguintes, descartando o que já passou. */
export function buildSlots(plan: SlotPlan, now = new Date()): { startAt: string; endAt: string }[] {
  const slots: { startAt: string; endAt: string }[] = [];
  const weeks = Math.min(12, Math.max(1, Math.floor(plan.weeks) || 1));
  for (let week = 0; week < weeks; week += 1) {
    // Sem "T" + hora, new Date('AAAA-MM-DD') seria meia-noite UTC: o dia anterior no Brasil.
    const start = new Date(`${plan.date}T${plan.startTime}`);
    const limit = new Date(`${plan.date}T${plan.endTime}`);
    start.setDate(start.getDate() + week * 7);
    limit.setDate(limit.getDate() + week * 7);
    for (;;) {
      const end = new Date(start.getTime() + plan.durationMinutes * 60000);
      if (!(end <= limit)) break;
      if (start > now) slots.push({ startAt: start.toISOString(), endAt: end.toISOString() });
      start.setTime(end.getTime());
    }
  }
  return slots;
}
