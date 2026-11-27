/**
 * Motifs proposés au chauffeur qui annule (demande du 6 novembre) -- des libellés d'interface,
 * envoyés tels quels comme `reason`. Le motif est obligatoire pour lui (L4-07 : le serveur le
 * refuse sinon) ; « Autre » ouvre un champ libre (`CancelRideSheet`).
 *
 * En course, l'annulation est le cas exceptionnel de C-03 (panne, accident, agression) : le
 * serveur la signale au back-office -- d'où une liste d'incidents, distincte de celle d'avant le
 * départ.
 */
export const DRIVER_CANCEL_REASONS_BEFORE_START = ['Client injoignable', 'Panne de moto', 'Problème de sécurité'];

/** Course directe (27 novembre) : le client est à côté de la moto -- « injoignable » n'a pas de
 * sens, mais il peut changer d'avis avant le départ (arbitrage : annulation sans perte de points). */
export const DRIVER_CANCEL_REASONS_DIRECT_BEFORE_START = ['Le client a changé d’avis', 'Panne de moto', 'Problème de sécurité'];

export const DRIVER_CANCEL_REASONS_IN_RIDE = ['Panne de moto', 'Accident', 'Agression / insécurité'];
