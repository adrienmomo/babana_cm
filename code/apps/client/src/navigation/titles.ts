import { tl } from '@babana/i18n';
import { APP_NAME } from '../brand';
import type { ClientParamList } from './types';

/**
 * Titre affiché dans la barre de chaque écran. Un `Record` sur toutes les routes : ajouter un écran
 * sans lui donner de titre ne compile pas -- sinon la barre affiche le nom technique de la route
 * (« Home », « Quote »), en anglais, devant le client.
 */
export const SCREEN_TITLES: Record<keyof ClientParamList, string> = {
  Home: APP_NAME,
  Trip: tl('Votre trajet'),
  Quote: tl('Votre course'),
  Waiting: tl('Recherche d’un chauffeur'),
  // L'écran affiche déjà l'étape (« Votre chauffeur arrive », « Course en cours ») : la barre ne la répète pas.
  Tracking: tl('Suivi de course'),
  AddStop: tl('Ajouter un arrêt'),
  RideSummary: tl('Course terminée'),
  Account: tl('Mon profil'),
  Settings: tl('Paramètres'),
  DeleteAccount: tl('Supprimer mon compte'),
  Help: tl('Aide'),
  RideReport: tl('Signaler un problème'),
  Places: tl('Mes adresses'),
  EditPlace: tl('Adresse'),
  TrustedContacts: tl('Contacts de confiance'),
  History: tl('Mes courses'),
  Invoice: tl('Facture'),
  Referral: tl('Code de parrainage'),
};
