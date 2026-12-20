import { NativeModules } from 'react-native';

// 15 novembre : la sonnerie d'une proposition boucle jusqu'à la réponse ou l'expiration -- l'arrêt
// automatique est natif, borné : un téléphone dans une poche ne sonne jamais sans fin.

const start = jest.fn();
const stop = jest.fn();
(NativeModules as Record<string, unknown>).BabanaRingtone = { start, stop };

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
}));

import { RINGTONE_DEFAULT_MAX_MS, RINGTONE_TEST_MS, ringDurationMs, startProposalRingtone, stopProposalRingtone, testProposalRingtone } from '../ringtone';
import { _resetPreferencesForTests, setPreference } from '../preferences';

beforeEach(() => {
  _resetPreferencesForTests();
  start.mockReset();
  stop.mockReset();
});

const NOW = Date.parse('2026-11-15T12:00:00Z');

test('jusqu’à l’échéance de la proposition', () => {
  expect(ringDurationMs('2026-11-15T12:00:25Z', NOW)).toBe(25_000);
});

test('bornée : jamais moins de 5 s, jamais plus de 60 s (une horloge de téléphone dérive)', () => {
  expect(ringDurationMs('2026-11-15T11:59:00Z', NOW)).toBe(5_000);
  expect(ringDurationMs('2026-11-15T12:30:00Z', NOW)).toBe(60_000);
});

test('sans échéance connue : la durée par défaut', () => {
  expect(ringDurationMs(null, NOW)).toBe(RINGTONE_DEFAULT_MAX_MS);
  expect(ringDurationMs('pas une date', NOW)).toBe(RINGTONE_DEFAULT_MAX_MS);
});

// 20 décembre : volume et vibrations viennent des Paramètres ; par défaut, ceux d'avant (plein
// volume des alarmes, vibrations).
test('démarre et s’arrête par le module natif', () => {
  startProposalRingtone(null);
  expect(start).toHaveBeenCalledWith(RINGTONE_DEFAULT_MAX_MS, 1, true);
  stopProposalRingtone();
  expect(stop).toHaveBeenCalledTimes(1);
});

test('volume et vibrations choisis dans les Paramètres', async () => {
  await setPreference('ringtoneVolume', 'low');
  await setPreference('ringtoneVibrate', false);
  startProposalRingtone(null);
  expect(start).toHaveBeenCalledWith(RINGTONE_DEFAULT_MAX_MS, 0.3, false);
  await setPreference('ringtoneVolume', 'medium');
  startProposalRingtone(null);
  expect(start).toHaveBeenLastCalledWith(RINGTONE_DEFAULT_MAX_MS, 0.6, false);
});

test('« Tester la sonnerie » : quelques secondes, au volume choisi', async () => {
  await setPreference('ringtoneVolume', 'medium');
  testProposalRingtone();
  expect(start).toHaveBeenCalledWith(RINGTONE_TEST_MS, 0.6, true);
});
