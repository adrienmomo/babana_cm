import AsyncStorage from '@react-native-async-storage/async-storage';
import { createLanguagePreference } from '@babana/i18n';
import { apiClient } from './auth';
import './i18n/en';

/**
 * Langue de l'app (I18N-EN) : celle du profil, côté serveur ; ce téléphone en garde une copie pour
 * s'ouvrir dans la bonne langue avant le réseau, et un choix fait hors connexion jusqu'à ce que le
 * serveur l'ait reçu (`@babana/i18n`, `createLanguagePreference`).
 */
const LANGUAGE_KEY = 'babana.driver.language';

export const languagePreference = createLanguagePreference({
  storage: {
    get: () => AsyncStorage.getItem(LANGUAGE_KEY),
    set: (value) => AsyncStorage.setItem(LANGUAGE_KEY, value),
  },
  send: (language) => apiClient.request('setMyLanguage', { body: { language } }),
});
