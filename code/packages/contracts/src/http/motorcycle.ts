import { z } from 'zod';
import { IsoDateTimeSchema } from './common';

/**
 * « Ma moto » (MY-BIKE, BIKE-REPORT, 20 décembre). La moto de la flotte affectée au chauffeur
 * (D6 : l'entreprise la possède) et les problèmes qu'il y signale.
 *
 * GET /drivers/me/motorcycle -- `motorcycle: null` sans moto affectée. `insuranceStatus` est décidé
 * par le serveur avec la fenêtre d'alerte du back-office (`babana.expiry_alert_window_days`) :
 * l'app ne compare aucune date (invariant 3). `reports` : les derniers signalements sur cette moto.
 */
export const MotorcycleReportKindSchema = z.enum(['breakdown', 'flat_tyre', 'accident', 'other']);
export type MotorcycleReportKind = z.infer<typeof MotorcycleReportKindSchema>;

export const MotorcycleReportSchema = z.object({
  id: z.number().int().positive(),
  kind: MotorcycleReportKindSchema,
  cannotRide: z.boolean(),
  status: z.enum(['open', 'in_progress', 'resolved']),
  createdAt: IsoDateTimeSchema,
});
export type MotorcycleReport = z.infer<typeof MotorcycleReportSchema>;

export const MyMotorcycleSchema = z.object({
  licensePlate: z.string().min(1),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  year: z.number().int().nullable(),
  vehicleClass: z.enum(['standard', 'premium']),
  state: z.enum(['available', 'assigned', 'maintenance', 'retired']),
  insurer: z.string().nullable(),
  /** `AAAA-MM-JJ`, `null` si l'agence ne l'a pas renseignée. */
  insuranceExpiresOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  insuranceStatus: z.enum(['valid', 'expiring', 'expired', 'unknown']),
});
export type MyMotorcycle = z.infer<typeof MyMotorcycleSchema>;

export const MyMotorcycleResponseSchema = z.object({
  motorcycle: MyMotorcycleSchema.nullable(),
  reports: z.array(MotorcycleReportSchema),
});
export type MyMotorcycleResponse = z.infer<typeof MyMotorcycleResponseSchema>;

export const MyMotorcycleErrors = [] as const;

export const myMotorcycleResponseExample: MyMotorcycleResponse = {
  motorcycle: {
    licensePlate: 'LT 4821 AC',
    brand: 'Haojue',
    model: 'HJ125-8',
    year: 2024,
    vehicleClass: 'standard',
    state: 'assigned',
    insurer: 'Activa Assurances',
    insuranceExpiresOn: '2027-03-31',
    insuranceStatus: 'valid',
  },
  reports: [{ id: 3, kind: 'flat_tyre', cannotRide: false, status: 'resolved', createdAt: '2026-12-12T07:40:00Z' }],
};

/**
 * POST /drivers/me/motorcycle/reports -- « Signaler un problème » sur la moto affectée. Le
 * gestionnaire de flotte le reçoit dans le back-office ; l'état de la moto ne change pas tout seul.
 * `cannotRide` marque l'urgence (l'app propose ensuite de passer hors ligne).
 */
export const ReportMotorcycleProblemRequestSchema = z.object({
  kind: MotorcycleReportKindSchema,
  note: z.string().trim().max(500).optional(),
  cannotRide: z.boolean(),
});
export type ReportMotorcycleProblemRequest = z.infer<typeof ReportMotorcycleProblemRequestSchema>;

export const ReportMotorcycleProblemResponseSchema = z.object({ report: MotorcycleReportSchema });
export type ReportMotorcycleProblemResponse = z.infer<typeof ReportMotorcycleProblemResponseSchema>;

// NO_MOTORCYCLE_ASSIGNED : aucune moto affectée au chauffeur -- rien à signaler.
export const ReportMotorcycleProblemErrors = ['NO_MOTORCYCLE_ASSIGNED'] as const;

export const reportMotorcycleProblemRequestExample: ReportMotorcycleProblemRequest = {
  kind: 'breakdown',
  note: 'Le moteur cale au ralenti.',
  cannotRide: true,
};

export const reportMotorcycleProblemResponseExample: ReportMotorcycleProblemResponse = {
  report: { id: 4, kind: 'breakdown', cannotRide: true, status: 'open', createdAt: '2026-12-20T08:12:00Z' },
};
