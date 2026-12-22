import { describe, expect, it } from 'vitest';
import { buildSlots } from '../modules/teacher/slotPlanner';

const now = new Date('2027-01-01T00:00');
const plan = { date: '2027-01-11', startTime: '14:00', endTime: '16:00', durationMinutes: 45, weeks: 1 };

describe('buildSlots', () => {
  it('mantém o dia escolhido e só cria aulas que cabem no intervalo', () => {
    const slots = buildSlots(plan, now);
    expect(slots).toHaveLength(2);
    expect(new Date(slots[0].startAt).getDate()).toBe(11);
    expect(new Date(slots[0].startAt).getHours()).toBe(14);
    expect(slots[1].startAt).toBe(slots[0].endAt);
  });
  it('repete semanalmente', () => {
    const slots = buildSlots({ ...plan, weeks: 3 }, now);
    expect(slots.map((slot) => new Date(slot.startAt).getDate())).toEqual([11, 11, 18, 18, 25, 25]);
  });
  it('ignora horários passados e intervalos inválidos', () => {
    expect(buildSlots(plan, new Date('2027-02-01T00:00'))).toEqual([]);
    expect(buildSlots({ ...plan, endTime: '13:00' }, now)).toEqual([]);
    expect(buildSlots({ ...plan, date: '' }, now)).toEqual([]);
  });
});
