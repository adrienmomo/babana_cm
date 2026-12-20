import React from 'react';
import { Text } from 'react-native';
import { act, create } from 'react-test-renderer';
import {
  addTranslations,
  createLanguagePreference,
  formatNumber,
  getLocale,
  plural,
  setLocale,
  t,
  useT,
  type LanguageStorage,
} from '../src';
import { collectSourceTexts, placeholderMismatches } from '../src/testing';

addTranslations('en', {
  Paramètres: 'Settings',
  'Bonjour {name}': 'Hello {name}',
  '{count} course': '{count} ride',
  '{count} courses': '{count} rides',
  '{count} avis': '{count} review||{count} reviews',
});

afterEach(() => setLocale('fr'));

describe('t', () => {
  test('le français est la source : le texte tel quel, paramètres remplacés', () => {
    expect(t('Paramètres')).toBe('Paramètres');
    expect(t('Bonjour {name}', { name: 'Amina' })).toBe('Bonjour Amina');
  });

  test('en anglais, la traduction ; une traduction absente retombe sur le français', () => {
    setLocale('en');
    expect(t('Paramètres')).toBe('Settings');
    expect(t('Bonjour {name}', { name: 'Amina' })).toBe('Hello Amina');
    expect(t('Texte sans traduction')).toBe('Texte sans traduction');
  });

  test('un paramètre absent laisse la marque visible plutôt que « undefined »', () => {
    expect(t('Bonjour {name}')).toBe('Bonjour {name}');
  });

  test('deux traductions différentes du même texte sont refusées', () => {
    expect(() => addTranslations('en', { Paramètres: 'Preferences' })).toThrow(/conflit/);
    expect(() => addTranslations('en', { Paramètres: 'Settings' })).not.toThrow();
  });
});

describe('plural', () => {
  test('français : 0 et 1 au singulier', () => {
    expect(plural(0, '{count} course', '{count} courses')).toBe('0 course');
    expect(plural(1, '{count} course', '{count} courses')).toBe('1 course');
    expect(plural(2, '{count} course', '{count} courses')).toBe('2 courses');
  });

  test('anglais : seul 1 est au singulier', () => {
    setLocale('en');
    expect(plural(0, '{count} course', '{count} courses')).toBe('0 rides');
    expect(plural(1, '{count} course', '{count} courses')).toBe('1 ride');
    expect(plural(3, '{count} course', '{count} courses')).toBe('3 rides');
  });

  test('un mot invariable en français : la traduction porte les deux formes', () => {
    expect(plural(3, '{count} avis', '{count} avis')).toBe('3 avis');
    setLocale('en');
    expect(plural(1, '{count} avis', '{count} avis')).toBe('1 review');
    expect(plural(3, '{count} avis', '{count} avis')).toBe('3 reviews');
  });
});

test('les nombres se groupent à la façon de la langue', () => {
  expect(formatNumber(1500).replace(/\s/g, ' ')).toBe('1 500');
  setLocale('en');
  expect(formatNumber(1500)).toBe('1,500');
});

test('useT : le composant se redessine au changement de langue', () => {
  function Title() {
    const tr = useT();
    return <Text>{tr('Paramètres')}</Text>;
  }
  let tree!: ReturnType<typeof create>;
  act(() => {
    tree = create(<Title />);
  });
  expect(tree.root.findByType(Text).props.children).toBe('Paramètres');
  act(() => setLocale('en'));
  expect(tree.root.findByType(Text).props.children).toBe('Settings');
});

describe('createLanguagePreference', () => {
  function memoryStorage(initial: string | null = null): LanguageStorage & { value: string | null } {
    const storage = {
      value: initial,
      get: async () => storage.value,
      set: async (value: string) => {
        storage.value = value;
      },
    };
    return storage;
  }

  test('restore : la langue gardée sur le téléphone', async () => {
    const preference = createLanguagePreference({
      storage: memoryStorage(JSON.stringify({ locale: 'en', pending: false })),
      send: jest.fn(),
    });
    await preference.restore();
    expect(getLocale()).toBe('en');
  });

  test('restore : un stockage illisible ne bloque pas le démarrage', async () => {
    const preference = createLanguagePreference({ storage: memoryStorage('{oops'), send: jest.fn() });
    await expect(preference.restore()).resolves.toMatch(/^(fr|en)$/);
  });

  test('choose : à l’écran tout de suite, envoyé au serveur', async () => {
    const storage = memoryStorage();
    const send = jest.fn().mockResolvedValue({});
    const preference = createLanguagePreference({ storage, send });
    await preference.choose('en');
    expect(getLocale()).toBe('en');
    expect(send).toHaveBeenCalledWith('en');
    expect(JSON.parse(storage.value!)).toEqual({ locale: 'en', pending: false });
  });

  test('choix hors connexion : gardé en attente, puis renvoyé au serveur au prochain profil', async () => {
    const storage = memoryStorage(JSON.stringify({ locale: 'fr', pending: false }));
    const send = jest.fn().mockRejectedValueOnce(new TypeError('Network request failed')).mockResolvedValue({});
    const preference = createLanguagePreference({ storage, send });
    await preference.restore();
    await preference.choose('en');
    expect(getLocale()).toBe('en');
    expect(JSON.parse(storage.value!).pending).toBe(true);

    // Le profil du serveur dit encore « fr » : c'est le choix du téléphone qui repart, pas l'inverse.
    await preference.fromServer('fr');
    expect(getLocale()).toBe('en');
    expect(send).toHaveBeenLastCalledWith('en');
    expect(JSON.parse(storage.value!)).toEqual({ locale: 'en', pending: false });
  });

  test('sans choix en attente, le profil du serveur fait foi', async () => {
    const storage = memoryStorage(JSON.stringify({ locale: 'fr', pending: false }));
    const send = jest.fn();
    const preference = createLanguagePreference({ storage, send });
    await preference.restore();
    await preference.fromServer('en');
    expect(getLocale()).toBe('en');
    expect(send).not.toHaveBeenCalled();
    // Un serveur antérieur qui ne dit rien ne change rien.
    await preference.fromServer(undefined);
    expect(getLocale()).toBe('en');
  });
});

describe('testing : relevé des textes', () => {
  test('t() et plural() littéraux, sur une ou plusieurs lignes ; t de méthode ignoré', () => {
    const fs = jest.requireActual('fs') as typeof import('fs');
    const os = jest.requireActual('os') as typeof import('os');
    const path = jest.requireActual('path') as typeof import('path');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-'));
    fs.writeFileSync(
      path.join(dir, 'Screen.tsx'),
      [
        "t('Paramètres');",
        't(\n  "Votre chauffeur l\'attend",\n  { a: 1 });',
        "tr.plural(items.length, '{count} arrêt', '{count} arrêts');",
        "foo.t('pas moi'); format('pas moi non plus');",
        "t('C\\'est parti');",
        "const LABELS = { a: tl('Clair') };",
      ].join('\n')
    );
    expect([...collectSourceTexts([dir]).keys()].sort()).toEqual(
      ["C'est parti", 'Clair', 'Paramètres', "Votre chauffeur l'attend", '{count} arrêt', '{count} arrêts'].sort()
    );
  });

  test('un paramètre perdu ou inventé par une traduction est signalé', () => {
    expect(placeholderMismatches({ '{amount} FCFA': 'FCFA' })).toHaveLength(1);
    expect(placeholderMismatches({ '{amount} FCFA': '{amount} CFA francs' })).toHaveLength(0);
    expect(placeholderMismatches({ '{count} avis': '{count} review||{count} reviews' })).toHaveLength(0);
  });
});
