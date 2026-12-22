import { z } from 'zod';
import { envelopeSchema } from './envelope';
import { LatLngSchema, MoneyAmountSchema, RideIdSchema, DriverIdSchema, IsoDateTimeSchema } from '../http/common';
import { NearbyDriverSchema } from '../http/driver';
import { PICKUP_NOTE_MAX_LENGTH, RideStateSchema } from '../http/ride';
import { FareBreakdownSchema, VehicleClassSchema } from '../http/quote';
import { QuickMessageCodeSchema, RideRouteSchema } from './client-to-server';
import { RideStopSchema } from '../http/stops';

/**
 * Tous les messages émis DEPUIS le serveur, à destination de l'application Chauffeur ou de
 * l'application Client (même convention de regroupement que client-to-server.ts).
 */

// --- Serveur vers chauffeur ----------------------------------------------------------------

/** Destinataire : chauffeur. Nouvelle proposition (transition requested/rejected -> proposed). */
/**
 * `distanceMeters` est la distance de la **course** (départ -> arrivée, celle qui sert au tarif,
 * D15/L2-05). `distanceToOriginMeters` (D51, 31 août -- amoa/questions/REPONSES-2026-08-31.md §3 ;
 * écart d'origine `amoa/questions/L6-11.md`) est la distance à vol d'oiseau que le chauffeur doit
 * parcourir **à vide** pour rejoindre le client -- le serveur la connaît, il vient de trier les
 * cinq plus proches. Pour quelqu'un qui décide en trente secondes c'est souvent le chiffre le plus
 * déterminant : une course à 500 FCFA qui demande trois kilomètres à vide n'est pas la même
 * affaire. Approximation présentée comme telle (Haversine, jamais un itinéraire -- É8, aucun
 * routage deux-roues au Cameroun), même honnêteté que la distance de `nearby.drivers` et l'ETA de
 * `driver.position`. `null` si la position du chauffeur n'est pas lisible à cet instant précis
 * (TTL expiré entre la sélection et la réservation) -- ne bloque jamais l'envoi de la proposition
 * (même raisonnement que D30 pour le profil chauffeur).
 */
export const ProposalNewPayloadSchema = z.object({
  thirdParty: z.boolean().optional(),
  rideId: RideIdSchema,
  origin: LatLngSchema,
  destination: LatLngSchema,
  amount: MoneyAmountSchema,
  distanceMeters: z.number().int().nonnegative(),
  distanceToOriginMeters: z.number().int().nonnegative().nullable(),
  expiresAt: IsoDateTimeSchema,
  /** Indication du client (`CreateRideRequest.pickupNote`), `null` s'il n'en a pas laissé. */
  pickupNote: z.string().max(PICKUP_NOTE_MAX_LENGTH).nullable().default(null),
});
export const ProposalNewMessageSchema = envelopeSchema('proposal.new', ProposalNewPayloadSchema);
export type ProposalNewMessage = z.infer<typeof ProposalNewMessageSchema>;

/**
 * Une proposition active retrouvée par resynchronisation (L7-04, `session.synced.activeProposal`
 * ci-dessous) : le cas d'une app qui n'a **jamais** reçu `proposal.new` -- fermée à l'émission,
 * ouverte depuis la notification push. Même forme que `proposal.new` (une seule définition du
 * détail d'une proposition), plus `emittedAt` : l'enveloppe de `session.synced` date de la
 * resynchronisation, pas de l'émission d'origine, or c'est bien celle-ci qu'il faut pour un
 * délai d'acheminement honnête (`proposal.seen`, critère 4) et un compte à rebours honnête --
 * `expiresAt` porte l'échéance réelle (le délai d'acceptation restant, pas trente secondes
 * fraîches, pas le TTL de la réservation qui est une autre durée).
 */
export const ActiveProposalSchema = ProposalNewPayloadSchema.extend({
  emittedAt: IsoDateTimeSchema,
});
export type ActiveProposal = z.infer<typeof ActiveProposalSchema>;

/** Destinataire : chauffeur. Le délai d'acceptation a expiré sans réponse (transition proposed -> rejected). */
export const ProposalExpiredPayloadSchema = z.object({
  rideId: RideIdSchema,
});
export const ProposalExpiredMessageSchema = envelopeSchema('proposal.expired', ProposalExpiredPayloadSchema);
export type ProposalExpiredMessage = z.infer<typeof ProposalExpiredMessageSchema>;

