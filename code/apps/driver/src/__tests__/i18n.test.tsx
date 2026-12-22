import React from 'react';
import { Text } from 'react-native';
import { act, create, type ReactTestRenderer } from 'react-test-renderer';
import '@babana/api-client';
import '@babana/ui';
import { setLocale, t, translationsOf } from '@babana/i18n';
import { appSource, missingTranslations, placeholderMismatches, unusedTranslations } from '@babana/i18n/dist/testing';
import { EN as DRIVER_EN } from '../i18n/en';
import { CallButton } from '../components/CallButton';
import { longDay } from '../calendar';
import { formatMoney, ridesLabel } from '../format';

/**
 * I18N-EN : chaque texte affiché par l'app Chauffeur a sa traduction anglaise -- filet contre
 * l'oubli (CLAUDE.md). `@babana/ui` est vérifié par le test du Client.
 */
const DRIVER_SRC = appSource('driver');

describe('I18N-EN — traductions anglaises (Chauffeur)', () => {
  afterEach(() => setLocale('fr'));

  it('chaque texte a sa traduction, et aucune traduction ne reste sans texte', () => {
    expect(missingTranslations([DRIVER_SRC], translationsOf('en'))).toEqual([]);
    expect(unusedTranslations([DRIVER_SRC], DRIVER_EN)).toEqual([]);
  });

  it('aucune traduction ne perd ni n’invente un paramètre', () => {
    expect(placeholderMismatches(translationsOf('en'))).toEqual([]);
  });

  it('jours, mois, nombres et pluriels suivent la langue', () => {
    const friday = new Date(2026, 10, 27);
    expect(longDay(friday)).toBe('vendredi 27 novembre');
    expect(ridesLabel(0)).toBe('0 commande');
    setLocale('en');
    expect(longDay(friday)).toBe('Friday 27 November');
    expect(ridesLabel(0)).toBe('0 requests');
    expect(ridesLabel(1)).toBe('1 request');
    expect(formatMoney(12500)).toBe('12,500 FCFA');
    expect(t('Sur place')).toBe('Arrived');
  });

  it('un composant passe en anglais sans être rouvert', async () => {
    let root!: ReactTestRenderer;
    await act(async () => {
      root = create(<CallButton clientPhoneNumber="+237690000000" />);
    });
    const texts = () => root.root.findAllByType(Text).map((node) => node.props.children).join(' ');
    expect(texts()).toContain('Appeler le client');
    await act(async () => setLocale('en'));
    expect(texts()).toContain('Call the passenger');
    await act(async () => {
      setLocale('fr');
      root.update(<CallButton passenger clientPhoneNumber="+237690000001" />);
    });
    expect(texts()).toContain('Appeler le passager');
    await act(async () => root.unmount());
  });
});
