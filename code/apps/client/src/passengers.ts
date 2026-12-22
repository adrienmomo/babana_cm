import { http } from '@babana/contracts';
import type { Passenger } from './navigation/types';

export function normalizePassenger(name: string, raw: string): Passenger | null {
  const digits = raw.replace(/[\s.()-]/g, '').replace(/^(?:\+|00)?237(?=\d{9}$)/, '');
  const phone = '+237' + digits;
  const result = http.PassengerSchema.safeParse({ name, phone });
  return result.success ? result.data : null;
}

export function saveRelative(list: Passenger[], next: Passenger, previous?: string): Passenger[] | null {
  if (list.some((p) => p.phone === next.phone && p.phone !== previous)) return null;
  return [...list.filter((p) => p.phone !== previous), next];
}