/**
 * Destinataire : chauffeur. Son `proposal.accept` a été résolu atomiquement en sa faveur
 * (transition proposed -> assigned) -- symétrique de `ride.assigned` côté client (D49, 31 août,
 * amoa/questions/REPONSES-2026-08-31.md §2 ; écart d'origine `amoa/questions/L6-12.md`). Avant
 * ce message, `ProposalScreen` ne connaissait que les issues négatives (`proposal.expired`) et
 * devait inférer le succès d'un silence -- un délai de grâce deviné (1500 ms), jamais calibré,
 * toujours trop court ou trop long sur un réseau de Douala. Émis au même point que
 * `ride.assigned` (`proposal/lifecycle.ts::accept`, juste après le succès de `resolveProposal`) :
 * toute action émise sur le fil reçoit une réponse, positive ou négative.
 *
 * `clientPhoneNumber` (D42, 27 août -- amoa/questions/REPONSES-2026-09-02.md §1) : symétrique de
 * `phoneNumber` sur `ride.assigned` ci-dessous -- même discipline que l'immatriculation, révélé à
 * l'affectation, effacé à la fin de course, des deux côtés. Lu directement depuis
 * `ProposalDetails` (posé par `propose()`, donc déjà en Redis au moment de `accept()` -- un GET
 * local, jamais un appel Odoo) précisément pour rester disponible AVANT tout `await` sur Odoo ou
 * le cache de profils, la contrainte D49 ci-dessus ne change pas avec ce champ. `null` si
 * l'enregistrement de proposition a expiré entre la résolution atomique et sa lecture (filet déjà
 * existant, `consumeRecord`) -- jamais bloquant, même raisonnement que D30.
 */
export const ProposalAcceptedPayloadSchema = z.object({
  thirdParty: z.boolean().optional(),
  rideId: RideIdSchema,
  clientPhoneNumber: z.string().nullable(),
});
export const ProposalAcceptedMessageSchema = envelopeSchema('proposal.accepted', ProposalAcceptedPayloadSchema);
export type ProposalAcceptedMessage = z.infer<typeof ProposalAcceptedMessageSchema>;

/**
 * Destinataire : chauffeur ou client, selon la connexion à laquelle le serveur choisit de le
 * pousser — un seul type de message, un seul émetteur (le serveur), simplement délivré aux
 * rôles concernés par la course annulée. Le critère d'acceptation 1 de C-02 porte sur
 * l'émetteur (client vs serveur), pas sur le nombre de destinataires possibles.
 *
 * `cancelledBy` (L4-12, amoa/questions/REPONSES-2026-08-28.md §2) : le destinataire dépend de
 * l'acteur -- un client qui annule prévient le chauffeur, un chauffeur prévient le client, un
 * superviseur prévient les deux (jamais celui qui vient de décider, qui le sait déjà). Sans ce
 * champ, un chauffeur qui apprend qu'une course est annulée ne peut pas distinguer un client qui
 * a changé d'avis d'une annulation par supervision -- le minimum pour ne pas rouler pour rien
 * vers un point de prise en charge qui n'existe plus.
 */
export const RideCancelledPayloadSchema = z.object({
  rideId: RideIdSchema,
  cancelledBy: z.enum(['client', 'driver', 'supervisor']),
  reason: z.string().max(280).optional(),
});
export const RideCancelledMessageSchema = envelopeSchema('ride.cancelled', RideCancelledPayloadSchema);
export type RideCancelledMessage = z.infer<typeof RideCancelledMessageSchema>;

// --- Serveur vers client (passager) --------------------------------------------------------

/**
 * Destinataire : client. Réponse à nearby.subscribe, puis mises à jour périodiques.
 * Réutilise NearbyDriverSchema (`http/driver.ts`) : même garde-fou .strict(), une seule
 * définition de la règle « un chauffeur proche n'est qu'un point anonyme » (critère d'acceptation
 * 3, resserré le 22 octobre : plus aucune donnée du chauffeur avant l'affectation). `GET /drivers/nearby` en partageait
 * la forme avant d'être retiré du contrat, jamais implémenté (`amoa/questions/C-01R.md` §1) --
 * nearby.drivers est désormais le seul chemin de découverte des chauffeurs proches.
 */
