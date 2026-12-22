import * as Keychain from 'react-native-keychain';
import type { Passenger } from './navigation/types';
import { normalizePassenger } from './passengers';

export async function loadRelatives(service: string): Promise<Passenger[] | null> {
  const saved = await Keychain.getGenericPassword({ service });
  if (!saved) return [];
  const data: Passenger[] = JSON.parse(saved.password);
  if (!Array.isArray(data) || !data.every((p) => normalizePassenger(p.name, p.phone)?.phone === p.phone)) {
    throw new Error('Invalid passenger list');
  }
  return data;
}

export async function storeRelatives(service: string, list: Passenger[]) {
  if (!(await Keychain.setGenericPassword('passengers', JSON.stringify(list), { service }))) {
    throw new Error('Storage unavailable');
  }
}
