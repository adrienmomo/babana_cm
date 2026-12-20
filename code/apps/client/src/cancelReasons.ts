import { tl } from '@babana/i18n';

/**
 * Motifs proposés au client qui annule (demande du 6 novembre) -- des libellés d'interface, envoyés
 * tels quels comme `reason` (L4-07 : motif libre, facultatif pour le client) -- en français, quelle
 * que soit la langue de l'app (I18N-EN : la feuille les affiche traduits). « Autre » ouvre un
 * champ libre (`CancelRideSheet`). Le serveur n'en déduit aucune règle.
 */
export const CLIENT_CANCEL_REASONS = [
  tl('Le chauffeur met trop de temps'),
  tl("J'ai changé d'avis"),
  tl('Mauvais point de départ'),
  tl("J'ai trouvé un autre moyen"),
];