export const NearbyDriversPayloadSchema = z.object({
  drivers: z.array(NearbyDriverSchema).max(5),
});
export const NearbyDriversMessageSchema = envelopeSchema('nearby.drivers', NearbyDriversPayloadSchema);
export type NearbyDriversMessage = z.infer<typeof NearbyDriversMessageSchema>;

/**
 * Destinataire : client. Accusé de réception de `nearby.subscribe` -- accepté, ou refusé pour
 * limitation de débit avec un délai avant nouvelle tentative (L3-05 / L6-06, 23 août --
 * amoa/questions/REPONSES-2026-08-23.md §2). Avant cet accusé, un abonnement refusé ne
 * produisait rien : un client qui insiste sur « Réessayer » pouvait cesser d'être servi sans
 * qu'aucun élément ne le lui dise -- un silence est le pire retour possible pour une limitation
 * de débit, il pousse exactement au comportement qui l'aggrave.
 */
/**
 * `broadcastIntervalMs` (D50, 31 août -- amoa/questions/REPONSES-2026-08-31.md §2) : la cadence
 * réelle de la diffusion `nearby.drivers` qui va suivre, annoncée par le serveur au moment où il
 * l'accepte. L'application n'a plus de copie locale de `NEARBY_BROADCAST_INTERVAL_SECONDS` à tenir
 * d'accord avec la base -- elle apprend du serveur à quel rythme les messages arrivent, donc à
 * partir de quand un silence est anormal (surveillance L3-20). Deux copies d'une même valeur sans
 * mécanisme pour les tenir d'accord finissent par diverger en silence (D23 sous un autre costume).
 * Absent d'un refus : sans diffusion à venir, il n'y a pas de cadence à annoncer.
 */
export const NearbySubscribeAckPayloadSchema = z.discriminatedUnion('accepted', [
  z.object({ accepted: z.literal(true), broadcastIntervalMs: z.number().int().positive() }),
  z.object({ accepted: z.literal(false), retryAfterMs: z.number().int().positive() }),
]);
export const NearbySubscribeAckMessageSchema = envelopeSchema('nearby.subscribe.ack', NearbySubscribeAckPayloadSchema);
export type NearbySubscribeAckMessage = z.infer<typeof NearbySubscribeAckMessageSchema>;

/**
 * Destinataire : client. Accusé de réception de `ride.track` (D50, 31 août) -- porte la cadence
 * réelle de la diffusion `driver.position` qui va suivre, même rôle que `broadcastIntervalMs`
 * dans `nearby.subscribe.ack` ci-dessus. Avant ce message, `TrackingScreen` tenait une copie
 * locale de `TRACKING_BROADCAST_INTERVAL_SECONDS`, sans aucun moyen de la garder d'accord avec la
 * valeur serveur. Émis à chaque `ride.track` accepté, y compris un réabonnement après reconnexion
 * -- l'application relit alors la cadence courante plutôt que de supposer qu'elle n'a pas changé.
 */
export const RideTrackAckPayloadSchema = z.object({
  broadcastIntervalMs: z.number().int().positive(),
});
export const RideTrackAckMessageSchema = envelopeSchema('ride.track.ack', RideTrackAckPayloadSchema);
export type RideTrackAckMessage = z.infer<typeof RideTrackAckMessageSchema>;

/**
 * Destinataire : client. Le chauffeur sélectionné a été réservé (transition -> proposed).
 *
 * Redondant pour l'appareil qui a fait la demande : `POST /rides/{id}/dispatch`
 * (`DispatchRideResponse.state`, `controllers/ride.py`) le lui apprend déjà de façon synchrone,
 * dans la réponse HTTP elle-même. Ce message garde son rôle pour **un second appareil du même
 * client** -- un téléphone se partage en famille à Douala, et la personne qui commande n'est pas
 * toujours celle qui voyage (amoa/questions/REPONSES-2026-08-28.md §1). Gardé au contrat
 * pour cette raison, contrairement à `ride.start`/`ride.complete`/`cash.limit.warning`, retirés
 * le même soir faute de tout rôle réel.
 */
