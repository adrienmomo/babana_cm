import { z } from 'zod';
import { IsoDateTimeSchema, MoneyAmountSchema, RideIdSchema } from './common';

/**
 * POST /rides/{id}/settle
 * Transition completed -> settled. Encaissement espèces uniquement (D9, MVP).
 */
export const SettleRideRequestSchema = z.object({
  amountCollected: MoneyAmountSchema,
});
export type SettleRideRequest = z.infer<typeof SettleRideRequestSchema>;

/**
 * La réponse d'encaissement dit que la course est réglée, et pour quel montant. Depuis le
 * 29 novembre, il n'y a plus de compte d'encaisse ni de plafond (D8 retiré au profit du solde) :
 * la réponse ne porte plus de solde dû, de plafond ni de marge.
 */
export const SettleRideResponseSchema = z.object({
  rideId: RideIdSchema,
  state: z.literal('settled'),
  amountCollected: MoneyAmountSchema,
});
export type SettleRideResponse = z.infer<typeof SettleRideResponseSchema>;

export const SettleRideErrors = [
  'RIDE_NOT_FOUND',
  'RIDE_INVALID_TRANSITION',
  'DRIVER_NOT_IN_PROPOSAL',
  'SETTLEMENT_AMOUNT_MISMATCH',
] as const;

export const settleRideRequestExample: SettleRideRequest = {
  amountCollected: 1200,
};

export const settleRideResponseExample: SettleRideResponse = {
  rideId: '11111111-2222-4333-8444-555555555555',
  state: 'settled',
  amountCollected: 1200,
};

/**
 * GET /drivers/me/activity
 * Activité encaissée du chauffeur, en barres : les 7 derniers jours, les 7 dernières semaines
 * (du lundi au dimanche) et les 7 derniers mois, du plus ancien au plus récent -- la période en
 * cours en dernier, incomplète. Les trois vues dans une seule réponse : basculer de l'une à
 * l'autre ne coûte aucun appel réseau (forfait compté, réseau intermittent).
 *
 * **« Recette encaissée », jamais « revenus »** (É6) : un chauffeur salarié (D5) détient l'argent
 * de l'entreprise, il ne le gagne pas. Source : les courses réglées du chauffeur (montant final),
 * bornées dans le fuseau du compte (D45). La dernière barre « jour » est l'encaissé d'aujourd'hui
 * (accueil de l'app Chauffeur).
 */
export const ActivityBucketSchema = z.object({
  /** Premier jour de la période, AAAA-MM-JJ, en date locale. */
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  rides: z.number().int().nonnegative(),
  collected: MoneyAmountSchema,
});
export type ActivityBucket = z.infer<typeof ActivityBucketSchema>;

export const DriverActivityResponseSchema = z.object({
  day: z.array(ActivityBucketSchema),
  week: z.array(ActivityBucketSchema),
  month: z.array(ActivityBucketSchema),
});
export type DriverActivityResponse = z.infer<typeof DriverActivityResponseSchema>;

export const DriverActivityErrors = ['DRIVER_NOT_APPROVED'] as const;

export const driverActivityResponseExample: DriverActivityResponse = {
  day: [
    { start: '2026-10-20', rides: 6, collected: 7200 },
    { start: '2026-10-21', rides: 9, collected: 10800 },
    { start: '2026-10-22', rides: 0, collected: 0 },
    { start: '2026-10-23', rides: 7, collected: 8400 },
    { start: '2026-10-24', rides: 11, collected: 13500 },
    { start: '2026-10-25', rides: 4, collected: 4800 },
    { start: '2026-10-26', rides: 3, collected: 3600 },
  ],
  week: [
    { start: '2026-09-14', rides: 38, collected: 45600 },
    { start: '2026-09-21', rides: 42, collected: 50400 },
    { start: '2026-09-28', rides: 35, collected: 42000 },
    { start: '2026-10-05', rides: 44, collected: 52800 },
    { start: '2026-10-12', rides: 40, collected: 48000 },
    { start: '2026-10-19', rides: 37, collected: 44400 },
    { start: '2026-10-26', rides: 3, collected: 3600 },
  ],
  month: [
    { start: '2026-04-01', rides: 0, collected: 0 },
    { start: '2026-05-01', rides: 0, collected: 0 },
    { start: '2026-06-01', rides: 0, collected: 0 },
    { start: '2026-07-01', rides: 12, collected: 14400 },
    { start: '2026-08-01', rides: 151, collected: 181200 },
    { start: '2026-09-01', rides: 168, collected: 201600 },
    { start: '2026-10-01', rides: 160, collected: 192000 },
  ],
};

/**
 * GET /drivers/me/activity/rides?view=day|week|month&start=AAAA-MM-JJ (29 novembre) : les courses
 * réglées d'une période du graphique d'activité, affichées sous le graphique de « Ma caisse » à la
 * place de l'ancien « Solde à remettre ». `start` est le premier jour d'une barre, tel que
 * `GET /drivers/me/activity` le donne ; le serveur pose les bornes locales (D45) -- la liste et la
 * barre comptent exactement les mêmes courses. Les plus récentes d'abord, au plus 200
 * (`truncated` le dit au-delà).
 */
export const ActivityRidesQuerySchema = z.object({
  view: z.enum(['day', 'week', 'month']),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});
export type ActivityRidesQuery = z.infer<typeof ActivityRidesQuerySchema>;

export const ActivityRideSchema = z.object({
  id: RideIdSchema,
  reference: z.string(),
  settledAt: IsoDateTimeSchema,
  pickupLabel: z.string().nullable(),
  dropoffLabel: z.string().nullable(),
  amount: MoneyAmountSchema,
});
export type ActivityRide = z.infer<typeof ActivityRideSchema>;

export const DriverActivityRidesResponseSchema = z.object({
  rides: z.array(ActivityRideSchema),
  truncated: z.boolean(),
});
export type DriverActivityRidesResponse = z.infer<typeof DriverActivityRidesResponseSchema>;

export const DriverActivityRidesErrors = ['VALIDATION_ERROR', 'DRIVER_NOT_APPROVED'] as const;

export const activityRidesRequestExample: ActivityRidesQuery = { view: 'day', start: '2026-10-26' };

export const driverActivityRidesResponseExample: DriverActivityRidesResponse = {
  rides: [
    {
      id: '11111111-2222-4333-8444-555555555555',
      reference: 'C2026000214',
      settledAt: '2026-10-26T15:12:00+00:00',
      pickupLabel: 'Carrefour Ndokoti',
      dropoffLabel: 'Akwa',
      amount: 1200,
    },
  ],
  truncated: false,
};
