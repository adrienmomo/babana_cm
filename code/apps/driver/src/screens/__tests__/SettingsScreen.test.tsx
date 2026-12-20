import React from 'react';
import { Linking, Switch, Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

// Paramètres du chauffeur (SETTINGS, 20 décembre).
const mockStore = new Map<string, string>();
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStore.get(key) ?? null),
  setItem: jest.fn(async (key: string, value: string) => {
    mockStore.set(key, value);
  }),
}));
const mockClearMapCache = jest.fn();
jest.mock('@babana/maps', () => ({ clearMapCache: () => mockClearMapCache() }));
const mockTestRingtone = jest.fn();
jest.mock('../../ringtone', () => ({ testProposalRingtone: () => mockTestRingtone() }));
const mockConfig = {
  PRIVACY_URL: 'https://babana.dev/politique-de-confidentialite' as string | undefined,
  TERMS_URL: 'https://babana.dev/cgu' as string | undefined,
  APP_VERSION_NAME: '1.9' as string | undefined,
  APP_VERSION_CODE: '10' as string | undefined,
};
jest.mock('../../../config', () => ({
  get PRIVACY_URL() {
    return mockConfig.PRIVACY_URL;
  },
  get TERMS_URL() {
    return mockConfig.TERMS_URL;
  },
  get APP_VERSION_NAME() {
    return mockConfig.APP_VERSION_NAME;
  },
  get APP_VERSION_CODE() {
    return mockConfig.APP_VERSION_CODE;
  },
}));

// I18N-EN : la langue choisie part au profil (POST /me/language).
const mockRequest = jest.fn().mockResolvedValue({});
jest.mock('../../auth', () => ({ apiClient: { request: (...args: unknown[]) => mockRequest(...args) } }));

import { SettingsScreen } from '../SettingsScreen';
import { setLocale } from '@babana/i18n';
import { _resetPreferencesForTests, getPreferences } from '../../preferences';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockStore.clear();
  _resetPreferencesForTests();
  mockClearMapCache.mockReset();
  mockTestRingtone.mockReset();
  mockConfig.PRIVACY_URL = 'https://babana.dev/politique-de-confidentialite';
  mockConfig.TERMS_URL = 'https://babana.dev/cgu';
  mockConfig.APP_VERSION_NAME = '1.9';
  mockConfig.APP_VERSION_CODE = '10';
});

async function render() {
  const navigation = { navigate: jest.fn(), setOptions: jest.fn() };
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<SettingsScreen navigation={navigation as never} route={{ key: 'Settings', name: 'Settings' } as never} />);
  });
  roots.push(root);
  return { root, navigation };
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((node) => node.props.testID === id && typeof node.type !== 'string');
const switchOf = (root: ReactTestRenderer, id: string) => root.root.findAll((node) => node.type === Switch && node.props.testID === id)[0];
const text = (root: ReactTestRenderer) => JSON.stringify(root.toJSON());

test('l’apparence est dans les Paramètres', async () => {
  const { root } = await render();
  expect(root.root.findAll((node) => node.props.testID === 'theme-picker').length).toBeGreaterThan(0);
});

test('masquer mes revenus : l’interrupteur garde le choix sur ce téléphone', async () => {
  const { root } = await render();
  expect(switchOf(root, 'settings-hide-earnings').props.value).toBe(false);
  await act(async () => switchOf(root, 'settings-hide-earnings').props.onValueChange(true));
  expect(getPreferences().hideEarnings).toBe(true);
  expect(switchOf(root, 'settings-hide-earnings').props.value).toBe(true);
  expect(JSON.parse(mockStore.get('babana.driver.preferences') ?? '{}').hideEarnings).toBe(true);
});

test('bulle flottante et vibrations se coupent', async () => {
  const { root } = await render();
  await act(async () => switchOf(root, 'settings-floating-bubble').props.onValueChange(false));
  await act(async () => switchOf(root, 'settings-ringtone-vibrate').props.onValueChange(false));
  expect(getPreferences()).toMatchObject({ floatingBubble: false, ringtoneVibrate: false });
});

