import { z } from 'zod';
import { LatLngSchema, MoneyAmountSchema, RideIdSchema, DriverIdSchema, IsoDateTimeSchema } from './common';
import { FareBreakdownSchema } from './quote';

/**
 * Cycle de vie de la course. Chaque endpoint correspond à une ou plusieurs transitions de
 * docs/contracts/ride-state-machine.md (C-03) — les préconditions et effets décrits là-bas
 * s'appliquent ici sans être redupliqués.
 */

export const RideStateSchema = z.enum([
  'requested',
  'proposed',
  'assigned',
  'in_progress',
  'completed',
  'settled',
  'rejected',
  'cancelled',
]);
export type RideState = z.infer<typeof RideStateSchema>;

export const RideSummarySchema = z.object({
  id: RideIdSchema,
  state: RideStateSchema,
  origin: LatLngSchema,
  destination: LatLngSchema,
  amount: MoneyAmountSchema,
  currency: z.literal('XAF'),
  createdAt: IsoDateTimeSchema,
  assignedDriverId: DriverIdSchema.nullable(),
});
export type RideSummary = z.infer<typeof RideSummarySchema>;

/**
 * POST /rides
 * Transition draft -> requested : création de la demande à partir d'une estimation.
 */
/**
 * Indication du client pour le chauffeur (« devant la pharmacie du rond-point ») : l'adresse
 * formelle n'existe presque pas à Douala, la navigation se fait par repères (CLAUDE.md). Texte
 * court, facultatif, affiché tel quel au chauffeur dès la proposition.
 */
export const PICKUP_NOTE_MAX_LENGTH = 140;
export const PickupNoteSchema = z.string().trim().min(1).max(PICKUP_NOTE_MAX_LENGTH);

/** Libellé du point désigné tel que l'app l'a affiché (« vers Carrefour Tiff ») -- repris dans
 * l'historique et sur la facture. Une étiquette d'affichage, jamais une adresse qui ferait foi :
 * ce sont les coordonnées de l'estimation qui comptent. */
export const PLACE_LABEL_MAX_LENGTH = 120;
export const PlaceLabelSchema = z.string().trim().min(1).max(PLACE_LABEL_MAX_LENGTH);

export const PassengerSchema = z.object({
  name: z.string().trim().min(1).max(60).regex(/^[^\p{C}\p{Zl}\p{Zp}]+$/u),
  phone: z.string().regex(/^\+237[6-9]\d{8}$/),
}).strict();

// Lecture après affectation seulement. Le réservant est toujours déduit de la session.
export const RidePassengerResponseSchema = PassengerSchema.extend({
  bookerPhone: PassengerSchema.shape.phone.nullable().optional(),
});

export const CreateRideRequestSchema = z.object({
  passenger: PassengerSchema.optional(),
  quoteId: z.string().uuid(),
  pickupNote: PickupNoteSchema.optional(),
  pickupLabel: PlaceLabelSchema.optional(),
  dropoffLabel: PlaceLabelSchema.optional(),
  /** Libellés des arrêts du devis, dans le même ordre (L6-21) -- montrés au chauffeur. */
  stopLabels: z.array(PlaceLabelSchema.nullable()).optional(),
});
export type CreateRideRequest = z.infer<typeof CreateRideRequestSchema>;

export const CreateRideResponseSchema = RideSummarySchema;
export type CreateRideResponse = z.infer<typeof CreateRideResponseSchema>;

export const CreateRideErrors = ['QUOTE_EXPIRED', 'QUOTE_NOT_FOUND', 'CLIENT_HAS_ACTIVE_RIDE'] as const;

export const createRideRequestExample: CreateRideRequest = {
  quoteId: '7c9e2a1b-3d4e-4f5a-9b8c-1d2e3f4a5b6c',
};

export const createRideResponseExample: CreateRideResponse = {
  id: '11111111-2222-4333-8444-555555555555',
  state: 'requested',
  origin: { latitude: 4.0511, longitude: 9.7679 },
  destination: { latitude: 4.0611, longitude: 9.7861 },
  amount: 1200,
  currency: 'XAF',
  createdAt: '2026-08-10T07:00:00+01:00',
  assignedDriverId: null,
};

/**
 * POST /rides/{id}/dispatch
 * La course part au chauffeur disponible le plus proche du point de prise en charge -- le serveur
 * choisit, jamais le client (le choix par le client, D10, est retiré : sélection automatique par
 * proximité, à vol d'oiseau, depuis le vivier temps réel). Transition requested -> proposed, ou
 * rejected -> proposed (« Réessayer » après « aucun chauffeur disponible », même course).
 *
 * Corps vide, et strict : un corps qui désignerait un chauffeur est refusé. Après un refus ou une
 * expiration, le serveur repropose de lui-même au suivant (paramètre babana.dispatch_max_attempts) ;
 * le client n'apprend la fin des tentatives que par `ride.unmatched`.
 */
