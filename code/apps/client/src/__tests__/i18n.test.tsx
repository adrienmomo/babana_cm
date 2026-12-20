jest.mock('../auth', () => ({ apiClient: { request: jest.fn() } }));

import '@babana/api-client';
import '@babana/ui';
import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import { setLocale, t, translationsOf } from '@babana/i18n';
import { HelmetCheck } from '../components/HelmetCheck';
import { appSource, missingTranslations, packageSource, placeholderMismatches, unusedTranslations } from '@babana/i18n/dist/testing';
import { EN as UI_EN } from '@babana/ui/dist/i18n/en';
import { EN as CLIENT_EN } from '../i18n/en';

/**
 * I18N-EN : chaque texte affiché a sa traduction anglaise -- filet contre l'oubli (CLAUDE.md). Le
 * relevé lit le code source (`t()`, `tl()`, `plural()` littéraux) des paquets que cette app charge.
 */
const UI_SRC = packageSource('ui');
const CLIENT_SRC = appSource('client');

describe('I18N-EN — traductions anglaises', () => {
  afterEach(() => setLocale('fr'));

  it('@babana/ui : chaque texte a sa traduction, et aucune traduction ne reste sans texte', () => {
    expect(missingTranslations([UI_SRC], translationsOf('en'))).toEqual([]);
    expect(unusedTranslations([UI_SRC], UI_EN)).toEqual([]);
  });

  it('app Client : chaque texte a sa traduction, et aucune traduction ne reste sans texte', () => {
    expect(missingTranslations([CLIENT_SRC], translationsOf('en'))).toEqual([]);
    expect(unusedTranslations([CLIENT_SRC], CLIENT_EN)).toEqual([]);
  });

  it('aucune traduction ne perd ni n’invente un paramètre', () => {
    expect(placeholderMismatches(translationsOf('en'))).toEqual([]);
  });

  it('les textes partagés passent bien en anglais', () => {
    setLocale('en');
    expect(t('Se connecter')).toBe('Sign in');
    expect(t('Où allez-vous ?')).toBe('Where are you going?');
  });

  it('un écran passe en anglais, et revient en français, sans être rouvert', async () => {
    let root!: ReactTestRenderer;
    await act(async () => {
      root = create(React.createElement(HelmetCheck, { rideId: 'r1', onDone: () => undefined }));
    });
    const texts = () => root.root.findAllByType(Text).map((node) => node.props.children).join(' ');
    expect(texts()).toContain('Le chauffeur vous a-t-il remis un casque ?');
    await act(async () => setLocale('en'));
    expect(texts()).toContain('Did the driver give you a helmet?');
    await act(async () => setLocale('fr'));
    expect(texts()).toContain('Le chauffeur vous a-t-il remis un casque ?');
  });
});