export const RideProposedPayloadSchema = z.object({
  rideId: RideIdSchema,
  driverId: DriverIdSchema,
  proposalExpiresAt: IsoDateTimeSchema,
});
export const RideProposedMessageSchema = envelopeSchema('ride.proposed', RideProposedPayloadSchema);
export type RideProposedMessage = z.infer<typeof RideProposedMessageSchema>;

/**
 * Destinataire : client. Le chauffeur a accepté (transition -> assigned).
 *
 * `firstName`/`photoUrl`/`motorcycleClass`/`licensePlate` ajoutés le 25 août (D41,
 * amoa/questions/REPONSES-2026-08-25.md §2) : de quoi reconnaître la moto qui arrive. Avant
 * l'affectation, rien de tout cela ne quitte le serveur pour ce client — `nearby.drivers`
 * (précédent, ci-dessus) reste la seule vue disponible, et son schéma n'a pas changé :
 * `licensePlate` en particulier n'y figure toujours pas (C2b, la flotte ne doit pas être
 * balayable par un client qui ne fait que regarder). C'est le choix du client qui fait basculer
 * la sensibilité de la même donnée — ce client-là a choisi ce chauffeur-là.
 *
 * Nullable, même raison que `NearbyDriverSchema` (D30) : un profil chauffeur qu'Odoo n'a jamais
 * fini de synchroniser ne doit jamais retarder ni bloquer l'envoi de `ride.assigned` — la
 * confirmation de l'affectation elle-même ne dépend d'aucun de ces quatre champs (cinq avec
 * `phoneNumber` ci-dessous, même discipline).
 *
 * `phoneNumber` (D42, 27 août — amoa/questions/REPONSES-2026-09-02.md §1) : le numéro du
 * chauffeur, pour que le client puisse l'appeler pendant l'approche puis la course
 * (`amoa/questions/L6-09.md`). Suit exactement la même discipline que `licensePlate` : délibérément
 * exclu de `nearby.drivers` (C2b, la flotte ne doit pas être balayable par un client qui ne fait
 * que regarder), révélé seulement ici — à l'affectation — et effacé à la fin de course des deux
 * côtés (`RideSummary` ne le reçoit jamais, voir `apps/client/src/navigation/types.ts`).
 */
export const RideAssignedPayloadSchema = z.object({
  rideId: RideIdSchema,
  driverId: DriverIdSchema,
  firstName: z.string().nullable(),
  /**
   * Nom de famille (15 novembre : le client voit le nom complet de son chauffeur, décision du
   * maître d'ouvrage). Facultatif : un profil mis en cache avant ce changement ne le porte pas.
   */
  lastName: z.string().nullable().optional(),
  /** Photo de profil validée au back-office, en URL signée à durée limitée (15 novembre). */
  photoUrl: z.string().url().nullable(),
  motorcycleClass: VehicleClassSchema.nullable(),
  licensePlate: z.string().nullable(),
  phoneNumber: z.string().nullable(),
});
export const RideAssignedMessageSchema = envelopeSchema('ride.assigned', RideAssignedPayloadSchema);
export type RideAssignedMessage = z.infer<typeof RideAssignedMessageSchema>;

/**
 * Destinataire : client. Le chauffeur a refusé, ou le délai a expiré (transition -> rejected).
 * `driverId` et `reason` ajoutés le 23 août (L6-08, amoa/questions/L3-07.md) : la première
 * rédaction ne portait que `rideId`, alors que L3-07 (critère 2) promet déjà au client "un motif
 * distinct de l'expiration" et que L6-08 doit écarter précisément ce chauffeur de la liste
 * réaffichée -- deux informations que le client ne pouvait pas obtenir de ce message.
 */
export const RideRejectedPayloadSchema = z.object({
  rideId: RideIdSchema,
  driverId: DriverIdSchema,
  reason: z.enum(['driver_rejected', 'driver_timeout']),
});
export const RideRejectedMessageSchema = envelopeSchema('ride.rejected', RideRejectedPayloadSchema);
export type RideRejectedMessage = z.infer<typeof RideRejectedMessageSchema>;