export const DispatchRideRequestSchema = z.object({}).strict();
export type DispatchRideRequest = z.infer<typeof DispatchRideRequestSchema>;

/**
 * Deux issues réussies. **200** -- un chauffeur a reçu la proposition : `searching` faux,
 * `proposalExpiresAt` posé. **202** -- personne dans le premier cercle de recherche, mais un cercle
 * plus large sera essayé après un délai (réglages Odoo babana.dispatch_radius_step_meters,
 * babana.dispatch_widenings, babana.dispatch_widening_delay_seconds) : `searching` vrai,
 * `proposalExpiresAt` nul -- le client continue d'attendre, l'issue lui viendra par le temps réel
 * (`ride.assigned`, ou `ride.unmatched` une fois les cercles épuisés). `NO_DRIVER_AVAILABLE`
 * ne survient plus que s'il n'y a aucun cercle plus large à essayer.
 */
export const DispatchRideResponseSchema = RideSummarySchema.extend({
  proposalExpiresAt: IsoDateTimeSchema.nullable(),
  searching: z.boolean(),
});
export type DispatchRideResponse = z.infer<typeof DispatchRideResponseSchema>;

export const DispatchRideErrors = [
  'RIDE_NOT_FOUND',
  'RIDE_NOT_OWNED',
  'RIDE_INVALID_TRANSITION',
  'NO_DRIVER_AVAILABLE',
] as const;

export const dispatchRideRequestExample: DispatchRideRequest = {};

export const dispatchRideResponseExample: DispatchRideResponse = {
  ...createRideResponseExample,
  state: 'proposed',
  assignedDriverId: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b',
  proposalExpiresAt: '2026-08-10T07:00:30+01:00',
  searching: false,
};

/**
 * Acceptation et refus n'ont plus de route HTTP publique (D31,
 * amoa/questions/REPONSES-2026-08-18.md §3) : un seul chemin d'écriture, `proposal.accept` /
 * `proposal.reject` en temps réel (C-02), résolus atomiquement côté service temps réel puis
 * écrits dans Odoo par le canal interne (`/api/internal/rides/{id}/driver-accepted` /
 * `driver-rejected`, controllers/internal.py) -- jamais un second chemin qui ignorerait la
 * réservation atomique (même défaut de fond que D26). `RideSummary.state` passe directement de
 * `proposed` à `assigned` ou `rejected` du point de vue du client, porté par `ride.assigned` /
 * `ride.rejected` (C-02), jamais par une réponse HTTP à cet endpoint.
 */
const rideAcceptedExample: RideSummary = {
  ...createRideResponseExample,
  state: 'assigned',
  assignedDriverId: '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b',
};

/**
 * GET /rides/{id}/client-photo (13 décembre)
 * La photo du client pour le chauffeur affecté, de l'acceptation à la fin du trajet -- comme le
 * numéro du client (D42). URL signée à durée limitée (babana.client_photo_url_ttl_seconds),
 * `null` avant l'acceptation, après la course, ou si le client n'en a pas donné.
 */
export const RideClientPhotoResponseSchema = z
  .object({
    photoUrl: z.string().url().nullable(),
  })
  .strict();
export type RideClientPhotoResponse = z.infer<typeof RideClientPhotoResponseSchema>;

export const RideClientPhotoErrors = ['RIDE_NOT_FOUND', 'DRIVER_NOT_IN_PROPOSAL'] as const;

export const rideClientPhotoResponseExample: RideClientPhotoResponse = {
  photoUrl: 'https://storage.babana.cm/babana-documents/clients/42/profile_photo/3f2a.jpg?X-Amz-Expires=3600',
};

/**
 * POST /rides/{id}/start
 * Transition assigned -> in_progress. Appelé par le chauffeur.
 */
export const StartRideRequestSchema = z.object({});
export type StartRideRequest = z.infer<typeof StartRideRequestSchema>;

export const StartRideResponseSchema = RideSummarySchema;
export type StartRideResponse = z.infer<typeof StartRideResponseSchema>;

export const StartRideErrors = ['RIDE_NOT_FOUND', 'RIDE_INVALID_TRANSITION', 'DRIVER_NOT_IN_PROPOSAL'] as const;

