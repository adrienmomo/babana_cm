import type { LocationFailureReason } from './location.types';
import { tl } from '@babana/i18n';

/**
 * Ce que dit l'app quand la position manque (doute L6-06 §2) : les causes ne se règlent pas de la
 * même façon, le message ne doit pas les confondre. Partagé par l'accueil (carte « Nous ne savons
 * pas où vous êtes ») et « Votre trajet » (ligne « Votre position ») -- 10 décembre. Traduits à
 * l'affichage (`t(...)`, I18N-EN).
 */
export const LOCATION_ERROR_MESSAGES: Record<LocationFailureReason, string> = {
  'permission-denied': tl('L’accès à votre position est refusé.'),
  'location-disabled': tl('La localisation du téléphone est coupée.'),
  'position-unavailable': tl('Position indisponible pour le moment. Réessayez à découvert.'),
  timeout: tl('La localisation prend du temps. Réessayez.'),
};
