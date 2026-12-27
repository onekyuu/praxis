import type day from '../day.json';

export type Person = (typeof day.people)[number];
export type Department = (typeof day.departments)[number];
type Visit = (typeof day.visits)[number] & { notice?: { recipient: string; receipt: string } };
export interface Desk extends Omit<typeof day, 'visits'> {
  visits: Visit[];
  totals: Record<number, number>;
}
export interface PageProps {
  desk: Desk;
  save: (
    change: Partial<Pick<Desk, 'visits' | 'people' | 'departments'>>,
    action: string,
    subject: string,
  ) => void;
}

export function ownerName(desk: Desk, id: number): string {
  const owner = desk.people.find((person) => person.id === id);
  if (!owner) throw new Error('缺少负责人');
  return owner.name;
}

export function headcount(desk: Pick<Desk, 'people'>, department: number): number {
  return desk.people.filter((person) => person.department === department).length;
}