export const startRideRequestExample: StartRideRequest = {};

export const startRideResponseExample: StartRideResponse = {
  ...rideAcceptedExample,
  state: 'in_progress',
};

/**
 * POST /rides/{id}/arrived -- « Sur place ». Le chauffeur affecté déclare être au point de prise en
 * charge : une écriture (l'heure d'arrivée, une seule fois), jamais une transition -- la course
 * reste `assigned`. La réponse porte l'heure d'arrivée d'Odoo et le délai de grâce avant
 * « client absent » : les deux apps comptent l'attente depuis cette même heure.
 */
export const DriverArrivedRequestSchema = z.object({});
export type DriverArrivedRequest = z.infer<typeof DriverArrivedRequestSchema>;

export const DriverArrivedResponseSchema = RideSummarySchema.extend({
  arrivedAt: IsoDateTimeSchema,
  noShowGraceSeconds: z.number().int().positive(),
});
export type DriverArrivedResponse = z.infer<typeof DriverArrivedResponseSchema>;

export const DriverArrivedErrors = ['RIDE_NOT_FOUND', 'RIDE_INVALID_TRANSITION', 'DRIVER_NOT_IN_PROPOSAL'] as const;

export const driverArrivedRequestExample: DriverArrivedRequest = {};

export const driverArrivedResponseExample: DriverArrivedResponse = {
  ...rideAcceptedExample,
  arrivedAt: '2026-08-10T07:09:00Z',
  noShowGraceSeconds: 300,
};

/**
 * POST /rides/{id}/complete
 * Transition in_progress -> completed.
 *
 * **La fin de course ne porte que la décision** (J24, amoa/questions/L6-13.md). L'app dit
 * « terminée », rien d'autre : le corps est vide. Le relevé du trajet -- distance parcourue,
 * durée, tracé -- est fourni par le service temps réel qui l'a accumulé pendant la course
 * (L3-10), jamais par l'app, qui n'a aucun moyen de le mesurer honnêtement. C'était déjà ce que
 * L4-04 disait ; `CompleteRideRequestSchema` le contredisait en exigeant `distanceMeters` /
 * `polyline` de l'app -- deux documents en désaccord sur qui possède la donnée.
 */
export const CompleteRideRequestSchema = z.object({});
export type CompleteRideRequest = z.infer<typeof CompleteRideRequestSchema>;

/**
 * `distanceMeters` / `durationSeconds` sont `null` -- jamais 0, jamais une valeur plausible --
 * quand la course s'est terminée sans accumulation temps réel disponible. `measured` le dit
 * explicitement : une absence assumée plutôt qu'un chiffre faux (D30, D43). Quand
 * `measured === false`, aucun tracé n'est enregistré côté serveur non plus, et l'écart de
 * distance de L4-04 n'est pas calculé.
 */
export const CompleteRideResponseSchema = RideSummarySchema.extend({
  distanceMeters: z.number().int().nonnegative().nullable(),
  durationSeconds: z.number().int().nonnegative().nullable(),
  measured: z
    .boolean()
    .describe(
      'true si le service temps réel a fourni un relevé de trajet accumulé (L3-10) ; false = ' +
        'course terminée sans accumulation, aucune distance ni tracé enregistrés (D30/D43)'
    ),
});
export type CompleteRideResponse = z.infer<typeof CompleteRideResponseSchema>;

export const CompleteRideErrors = ['RIDE_NOT_FOUND', 'RIDE_INVALID_TRANSITION', 'DRIVER_NOT_IN_PROPOSAL'] as const;

export const completeRideRequestExample: CompleteRideRequest = {};

export const completeRideResponseExample: CompleteRideResponse = {
  ...startRideResponseExample,
  state: 'completed',
  distanceMeters: 4350,
  durationSeconds: 820,
  measured: true,
};

/**
 * POST /rides/{id}/cancel
 * Transition requested|proposed|assigned|rejected -> cancelled.
 */
export const CancelRideRequestSchema = z.object({
  reason: z.string().min(1).max(280).optional(),
});
export type CancelRideRequest = z.infer<typeof CancelRideRequestSchema>;

export const CancelRideResponseSchema = RideSummarySchema;
export type CancelRideResponse = z.infer<typeof CancelRideResponseSchema>;

export const CancelRideErrors = ['RIDE_NOT_FOUND', 'RIDE_NOT_OWNED', 'RIDE_INVALID_TRANSITION', 'NO_SHOW_TOO_EARLY'] as const;

