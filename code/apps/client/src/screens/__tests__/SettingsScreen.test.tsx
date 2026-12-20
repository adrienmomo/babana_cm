import React from 'react';
import { Linking } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';

// Paramètres du client (SETTINGS, 20 décembre).
const mockClearMapCache = jest.fn();
jest.mock('@babana/maps', () => ({ clearMapCache: () => mockClearMapCache() }));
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
import { Text } from 'react-native';

const roots: ReactTestRenderer[] = [];
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) root.unmount();
  });
  mockClearMapCache.mockReset();
  mockConfig.PRIVACY_URL = 'https://babana.dev/politique-de-confidentialite';
  mockConfig.TERMS_URL = 'https://babana.dev/cgu';
});

const mockNavigate = jest.fn();

async function render() {
  let root!: ReactTestRenderer;
  await act(async () => {
    root = create(<SettingsScreen navigation={{ navigate: mockNavigate } as never} route={{ key: 'Settings', name: 'Settings' } as never} />);
  });
  roots.push(root);
  return root;
}

const byId = (root: ReactTestRenderer, id: string) => root.root.find((node) => node.props.testID === id && typeof node.type !== 'string');

test('l’apparence est dans les Paramètres', async () => {
  const root = await render();
  expect(root.root.findAll((node) => node.props.testID === 'theme-picker').length).toBeGreaterThan(0);
});

test('vider le cache de la carte : le cache est vidé et l’écran le dit', async () => {
  const root = await render();
  await act(async () => byId(root, 'settings-clear-map-cache').props.onPress());
  expect(mockClearMapCache).toHaveBeenCalledTimes(1);
  expect(JSON.stringify(root.toJSON())).toContain('Cache vidé');
});

test('pages légales ouvertes à l’adresse configurée ; absentes sans adresse (D43)', async () => {
  const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  const root = await render();
  await act(async () => byId(root, 'settings-privacy').props.onPress());
  expect(openURL).toHaveBeenCalledWith('https://babana.dev/politique-de-confidentialite');
  await act(async () => byId(root, 'settings-terms').props.onPress());
  expect(openURL).toHaveBeenLastCalledWith('https://babana.dev/cgu');
  openURL.mockRestore();

  mockConfig.PRIVACY_URL = undefined;
  mockConfig.TERMS_URL = undefined;
  const bare = await render();
  expect(bare.root.findAll((node) => node.props.testID === 'settings-privacy')).toHaveLength(0);
  expect(bare.root.findAll((node) => node.props.testID === 'settings-terms')).toHaveLength(0);
});

test('la version du binaire, sélectionnable pour être copiée', async () => {
  const root = await render();
  expect(root.root.find((node) => node.props.testID === 'app-version' && node.props.selectable === true).props.children).toBe('1.9 (10)');
});

// 20 décembre : « Supprimer mon compte », section « Compte » (exigé par Google Play).
test('« Supprimer mon compte » ouvre l’écran de suppression', async () => {
  const root = await render();
  await act(async () => byId(root, 'settings-delete-account').props.onPress());
  expect(mockNavigate).toHaveBeenCalledWith('DeleteAccount');
});

test('I18N-EN : « English » passe l’écran en anglais tout de suite et l’envoie au profil', async () => {
  const root = await render();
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