test('volume de la sonnerie : un seul choisi, et l’essai sonne', async () => {
  const { root } = await render();
  expect(byId(root, 'settings-ringtone-volume-high').props.accessibilityState).toEqual({ selected: true });
  await act(async () => byId(root, 'settings-ringtone-volume-low').props.onPress());
  expect(getPreferences().ringtoneVolume).toBe('low');
  expect(byId(root, 'settings-ringtone-volume-low').props.accessibilityState).toEqual({ selected: true });
  expect(byId(root, 'settings-ringtone-volume-high').props.accessibilityState).toEqual({ selected: false });
  await act(async () => byId(root, 'settings-ringtone-test').props.onPress());
  expect(mockTestRingtone).toHaveBeenCalledTimes(1);
});

test('vider le cache de la carte : le cache est vidé et l’écran le dit', async () => {
  const { root } = await render();
  await act(async () => byId(root, 'settings-clear-map-cache').props.onPress());
  expect(mockClearMapCache).toHaveBeenCalledTimes(1);
  expect(text(root)).toContain('Cache vidé');
});

test('pages légales : ouvertes dans le navigateur, à l’adresse configurée', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const { root } = await render();
  await act(async () => byId(root, 'settings-privacy').props.onPress());
  expect(openURL).toHaveBeenCalledWith('https://babana.dev/politique-de-confidentialite');
  await act(async () => byId(root, 'settings-terms').props.onPress());
  expect(openURL).toHaveBeenLastCalledWith('https://babana.dev/cgu');
  openURL.mockRestore();
});

test('sans adresse configurée, la ligne n’apparaît pas (D43)', async () => {
  mockConfig.PRIVACY_URL = undefined;
  mockConfig.TERMS_URL = undefined;
  const { root } = await render();
  expect(root.root.findAll((node) => node.props.testID === 'settings-privacy')).toHaveLength(0);
  expect(root.root.findAll((node) => node.props.testID === 'settings-terms')).toHaveLength(0);
});

test('la version du binaire est affichée, sélectionnable pour être copiée', async () => {
  const { root } = await render();
  const version = root.root.find((node) => node.props.testID === 'app-version' && node.props.selectable === true);
  expect(version.props.children).toBe('1.9 (10)');
});

test('sans version posée au build : « développement »', async () => {
  mockConfig.APP_VERSION_NAME = undefined;
  mockConfig.APP_VERSION_CODE = undefined;
  const { root } = await render();
  expect(root.root.find((node) => node.props.testID === 'app-version' && node.props.selectable === true).props.children).toBe('développement');
});

// Vu sur émulateur (20 décembre) : un appui sur le libellé ne basculait rien -- seul le petit
// interrupteur répondait. Toute la ligne bascule.
test('un appui sur la ligne entière bascule l’interrupteur', async () => {
  const { root } = await render();
  await act(async () => byId(root, 'settings-hide-earnings-row').props.onPress());
  expect(getPreferences().hideEarnings).toBe(true);
  await act(async () => byId(root, 'settings-hide-earnings-row').props.onPress());
  expect(getPreferences().hideEarnings).toBe(false);
});

// 20 décembre : « Supprimer mon compte », section « Compte » (exigé par Google Play).
test('« Supprimer mon compte » ouvre l’écran de suppression', async () => {
  const { root, navigation } = await render();
  await act(async () => byId(root, 'settings-delete-account').props.onPress());
  expect(navigation.navigate).toHaveBeenCalledWith('DeleteAccount');
});

test('I18N-EN : « English » passe l’écran en anglais tout de suite et l’envoie au profil', async () => {
  const { root } = await render();
  const visibleTexts = () => root.root.findAllByType(Text).map((node) => [node.props.children].flat().join('')).join(' | ');
  expect(visibleTexts()).toContain('Général');
  expect(visibleTexts()).toContain('English');
  try {
    await act(async () => {
      byId(root, 'language-picker-en').props.onPress();
    });
    expect(visibleTexts()).toContain('General');
    expect(visibleTexts()).toContain('Language');
    // Chaque langue garde son propre nom.
    expect(visibleTexts()).toContain('Français');
    expect(mockRequest).toHaveBeenCalledWith('setMyLanguage', { body: { language: 'en' } });
  } finally {
    await act(async () => setLocale('fr'));
  }
});
