import { z } from 'zod';
import { IsoDateTimeSchema } from './common';

/**
 * Parrainage des clients par les chauffeurs (28 novembre, amoa/questions/PARRAINAGE-2026-11-28.md).
 * Le chauffeur donne son code (ou fait scanner son QR code, qui porte le lien) à un client qu'il
 * fait inscrire ; le client le rattache à son compte dans les jours qui suivent son inscription.
 * Quand ce client règle sa première course avec un autre chauffeur, le parrain reçoit une prime
 * sur son solde prépayé. Tout est décidé par le serveur (invariant 3) : les apps affichent.
 */

/** Six caractères, sans 0, O, 1, I ni L (le serveur accepte minuscules, espaces et tirets). */
export const ReferralCodeSchema = z.string().regex(/^[2-9A-HJKMNP-Z]{6}$/);

export const ReferralStateSchema = z.enum(['pending', 'rewarded', 'cancelled']);
export type ReferralState = z.infer<typeof ReferralStateSchema>;

export const DriverReferralEntrySchema = z.object({
  id: z.string(),
  /** Prénom du client s'il en a donné un, sinon son numéro masqué -- jamais le numéro entier. */
  clientLabel: z.string(),
  linkedAt: IsoDateTimeSchema,
  state: ReferralStateSchema,
  rewardedAt: IsoDateTimeSchema.nullable(),
  /** En FCFA, `null` tant que le parrainage n'a rien rapporté. */
  rewardAmount: z.number().int().nullable(),
});
export type DriverReferralEntry = z.infer<typeof DriverReferralEntrySchema>;

/** GET /drivers/me/referral */
export const DriverReferralResponseSchema = z.object({
  code: ReferralCodeSchema,
  /** Le lien que le QR code porte, à partager par SMS ou WhatsApp. */
  link: z.string().url(),
  /** Le QR code du lien, image PNG en base64, rendue par le serveur. */
  qrCodePng: z.string().min(1),
  /** La prime du moment, en FCFA ; 0 si le programme est en pause. */
  rewardAmount: z.number().int().nonnegative(),
  /** Jours laissés au client, après son inscription, pour saisir le code. */
  linkWindowDays: z.number().int().nonnegative(),
  summary: z.object({
    referredCount: z.number().int().nonnegative(),
    pendingCount: z.number().int().nonnegative(),
    rewardedCount: z.number().int().nonnegative(),
    earnedTotal: z.number().int().nonnegative(),
  }),
  /** Les plus récents d'abord, au plus 50. */
  referrals: z.array(DriverReferralEntrySchema).max(50),
});
export type DriverReferralResponse = z.infer<typeof DriverReferralResponseSchema>;
export const DriverReferralErrors = ['UNAUTHORIZED'] as const;

/** GET /clients/me/referral, et réponse de POST /clients/me/referral */
export const ClientReferralResponseSchema = z.object({
  /** Le chauffeur parrain, une fois le code rattaché. */
  sponsor: z.object({ firstName: z.string().nullable() }).nullable(),
  /** Le client peut-il encore saisir un code ? Faux une fois rattaché, passé le délai, ou après
   * sa première course réglée. */
  canEnterCode: z.boolean(),
  /** Jusqu'à quand, `null` quand il ne le peut pas. */
  enterCodeUntil: IsoDateTimeSchema.nullable(),
});
export type ClientReferralResponse = z.infer<typeof ClientReferralResponseSchema>;
export const ClientReferralErrors = ['REFERRAL_NOT_ALLOWED'] as const;

/** POST /clients/me/referral -- rejouable : le même code une seconde fois rend la même réponse. */
export const ApplyReferralCodeRequestSchema = z.object({
  code: z.string().min(1).max(32),
});
export type ApplyReferralCodeRequest = z.infer<typeof ApplyReferralCodeRequestSchema>;
export const ApplyReferralCodeErrors = [
  'REFERRAL_CODE_UNKNOWN',
  'REFERRAL_ALREADY_LINKED',
  'REFERRAL_WINDOW_CLOSED',
  'REFERRAL_NOT_ALLOWED',
] as const;

export const driverReferralResponseExample: DriverReferralResponse = {
  code: 'K7M2QX',
  link: 'https://babana.cm/r/K7M2QX',
  qrCodePng: 'iVBORw0KGgo=',
  rewardAmount: 500,
  linkWindowDays: 7,
  summary: { referredCount: 2, pendingCount: 1, rewardedCount: 1, earnedTotal: 500 },
  referrals: [
    {
      id: '12',
      clientLabel: '+237 6••••••78',
      linkedAt: '2026-11-28T09:00:00Z',
      state: 'rewarded',
      rewardedAt: '2026-11-28T11:30:00Z',
      rewardAmount: 500,
    },
    { id: '11', clientLabel: 'Aïcha', linkedAt: '2026-11-27T16:00:00Z', state: 'pending', rewardedAt: null, rewardAmount: null },
  ],
};

export const clientReferralResponseExample: ClientReferralResponse = {
  sponsor: null,
  canEnterCode: true,
  enterCodeUntil: '2026-12-05T09:00:00Z',
};

export const applyReferralCodeRequestExample: ApplyReferralCodeRequest = { code: 'k7m2qx' };

export const applyReferralCodeResponseExample: ClientReferralResponse = {
  sponsor: { firstName: 'Paul' },
  canEnterCode: false,
  enterCodeUntil: null,
};