/**
 * Destinataire : client. Plus aucun chauffeur à solliciter pour cette course : la recherche
 * automatique (le plus proche, puis le suivant après chaque refus ou expiration) a épuisé le vivier
 * ou le nombre de tentatives (babana.dispatch_max_attempts). La course reste `rejected` ; le client
 * choisit entre « Réessayer » (`POST /rides/{id}/dispatch`, nouveau tour) et « Annuler ». Émis au
 * COMMIT d'Odoo (D32), jamais avant.
 */
export const RideUnmatchedPayloadSchema = z.object({
  rideId: RideIdSchema,
});
export const RideUnmatchedMessageSchema = envelopeSchema('ride.unmatched', RideUnmatchedPayloadSchema);
export type RideUnmatchedMessage = z.infer<typeof RideUnmatchedMessageSchema>;

/**
 * Destinataire : client. Suivi de position pendant une course affectée ou en cours (L3-09).
 *
 * `position` est en précision réelle ici, contrairement à `nearby.drivers` (L3-05) : une fois la
 * course affectée, le client a le droit de savoir où est le chauffeur qui vient le chercher --
 * l'arrondi de C2b ne protège plus rien qui vaille pour cette course-là.
 *
 * `etaSeconds` : distance à vol d'oiseau jusqu'au point de prise en charge, convertie par une
 * vitesse moyenne plausible (config, jamais codée en dur) -- pas un temps de trajet routier
 * (aucun service de routage accessible depuis le service temps réel, D3). Même honnêteté que la
 * distance de `nearby.drivers` : une approximation présentée comme telle, jamais une fausse
 * précision.
 */
export const DriverPositionPayloadSchema = z.object({
  rideId: RideIdSchema,
  position: LatLngSchema,
  etaSeconds: z.number().int().nonnegative(),
});
export const DriverPositionMessageSchema = envelopeSchema('driver.position', DriverPositionPayloadSchema);
export type DriverPositionMessage = z.infer<typeof DriverPositionMessageSchema>;

/**
 * Destinataire : client. Le tracé que le chauffeur a calculé (`route.share`), rediffusé tel quel :
 * chemin vers le client pendant l'approche (`approach`), puis vers la destination une fois la
 * course commencée (`transit`). Rejoué à l'abonnement `ride.track` pour un client qui arrive tard
 * (reconnexion, app relancée).
 */
export const RideRoutePayloadSchema = RideRouteSchema.extend({
  rideId: RideIdSchema,
});
export const RideRouteMessageSchema = envelopeSchema('ride.route', RideRoutePayloadSchema);
export type RideRouteMessage = z.infer<typeof RideRouteMessageSchema>;

/**
 * Destinataire : client (et appareils du chauffeur). Le chauffeur a déclaré « Sur place »
 * (`POST /rides/{id}/arrived`, écrit dans Odoo, poussé au commit). `arrivedAt` est l'heure d'Odoo :
 * les deux apps comptent l'attente depuis elle ; `noShowGraceSeconds` est le délai après lequel le
 * chauffeur peut annuler pour « client absent ». Rejoué à l'abonnement `ride.track`.
 */
export const DriverArrivedPayloadSchema = z.object({
  rideId: RideIdSchema,
  arrivedAt: IsoDateTimeSchema,
  noShowGraceSeconds: z.number().int().positive(),
});
export const DriverArrivedMessageSchema = envelopeSchema('driver.arrived', DriverArrivedPayloadSchema);
export type DriverArrivedMessage = z.infer<typeof DriverArrivedMessageSchema>;

/** Destinataire : l'autre participant de la course. Un message rapide (`chat.send`) relayé. */
export const ChatMessagePayloadSchema = z.object({
  rideId: RideIdSchema,
  code: QuickMessageCodeSchema,
  from: z.enum(['driver', 'client']),
});
export const ChatMessageMessageSchema = envelopeSchema('chat.message', ChatMessagePayloadSchema);
export type ChatMessageMessage = z.infer<typeof ChatMessageMessageSchema>;
export const ChatUpdatedMessageSchema = envelopeSchema('chat.updated', z.object({
  rideId: RideIdSchema, from: z.enum(['driver', 'client']),
}));
export const ChatPeerTypingMessageSchema = envelopeSchema('chat.peer.typing', z.object({
  rideId: RideIdSchema, active: z.boolean(),
}));

