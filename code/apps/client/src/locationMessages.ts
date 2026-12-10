import type { LocationFailureReason } from './location.types';

/**
 * Ce que dit l'app quand la position manque (doute L6-06 §2) : les causes ne se règlent pas de la
 * même façon, le message ne doit pas les confondre. Partagé par l'accueil (carte « Nous ne savons
 * pas où vous êtes ») et « Votre trajet » (ligne « Votre position ») -- 10 décembre.
 */
export const LOCATION_ERROR_MESSAGES: Record<LocationFailureReason, string> = {
  'permission-denied': 'L’accès à votre position est refusé.',
  'location-disabled': 'La localisation du téléphone est coupée.',
  'position-unavailable': 'Position indisponible pour le moment. Réessayez à découvert.',
  timeout: 'La localisation prend du temps. Réessayez.',
};
