import { z } from 'zod';
import { IsoDateTimeSchema } from './common';

/**
 * POST /rides/{id}/reports (RIDE-REPORT, 20 décembre) -- « Signaler un problème » sur une course
 * passée, depuis « Mes courses ». Seuls son client et son chauffeur le peuvent (la course d'un
 * autre : RIDE_NOT_FOUND). Les problèmes dépendent du rôle : le client perd un objet, conteste un
 * prix, signale un comportement ou un détour ; le chauffeur trouve un objet, signale un client ou
 * un paiement non reçu. L'agence le traite dans le back-office (Signalements) ; la course n'est
 * pas modifiée.
 *
 * `no_helmet` (HELMET, 20 décembre) : le client dit, au départ de la course, ne pas avoir reçu de
 * casque. Une fois par course : le renvoyer rend le même signalement.
 */
export const ClientRideReportKindSchema = z.enum(['lost_item', 'price', 'driver_behaviour', 'route', 'no_helmet', 'other']);
export const DriverRideReportKindSchema = z.enum(['found_item', 'client_behaviour', 'payment', 'other']);
export const RideReportKindSchema = z.union([ClientRideReportKindSchema, DriverRideReportKindSchema]);
export type RideReportKind = z.infer<typeof RideReportKindSchema>;

export const ReportRideProblemRequestSchema = z.object({
  kind: RideReportKindSchema,
  note: z.string().trim().max(1000).optional(),
});
export type ReportRideProblemRequest = z.infer<typeof ReportRideProblemRequestSchema>;

export const ReportRideProblemResponseSchema = z.object({
  report: z.object({
    id: z.number().int().positive(),
    kind: RideReportKindSchema,
    status: z.enum(['open', 'in_progress', 'resolved']),
    createdAt: IsoDateTimeSchema,
  }),
});
export type ReportRideProblemResponse = z.infer<typeof ReportRideProblemResponseSchema>;

export const ReportRideProblemErrors = ['RIDE_NOT_FOUND'] as const;

export const reportRideProblemRequestExample: ReportRideProblemRequest = { kind: 'lost_item', note: 'Un sac noir sous le siège.' };
export const reportRideProblemResponseExample: ReportRideProblemResponse = {
  report: { id: 12, kind: 'lost_item', status: 'open', createdAt: '2026-12-20T09:20:00Z' },
};