/** Destinataire : client. Transition -> in_progress. */
export const RideStartedPayloadSchema = z.object({
  rideId: RideIdSchema,
  /**
   * Avis montré au client à chaque démarrage (L4-16) : « Votre trajet est enregistré pour votre
   * sécurité. » Texte du serveur, traduisible -- jamais écrit dans l'app. Vide : rien à montrer.
   */
  securityNotice: z.string(),
});
export const RideStartedMessageSchema = envelopeSchema('ride.started', RideStartedPayloadSchema);
export type RideStartedMessage = z.infer<typeof RideStartedMessageSchema>;

/**
 * Destinataire : client. « Tout va bien ? » (RIDE-CHECK, 20 décembre) : pendant la course, le
 * service temps réel a vu un arrêt prolongé (`long_stop`) ou un éloignement de la destination
 * (`detour`), aux seuils réglés dans Odoo. Le client répond par `ride.check.answer` ; sans réponse
 * dans `answerWithinSeconds`, l'agence reçoit une alerte (incident). Une fois par motif et par
 * course. `question` : texte du serveur, jamais écrit dans l'app.
 */
export const RideCheckReasonSchema = z.enum(['long_stop', 'detour']);
export type RideCheckReason = z.infer<typeof RideCheckReasonSchema>;
export const RideCheckPayloadSchema = z.object({
  rideId: RideIdSchema,
  reason: RideCheckReasonSchema,
  question: z.string().min(1),
  answerWithinSeconds: z.number().int().nonnegative(),
});
export const RideCheckMessageSchema = envelopeSchema('ride.check', RideCheckPayloadSchema);
export type RideCheckMessage = z.infer<typeof RideCheckMessageSchema>;

/**
 * Destinataire : chauffeur seul. Le client a ajouté un arrêt en cours de course (L4-14) et
 * confirmé le nouveau prix ; le chauffeur ne peut pas refuser. Porte la liste à jour des arrêts
 * PRÉVUS, dans l'ordre -- l'app redessine l'itinéraire depuis elle (D83). Aucun montant : le prix
 * n'est pas l'affaire de cet écran.
 */
export const RideStopAddedPayloadSchema = z.object({
  rideId: RideIdSchema,
  stops: z.array(RideStopSchema),
});
export const RideStopAddedMessageSchema = envelopeSchema('ride.stop.added', RideStopAddedPayloadSchema);
export type RideStopAddedMessage = z.infer<typeof RideStopAddedMessageSchema>;

/**
 * Destinataire : client. Transition -> completed.
 *
 * `breakdown` ajouté le 25 août (amoa/questions/REPONSES-2026-08-25.md §2) : le résumé de fin
 * est ce qu'un client relira en cas de litige, il doit être ce que le serveur a écrit — pas
 * seulement le montant total, pas ce que l'application aurait accumulé en route. Réutilise
 * `FareBreakdownSchema` de C-01 (`POST /quote`) : même détail décomposé, une seule définition
 * (D17) — le montant final de `POST /rides/{id}/complete` (L4-04) est celui de l'estimation
 * gelée à la création (L2-04), jamais recalculé, donc le même détail s'applique tel quel.
 */
export const RideCompletedPayloadSchema = z.object({
  rideId: RideIdSchema,
  // `null` -- jamais 0, jamais une valeur plausible -- quand la course s'est terminée sans
  // accumulation temps réel (L3-10). `measured` le dit ; le résumé de fin affiche alors « non
  // relevé » plutôt qu'un chiffre faux (D30, D43, J24 -- amoa/questions/L6-13.md).
  distanceMeters: z.number().int().nonnegative().nullable(),
  durationSeconds: z.number().int().nonnegative().nullable(),
  measured: z.boolean(),
  amount: MoneyAmountSchema,
  breakdown: FareBreakdownSchema,
});
export const RideCompletedMessageSchema = envelopeSchema('ride.completed', RideCompletedPayloadSchema);
export type RideCompletedMessage = z.infer<typeof RideCompletedMessageSchema>;

// --- Politique de reconnexion (réponse du serveur, client et chauffeur) -------------------