/**
 * Motif réservé d'une annulation par le chauffeur : « client absent ». Permis seulement une fois
 * le délai de grâce écoulé depuis « Sur place » (`POST /rides/{id}/arrived`) -- sinon
 * `NO_SHOW_TOO_EARLY`. Le serveur seul en juge (invariant 3).
 */
export const NO_SHOW_CANCEL_REASON = 'client_no_show';

export const cancelRideRequestExample: CancelRideRequest = {
  reason: 'Changement de plan',
};

export const cancelRideResponseExample: CancelRideResponse = {
  ...createRideResponseExample,
  state: 'cancelled',
};

/**
 * POST /rides/{id}/rate
 * N'est pas une transition d'état (la course reste settled) : une note ajoutée après coup.
 */
export const RateRideRequestSchema = z.object({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(500).optional(),
});
export type RateRideRequest = z.infer<typeof RateRideRequestSchema>;

export const RateRideResponseSchema = z.object({
  rideId: RideIdSchema,
  rating: z.number().int().min(1).max(5),
});
export type RateRideResponse = z.infer<typeof RateRideResponseSchema>;

export const RateRideErrors = ['RIDE_NOT_FOUND', 'RIDE_NOT_OWNED', 'RATING_NOT_ALLOWED', 'RATING_ALREADY_SUBMITTED'] as const;

export const rateRideRequestExample: RateRideRequest = {
  rating: 5,
  comment: 'Trajet rapide et sûr',
};

export const rateRideResponseExample: RateRideResponse = {
  rideId: '11111111-2222-4333-8444-555555555555',
  rating: 5,
};

/**
 * POST /rides/{id}/client-rating (2 novembre)
 * Le chauffeur note son client, sur une course terminée ou encaissée. À la différence de
 * `rateRide` (définitive), un second envoi remplace le premier : le chauffeur corrige sa note
 * depuis son historique. Le commentaire, comme pour `rateRide`, ne revient jamais.
 */
export const RateClientRequestSchema = RateRideRequestSchema;
export type RateClientRequest = z.infer<typeof RateClientRequestSchema>;

export const RateClientResponseSchema = RateRideResponseSchema;
export type RateClientResponse = z.infer<typeof RateClientResponseSchema>;

export const RateClientErrors = ['RIDE_NOT_FOUND', 'RIDE_NOT_OWNED', 'RATING_NOT_ALLOWED'] as const;

export const rateClientRequestExample: RateClientRequest = { rating: 4 };

export const rateClientResponseExample: RateClientResponse = {
  rideId: '11111111-2222-4333-8444-555555555555',
  rating: 4,
};

/**
 * GET /rides/{id}/outcome (15 novembre)
 * Où en est la course, relu par le client qui revient sur son suivi (app remise au premier plan,
 * connexion rétablie). `ride.completed` et `ride.cancelled` ne sont poussés qu'une fois : un
 * client en arrière-plan à ce moment-là restait sur « Course en cours ». Lecture seule.
 *
 * `completed` porte exactement ce que `ride.completed` aurait porté (même relevé, même détail
 * gelé) ; `cancelled`, ce que `ride.cancelled` aurait porté. `ongoing` : rien de terminal, le
 * suivi continue. Visible du seul client de la course.
 */
export const RideOutcomeResponseSchema = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('ongoing'), rideId: RideIdSchema, state: RideStateSchema }),
  z.object({
    outcome: z.literal('completed'),
    rideId: RideIdSchema,
    distanceMeters: z.number().int().nonnegative().nullable(),
    durationSeconds: z.number().int().nonnegative().nullable(),
    measured: z.boolean(),
    amount: MoneyAmountSchema,
    breakdown: FareBreakdownSchema,
  }),
  z.object({
    outcome: z.literal('cancelled'),
    rideId: RideIdSchema,
    cancelledBy: z.enum(['client', 'driver', 'supervisor']),
    reason: z.string().max(280).optional(),
  }),
]);
export type RideOutcomeResponse = z.infer<typeof RideOutcomeResponseSchema>;

export const RideOutcomeErrors = ['RIDE_NOT_FOUND'] as const;

export const rideOutcomeResponseExample: RideOutcomeResponse = {
  outcome: 'completed',
  rideId: '11111111-2222-4333-8444-555555555555',
  distanceMeters: 4200,
  durationSeconds: 840,
  measured: true,
  amount: 1200,
  breakdown: {
    baseFare: 300,
    approachFare: 100,
    distanceFare: 800,
    surgeAmount: 0,
    stopFare: 0,
    waitFare: 0,
    discountAmount: 0,
    floorAmount: 0,
    roundingAmount: 0,
    minimumFareApplied: false,
  },
};
