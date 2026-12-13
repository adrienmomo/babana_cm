import { z } from 'zod';
import { IsoDateTimeSchema, LatLngSchema } from './common';
import { QuoteResponseSchema, quoteResponseExample } from './quote';
import { PlaceLabelSchema, RideSummarySchema } from './ride';

/**
 * Course directe (27 novembre, amoa/questions/COURSE-DIRECTE-2026-11-27.md) : le chauffeur
 * enregistre lui-même un client rencontré dans la rue, qui n'a pas l'application. Réservé au
 * chauffeur. Transition draft -> assigned (docs/contracts/ride-state-machine.md, 1 bis).
 */

/**
 * POST /drivers/me/direct/quote
 * L'estimation, calculée par le serveur comme `POST /quote` (invariant 3), depuis la position
 * actuelle du chauffeur -- sans prise en charge : il est déjà là (`approachFare` et
 * `approachDistanceMeters` à 0, `pickupEtaSeconds` à `null`). Arrêts possibles dès la saisie.
 */
export const DirectQuoteRequestSchema = z.object({
  origin: LatLngSchema,
  destination: LatLngSchema,
  stops: z.array(LatLngSchema).optional(),
});
export type DirectQuoteRequest = z.infer<typeof DirectQuoteRequestSchema>;

export const DirectQuoteResponseSchema = QuoteResponseSchema;
export type DirectQuoteResponse = z.infer<typeof DirectQuoteResponseSchema>;

export const DirectQuoteErrors = ['ROUTE_UNAVAILABLE', 'TOO_MANY_STOPS'] as const;

export const directQuoteRequestExample: DirectQuoteRequest = {
  origin: { latitude: 4.0511, longitude: 9.7679 },
  destination: { latitude: 4.0611, longitude: 9.7861 },
};

export const directQuoteResponseExample: DirectQuoteResponse = {
  ...quoteResponseExample,
  amount: 1200,
  breakdown: { ...quoteResponseExample.breakdown, approachFare: 0 },
  approachDistanceMeters: 0,
  pickupEtaSeconds: null,
};

/**
 * POST /drivers/me/direct/rides
 * La course, au nom du client tel que le chauffeur l'a saisi (ni téléphone, ni compte). Elle
 * revient au chauffeur qui la saisit, sans recherche, à l'état `assigned`, « Sur place » déjà posé.
 * Mêmes conditions que le passage en ligne (dont le plafond d'encaisse) ; le chauffeur hors ligne
 * passe en ligne.
 */
export const DIRECT_CLIENT_NAME_MAX_LENGTH = 60;
export const DirectClientNameSchema = z.string().trim().min(1).max(DIRECT_CLIENT_NAME_MAX_LENGTH);

export const CreateDirectRideRequestSchema = z.object({
  quoteId: z.string().uuid(),
  clientName: DirectClientNameSchema,
  pickupLabel: PlaceLabelSchema.optional(),
  dropoffLabel: PlaceLabelSchema.optional(),
  /** Libellés des arrêts de l'estimation, dans le même ordre. */
  stopLabels: z.array(PlaceLabelSchema.nullable()).optional(),
});
export type CreateDirectRideRequest = z.infer<typeof CreateDirectRideRequestSchema>;

export const CreateDirectRideResponseSchema = RideSummarySchema.extend({
  /** Distance de référence de la course (celle du tarif). */
  distanceMeters: z.number().int().nonnegative(),
  clientName: DirectClientNameSchema,
  /** « Sur place », posé à la création : le chauffeur est déjà avec son client. */
  arrivedAt: IsoDateTimeSchema,
  noShowGraceSeconds: z.number().int().positive(),
});
export type CreateDirectRideResponse = z.infer<typeof CreateDirectRideResponseSchema>;

export const CreateDirectRideErrors = [
  'QUOTE_EXPIRED',
  'QUOTE_NOT_FOUND',
  // Une proposition de l'app vient d'être réservée pour ce chauffeur, ou il est déjà en course.
  'DRIVER_HAS_ACTIVE_RIDE',
  'DRIVER_ALREADY_TAKEN',
  // Les refus du passage en ligne, mêmes codes que POST /drivers/me/availability.
  'DRIVER_NOT_APPROVED',
  'MOTORCYCLE_NOT_ASSIGNED',
  'INSURANCE_EXPIRED',
  'LICENSE_EXPIRED',
  'INSUFFICIENT_BALANCE',
  'SELFIE_REQUIRED',
  'PROFILE_PHOTO_REQUIRED',
] as const;

export const createDirectRideRequestExample: CreateDirectRideRequest = {
  quoteId: '7c9e2a1b-3d4e-4f5a-9b8c-1d2e3f4a5b6c',
  clientName: 'Paul',
  dropoffLabel: 'Carrefour Tiff',
};

export const createDirectRideResponseExample: CreateDirectRideResponse = {
  id: '11111111-2222-4333-8444-555555555555',
  state: 'assigned',
  origin: { latitude: 4.0511, longitude: 9.7679 },
  destination: { latitude: 4.0611, longitude: 9.7861 },
  amount: 1200,
  currency: 'XAF',
  createdAt: '2026-11-27T07:00:00Z',
  assignedDriverId: '99999999-8888-4777-8666-555555555555',
  distanceMeters: 4200,
  clientName: 'Paul',
  arrivedAt: '2026-11-27T07:00:00Z',
  noShowGraceSeconds: 300,
};