/**
 * Destinataire : client ou chauffeur, en réponse à session.resync. Resynchronisation complète,
 * jamais un différentiel (politique de reconnexion, docs/contracts/realtime-events.md).
 *
 * `activeProposal` (L7-04, 5 septembre -- `amoa/questions/L7-04.md`, Option A retenue) : la
 * proposition active du chauffeur, avec ses détails et sa **véritable échéance**, ou `null`
 * explicite s'il n'y en a pas. C'est la réponse à « application fermée, le chauffeur ouvre la
 * notification » : l'app n'a jamais reçu `proposal.new`, cette réponse lui apprend s'il reste une
 * course à prendre. L'absence se **dit** (`null`) plutôt que se déduire d'un silence -- l'app
 * n'attend pas un `proposal.new` qui pourrait ne jamais venir pour conclure qu'il n'y a rien
 * (l'inférence par le silence que D49 a supprimée). Toujours `null` pour un client (une
 * proposition ne vise qu'un chauffeur).
 *
 * `rideStateKnown` (L7-04, 6 septembre -- `amoa/questions/REPONSES-2026-09-06.md` §4) : `false`
 * quand Odoo était injoignable au moment de la resynchronisation. Odoo est seul juge de l'état
 * d'une course (D27) ; ne pas l'avoir joint ne veut **pas** dire « aucune course active ». Avant,
 * ce cas se traduisait par un silence (aucun `session.synced`), ce qui privait le chauffeur d'une
 * proposition pourtant connue localement (Redis). Désormais la réponse part quand même :
 * `activeProposal` porte ce qu'on sait, `rideStateKnown: false` dit ce qu'on ignore --
 * `activeRideId`/`activeRideState` sont alors `null` faute d'information, jamais parce qu'on a
 * confirmé l'absence. L'app ne doit rien conclure de l'état de course tant que ce drapeau est
 * `false` (elle garde son état courant), mais elle peut ouvrir la proposition portée.
 *
 * `driverOnline` (22 octobre) : la disponibilité que le service temps réel applique à ce
 * chauffeur à l'instant de la resynchronisation. Un chauffeur resté déconnecté au-delà de la
 * période de grâce est mis hors ligne par le serveur (`driver/availability.ts`) ; sans ce champ,
 * son application rouverte se croyait toujours en ligne, alors qu'il n'était plus dans le pool.
 * L'application s'aligne sur cette valeur. `null` pour un client (la disponibilité ne le concerne
 * pas) -- l'absence se dit, elle ne se déduit pas.
 */
/**
 * Ce que l'app Chauffeur doit savoir pour rouvrir sa course après une relance ou une reconnexion
 * (6 novembre, L3-11 « état complet ») -- jusque-là `session.synced` ne portait que l'état, et
 * l'app retombait sur l'accueil en pleine course. Mêmes champs que la proposition acceptée
 * (Odoo : `babana.ride._babana_driver_ride_details`), plus `arrivedAt`/`noShowGraceSeconds` pour
 * rouvrir l'attente « Sur place » là où elle en était.
 */
export const ActiveRideSnapshotSchema = z.object({
  origin: LatLngSchema,
  destination: LatLngSchema,
  amount: MoneyAmountSchema,
  distanceMeters: z.number().int().nonnegative(),
  thirdParty: z.boolean().optional(),
  clientPhoneNumber: z.string().nullable(),
  pickupNote: z.string().max(PICKUP_NOTE_MAX_LENGTH).nullable(),
  arrivedAt: IsoDateTimeSchema.nullable(),
  noShowGraceSeconds: z.number().int().positive(),
  /** Course directe (27 novembre) : le nom que le chauffeur a saisi ; `null` pour une course de
   * l'app, dont le chauffeur ne connaît jamais le nom du client (D80). Absent d'un Odoo antérieur. */
  directClientName: z.string().max(60).nullable().default(null),
});
export type ActiveRideSnapshot = z.infer<typeof ActiveRideSnapshotSchema>;

/** Un point de la course tel que le client l'a désigné : position et libellé (`null` si le
 * point a été posé sur la carte sans nom). */
export const ClientRidePointSchema = LatLngSchema.extend({ label: z.string().nullable() });

/**
 * Ce que le client suit de sa course après une relance de l'app (14 novembre) : ses deux points
 * et la carte du chauffeur affecté -- exactement les champs de `ride.assigned` (D41, D42 : la
 * même source, le cache des profils du service temps réel), sans le `rideId` déjà porté par
 * `activeRideId`.
 */
