// Paramètres du chauffeur (20 décembre) : gardés sur ce téléphone, relus au démarrage ; une valeur
// abîmée ou absente retombe sur celle d'avant les Paramètres.
const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
}));

import { DEFAULT_PREFERENCES, _resetPreferencesForTests, getPreferences, loadPreferences, setPreference, subscribePreferences } from '../preferences';

beforeEach(() => {
  mockStore.clear();
  _resetPreferencesForTests();
});

test('par défaut : revenus visibles, bulle active, sonnerie forte avec vibrations', async () => {
  expect(await loadPreferences()).toEqual({ hideEarnings: false, floatingBubble: true, ringtoneVolume: 'high', ringtoneVibrate: true });
});

test('un choix est gardé et relu au prochain démarrage', async () => {
  await setPreference('hideEarnings', true);
  await setPreference('ringtoneVolume', 'low');
  _resetPreferencesForTests();
  expect(getPreferences()).toEqual(DEFAULT_PREFERENCES);
  expect(await loadPreferences()).toMatchObject({ hideEarnings: true, ringtoneVolume: 'low' });
});

test('une valeur stockée abîmée retombe sur la valeur par défaut', async () => {
  mockStore.set('babana.driver.preferences', JSON.stringify({ hideEarnings: 'oui', ringtoneVolume: 'énorme', floatingBubble: false }));
  expect(await loadPreferences()).toEqual({ ...DEFAULT_PREFERENCES, floatingBubble: false });
  mockStore.set('babana.driver.preferences', '{pas du json');
  expect(await loadPreferences()).toEqual(DEFAULT_PREFERENCES);
});

test('les abonnés voient chaque changement', async () => {
  const seen: boolean[] = [];
  subscribePreferences((next) => seen.push(next.hideEarnings));
  await setPreference('hideEarnings', true);
  await setPreference('hideEarnings', false);
  expect(seen).toEqual([true, false]);
});
