import * as Keychain from 'react-native-keychain';
import { passengerDraft, type SavedPassenger } from './passengers';

export async function loadRelatives(service: string): Promise<SavedPassenger[] | null> {
  const saved = await Keychain.getGenericPassword({ service });
  if (!saved) return [];
  const data: SavedPassenger[] = JSON.parse(saved.password);
  if (!Array.isArray(data) || !data.every((p) => passengerDraft(p.name, p.phone)?.phone === p.phone &&
    (p.label === undefined || typeof p.label === 'string') &&
    (!p.pickup || (typeof p.pickup.label === 'string' &&
      Number.isFinite(p.pickup.position.latitude) && Math.abs(p.pickup.position.latitude) <= 90 &&
      Number.isFinite(p.pickup.position.longitude) && Math.abs(p.pickup.position.longitude) <= 180)))) {
    throw new Error('Invalid passenger list');
  }
  return data;
}

export async function storeRelatives(service: string, list: SavedPassenger[]) {
  if (!(await Keychain.setGenericPassword('passengers', JSON.stringify(list), { service }))) {
    throw new Error('Storage unavailable');
  }
}