export const ClientActiveRideSnapshotSchema = z.object({
  origin: ClientRidePointSchema,
  destination: ClientRidePointSchema,
  driver: RideAssignedPayloadSchema.omit({ rideId: true }),
});
export type ClientActiveRideSnapshot = z.infer<typeof ClientActiveRideSnapshotSchema>;

/**
 * Ce que le client revoit de sa course encore sans chauffeur après une relance de l'app
 * (7 décembre) : de quoi rouvrir l'attente (Réessayer / Annuler) au lieu de l'accueil, où il ne
 * pouvait ni la voir ni l'annuler -- et où chaque nouvelle commande était refusée. Les arrêts dans
 * l'ordre, le montant annoncé, l'heure de commande. Strict : aucun chauffeur ici, il n'y en a pas.
 */
export const ClientPendingRideSnapshotSchema = z
  .object({
    origin: ClientRidePointSchema,
    destination: ClientRidePointSchema,
    stops: z.array(ClientRidePointSchema),
    amount: MoneyAmountSchema,
    requestedAt: IsoDateTimeSchema,
  })
  .strict();
export type ClientPendingRideSnapshot = z.infer<typeof ClientPendingRideSnapshotSchema>;

export const SessionSyncedPayloadSchema = z.object({
  activeRideId: RideIdSchema.nullable(),
  activeRideState: RideStateSchema.nullable(),
  /** Présent pour un chauffeur dont la course est `assigned` ou `in_progress`, absent sinon. */
  activeRide: ActiveRideSnapshotSchema.optional(),
  /** Présent pour un client dont la course est `assigned` ou `in_progress` (14 novembre : l'app
   * relancée rouvre le suivi au lieu de l'accueil), absent sinon. */
  clientRide: ClientActiveRideSnapshotSchema.optional(),
  /** Présent pour un client dont la course cherche encore un chauffeur (`requested`, `proposed`,
   * `rejected`) : l'app relancée rouvre l'attente (7 décembre). Absent sinon. */
  clientPendingRide: ClientPendingRideSnapshotSchema.optional(),
  activeProposal: ActiveProposalSchema.nullable(),
  rideStateKnown: z.boolean(),
  driverOnline: z.boolean().nullable(),
  serverTime: IsoDateTimeSchema,
});
export const SessionSyncedMessageSchema = envelopeSchema('session.synced', SessionSyncedPayloadSchema);
export type SessionSyncedMessage = z.infer<typeof SessionSyncedMessageSchema>;

/**
 * Destinataire : chauffeur (15 novembre, un appareil par chauffeur). Son compte vient de se
 * connecter sur un autre téléphone : cette connexion se ferme juste après
 * (`WS_CLOSE_SESSION_REPLACED`). L'app oublie sa session sans passer hors ligne -- le chauffeur
 * continue sur l'autre téléphone, course comprise.
 */
export const SessionReplacedPayloadSchema = z.object({});
export const SessionReplacedMessageSchema = envelopeSchema('session.replaced', SessionReplacedPayloadSchema);
export type SessionReplacedMessage = z.infer<typeof SessionReplacedMessageSchema>;

export const ServerToClientMessageSchema = z.discriminatedUnion('type', [
  ProposalNewMessageSchema,
  ProposalExpiredMessageSchema,
  ProposalAcceptedMessageSchema,
  RideCancelledMessageSchema,
  NearbyDriversMessageSchema,
  NearbySubscribeAckMessageSchema,
  RideTrackAckMessageSchema,
  RideProposedMessageSchema,
  RideAssignedMessageSchema,
  RideRejectedMessageSchema,
  RideUnmatchedMessageSchema,
  DriverPositionMessageSchema,
  RideRouteMessageSchema,
  DriverArrivedMessageSchema,
  ChatMessageMessageSchema,
  ChatUpdatedMessageSchema,
  ChatPeerTypingMessageSchema,
  RideStartedMessageSchema,
  RideCheckMessageSchema,
  RideStopAddedMessageSchema,
  RideCompletedMessageSchema,
  SessionSyncedMessageSchema,
  SessionReplacedMessageSchema,
]);
export type ServerToClientMessage = z.infer<typeof ServerToClientMessageSchema>;
