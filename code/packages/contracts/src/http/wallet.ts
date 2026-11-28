import { z } from 'zod';
import { IsoDateTimeSchema, RideIdSchema } from './common';

/**
 * Solde prépayé du chauffeur (15 novembre). Rechargé en espèces à l'agence ; chaque course
 * terminée en débite la commission (`commissionRatePercent` du prix). Au-dessous de
 * `minimumBalance` inclus, le passage en ligne est refusé (`INSUFFICIENT_BALANCE`). L'app affiche,
 * elle ne calcule rien (invariant 3).
 */
/** `referral` : prime de parrainage (28 novembre), un crédit. `withdrawal` : retrait d'espèces à
 * l'agence (28 novembre), un débit, créé à la validation d'une demande du chauffeur. */
export const WalletMovementTypeSchema = z.enum(['topup', 'commission', 'adjustment', 'referral', 'withdrawal']);

export const WalletMovementSchema = z.object({
  type: WalletMovementTypeSchema,
  /** Positif : recharge ou prime ; négatif : commission. En FCFA. */
  amount: z.number().int(),
  at: IsoDateTimeSchema,
  rideId: RideIdSchema.nullable(),
  reference: z.string().nullable(),
});
export type WalletMovement = z.infer<typeof WalletMovementSchema>;

/**
 * Demande de recharge ou de retrait (28 novembre) : le chauffeur la fait depuis l'app, l'agence la
 * valide quand l'argent change de mains (le mouvement apparaît alors), ou la refuse avec un motif.
 */
export const WalletRequestTypeSchema = z.enum(['topup', 'withdrawal']);
export const WalletRequestStateSchema = z.enum(['pending', 'done', 'rejected']);
export const WalletRequestSchema = z.object({
  id: z.number().int(),
  type: WalletRequestTypeSchema,
  amount: z.number().int().positive(),
  state: WalletRequestStateSchema,
  at: IsoDateTimeSchema,
  rejectReason: z.string().nullable(),
});
export type WalletRequest = z.infer<typeof WalletRequestSchema>;

/** GET /drivers/me/wallet */
export const DriverWalletResponseSchema = z.object({
  balance: z.number().int(),
  minimumBalance: z.number().int(),
  commissionRatePercent: z.number().nonnegative(),
  /** Ce qui peut encore être demandé en retrait : le solde, moins les retraits en attente, sans
   * descendre sous le solde minimum (ni sous zéro). Calculé par le serveur. */
  availableForWithdrawal: z.number().int().nonnegative(),
  /** `balance - minimumBalance` : ce qui reste avant que le passage en ligne soit refusé. */
  marginBeforeBlock: z.number().int(),
  /** Passage en ligne refusé pour solde insuffisant (`INSUFFICIENT_BALANCE`). */
  blocked: z.boolean(),
  /** Les plus récents d'abord, au plus 20. */
  movements: z.array(WalletMovementSchema).max(20),
  /** Les plus récentes d'abord, au plus 10, quel que soit leur état. */
  requests: z.array(WalletRequestSchema).max(10),
});
export type DriverWalletResponse = z.infer<typeof DriverWalletResponseSchema>;
export const DriverWalletErrors = ['UNAUTHORIZED'] as const;

export const driverWalletResponseExample: DriverWalletResponse = {
  balance: 4930,
  minimumBalance: 0,
  commissionRatePercent: 10,
  availableForWithdrawal: 4930,
  marginBeforeBlock: 4930,
  blocked: false,
  movements: [
    { type: 'commission', amount: -70, at: '2026-11-15T10:12:00+00:00', rideId: '11111111-2222-4333-8444-555555555555', reference: null },
    { type: 'topup', amount: 5000, at: '2026-11-15T07:30:00+00:00', rideId: null, reference: 'R-0042' },
  ],
  requests: [{ id: 12, type: 'topup', amount: 5000, state: 'pending', at: '2026-11-28T08:00:00+00:00', rejectReason: null }],
};

/** POST /drivers/me/wallet/requests -- répond le solde à jour, demande comprise (201). */
export const CreateWalletRequestRequestSchema = z.object({
  type: WalletRequestTypeSchema,
  amount: z.number().int().positive(),
});
export type CreateWalletRequestRequest = z.infer<typeof CreateWalletRequestRequestSchema>;
export const CreateWalletRequestErrors = [
  'VALIDATION_ERROR',
  'UNAUTHORIZED',
  'WALLET_REQUEST_PENDING',
  'WALLET_INSUFFICIENT_FUNDS',
] as const;
export const createWalletRequestRequestExample: CreateWalletRequestRequest = { type: 'topup', amount: 5000 };
