import { z } from 'zod';
import { UserIdSchema } from './common';

/**
 * POST /auth/google
 * Échange d'un ID token Google contre un jeton applicatif (D4). Seul endpoint du contrat
 * qui n'exige pas d'en-tête Authorization.
 */
export const GoogleAuthRequestSchema = z.object({
  idToken: z.string().min(1),
  /**
   * Rôle du premier appel : décide, à la création du compte, s'il faut créer un
   * `babana.driver` ou rattacher un `res.partner` client (L1-01). Rien d'autre dans le jeton
   * Google ne porte cette information. Écart relevé et tranché : amoa/questions/L1-01.md.
   */
  role: z.enum(['client', 'driver']),
});
export type GoogleAuthRequest = z.infer<typeof GoogleAuthRequestSchema>;

/**
 * Objet utilisateur porté par une session ET par la réponse de `GET /me` (D35, 22 août) --
 * même schéma, une seule définition. Avant D35, ce schéma n'existait qu'inline dans
 * `AuthSessionSchema.user` ; l'absence d'un endpoit dédié au profil a produit le détournement
 * que D35 corrige (voir plus bas, `MeResponseSchema`).
 */
/**
 * Note reçue (2 novembre) : le chauffeur par ses clients (L4-09), le client par ses chauffeurs.
 * `average` à une décimale, `null` tant que `count` reste sous `babana.rating_min_count` --
 * « nouveau », jamais une note de zéro (L4-09, D10).
 */
export const RatingSummarySchema = z.object({
  average: z.number().min(1).max(5).nullable(),
  count: z.number().int().nonnegative(),
});
export type RatingSummary = z.infer<typeof RatingSummarySchema>;

/**
 * Priorité à l'affectation (19 novembre, amoa/questions/PRIORITE-2026-11-19.md) : ce qui décide
 * quel chauffeur reçoit une course quand aucun n'est tout près du client. Chaque valeur et chaque maximum
 * viennent du serveur -- l'app affiche, elle ne calcule ni ne connaît aucun barème (invariant 3).
 */
export const DriverPrioritySchema = z.object({
  total: z.number().int().nonnegative(),
  max: z.number().int().positive(),
  /** Points de course : perdus à chaque proposition expirée, regagnés à chaque course terminée. */
  ridePoints: z.number().int().nonnegative(),
  ridePointsMax: z.number().int().positive(),
  /** Bonus des premiers jours après l'approbation du dossier ; 0 une fois la période passée. */
  newDriverPoints: z.number().int().nonnegative(),
  newDriverPointsMax: z.number().int().nonnegative(),
  /** Fin du bonus « nouveau », `null` quand il ne s'applique pas (ou plus). */
  newDriverUntil: z.string().datetime().nullable(),
  starPoints: z.number().int().nonnegative(),
  starPointsMax: z.number().int().nonnegative(),
});
export type DriverPriority = z.infer<typeof DriverPrioritySchema>;

/**
 * Langue de l'utilisateur (I18N-EN, 20 décembre) : celle de ses écrans, de ses notifications et
 * de ses SMS. Gardée sur son profil, côté serveur, pour que les textes que le serveur compose
 * (notification push, SMS, motif d'un refus) soient dans sa langue ; le téléphone n'en garde
 * qu'une copie. Le français reste la langue par défaut.
 */
export const LanguageSchema = z.enum(['fr', 'en']);
export type Language = z.infer<typeof LanguageSchema>;

export const AuthenticatedUserSchema = z.object({
  id: UserIdSchema,
  role: z.enum(['client', 'driver']),
  displayName: z.string(),
  /**
   * Photo du profil (13 décembre), en URL signée à durée limitée : pour un chauffeur, la dernière
   * validée par l'agence (celle que voient ses clients) ; pour un client, celle qu'il a donnée
   * (POST /me/photo) ; à défaut, celle du compte Google, à la seule connexion Google.
   */
  photoUrl: z.string().url().nullable(),
  phoneVerified: z.boolean(),
  /** Note reçue, affichée sur l'écran de profil (2 novembre). */
  rating: RatingSummarySchema,
  /**
   * Statut de validation du dossier, présent seulement quand role vaut 'driver' (L1-01,
   * spécification : "pour un chauffeur, son statut de validation"). Absent du schéma
   * d'origine — champ manquant relevé en implémentant L1-01, voir amoa/questions/L1-01.md.
   * Un chauffeur non approuvé reçoit tout de même un jeton (critère d'acceptation 8) ; c'est
   * ce champ qui porte l'information, pas un rejet de l'authentification.
   */
  driverStatus: z.enum(['pending', 'approved', 'rejected', 'suspended']).optional(),
  /**
   * Motif de la décision négative sur le dossier — renseigné seulement quand `driverStatus`
   * vaut 'rejected' ou 'suspended', `null` sinon (même règle de non-omission que
   * `rejectionReason` d'un document, documents.ts). Sans lui, un chauffeur refusé redépose des
   * pièces qui seront refusées de nouveau sans savoir pourquoi : « en cours de validation »
   * n'est pas une information, « votre permis est illisible » en est une
   * (amoa/questions/REPONSES-2026-09-04.md §2). L7-03 porte la même donnée par notification ;
   * ici elle voyage dans la session pour que l'écran de suivi de dossier (L6-15) la dise dès
   * l'ouverture, sans attendre une notification qui a pu se perdre.
   */
  driverRejectionReason: z.string().nullable().optional(),
  /** Priorité à l'affectation -- présente seulement quand role vaut 'driver' (19 novembre). */
  driverPriority: DriverPrioritySchema.optional(),
  /**
   * Le client n'a pas encore donné son nom (11 décembre) : un compte créé par téléphone porte son
   * numéro pour nom. L'app ne montre alors que l'écran « Votre nom », à chaque ouverture, jusqu'à
   * `POST /me/name`. Décidé par le serveur (invariant 3) ; jamais vrai pour un chauffeur, dont le
   * nom vient du dossier. Absent (serveur antérieur) : faux.
   */
  nameRequired: z.boolean().optional(),
  /** Langue du profil (I18N-EN). Absente (serveur antérieur) : le téléphone garde la sienne. */
  language: LanguageSchema.optional(),
  /**
   * Suppression du compte demandée (20 décembre), ISO 8601 -- chauffeur seulement : sa demande
   * attend l'agence (une moto, un solde peuvent encore lui être rattachés). `null` sans demande ;
   * absent pour un client, dont le compte est supprimé tout de suite.
   */
  deletionRequestedAt: z.string().datetime().nullable().optional(),
});
export type AuthenticatedUser = z.infer<typeof AuthenticatedUserSchema>;

export const AuthSessionSchema = z.object({
  accessToken: z.string(),
  refreshToken: z.string(),
  expiresIn: z.number().int().positive().describe('secondes avant expiration de accessToken'),
  user: AuthenticatedUserSchema,
});
export type AuthSession = z.infer<typeof AuthSessionSchema>;

export const GoogleAuthResponseSchema = AuthSessionSchema;
export type GoogleAuthResponse = z.infer<typeof GoogleAuthResponseSchema>;

// DRIVER_NOT_APPROVED n'est jamais renvoyée par cet endpoint : un chauffeur non approuvé reçoit
// tout de même un jeton, avec un statut `pending` explicite (L1-01, critère d'acceptation 8) —
// ce sont les endpoints métier qui refusent ses actions, pas l'authentification. Retirée du
// catalogue de cet endpoint (contrat corrigé pendant l'implémentation de L1-01).
export const GoogleAuthErrors = ['INVALID_GOOGLE_TOKEN', 'ACCOUNT_IS_CLIENT'] as const;

export const googleAuthRequestExample: GoogleAuthRequest = {
  idToken: 'eyJhbGciOiJSUzI1NiIsImtpZCI6ImFiYzEyMyJ9.mock-signed-by-mock-google-identity',
  role: 'client',
};

export const googleAuthResponseExample: GoogleAuthResponse = {
  accessToken: 'app_at_9f1c2e3d4b5a',
  refreshToken: 'app_rt_1a2b3c4d5e6f',
  expiresIn: 3600,
  user: {
    id: '3f6a2b1c-4d5e-4f6a-8b9c-0d1e2f3a4b5c',
    role: 'client',
    displayName: 'Amina N.',
    photoUrl: 'https://lh3.googleusercontent.com/mock/amina.jpg',
    phoneVerified: false,
    rating: { average: null, count: 0 },
  },
};

/**
 * POST /auth/refresh
 * Renouvellement du jeton applicatif à partir du jeton de renouvellement.
 */
export const RefreshRequestSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshRequest = z.infer<typeof RefreshRequestSchema>;

export const RefreshResponseSchema = AuthSessionSchema;
export type RefreshResponse = z.infer<typeof RefreshResponseSchema>;

export const RefreshErrors = ['TOKEN_EXPIRED', 'TOKEN_REVOKED', 'UNAUTHORIZED'] as const;

export const refreshRequestExample: RefreshRequest = {
  refreshToken: 'app_rt_1a2b3c4d5e6f',
};

export const refreshResponseExample: RefreshResponse = googleAuthResponseExample;

/**
 * POST /auth/logout
 * Révocation du jeton de renouvellement fourni. L'accessToken en circulation reste valide
 * jusqu'à son expiration naturelle (courte, cf. expiresIn) — pas de liste de révocation
 * temps réel pour un jeton de si courte durée.
 */
export const LogoutRequestSchema = z.object({
  refreshToken: z.string().min(1),
});
export type LogoutRequest = z.infer<typeof LogoutRequestSchema>;

export const LogoutResponseSchema = z.object({
  revoked: z.literal(true),
});
export type LogoutResponse = z.infer<typeof LogoutResponseSchema>;

export const LogoutErrors = ['UNAUTHORIZED'] as const;

export const logoutRequestExample: LogoutRequest = {
  refreshToken: 'app_rt_1a2b3c4d5e6f',
};

export const logoutResponseExample: LogoutResponse = {
  revoked: true,
};

/**
 * GET /me
 * Profil de l'utilisateur courant (D35, 22 août). N'existait pas avant D35 : le profil figurait
 * dans la liste des « lectures secondaires » réservées au JSON-RPC natif d'Odoo, qui n'accepte
 * pas notre jeton applicatif -- l'app appelait `/auth/refresh` au démarrage faute d'alternative,
 * ce qui multipliait les occasions de perdre une famille de jetons (D36). Même schéma que
 * `AuthSessionSchema.user`, une seule définition (`AuthenticatedUserSchema` ci-dessus).
 */
export const MeResponseSchema = AuthenticatedUserSchema;
export type MeResponse = z.infer<typeof MeResponseSchema>;

// Rien au-delà des erreurs implicites (UNAUTHORIZED, TOKEN_EXPIRED) : une lecture de profil ne
// refuse jamais un chauffeur non approuvé, même raison que /auth/google (critère 8, L1-01).
export const MeErrors = [] as const;

export const meResponseExample: MeResponse = googleAuthResponseExample.user;

/**
 * POST /me/name (11 décembre)
 * Le client donne son nom -- demandé après la connexion par téléphone, tant que `nameRequired`.
 * Réponse : le profil à jour (même objet que GET /me), `nameRequired` faux.
 *
 * Le nom est coupé de ses espaces de bord, de 2 à 60 caractères, avec au moins une lettre (un
 * numéro de téléphone n'est pas un nom).
 */
export const SetMyNameRequestSchema = z.object({
  displayName: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/\p{L}/u, 'au moins une lettre'),
});
export type SetMyNameRequest = z.infer<typeof SetMyNameRequestSchema>;

export const SetMyNameResponseSchema = AuthenticatedUserSchema;
export type SetMyNameResponse = z.infer<typeof SetMyNameResponseSchema>;

// NAME_NOT_EDITABLE : un chauffeur -- son nom vient de son dossier, vérifié par l'agence.
export const SetMyNameErrors = ['NAME_NOT_EDITABLE'] as const;

export const setMyNameRequestExample: SetMyNameRequest = { displayName: 'Amina Ndjock' };

export const setMyNameResponseExample: SetMyNameResponse = {
  ...googleAuthResponseExample.user,
  displayName: 'Amina Ndjock',
  phoneVerified: true,
  nameRequired: false,
};

/**
 * POST /me/language (I18N-EN, 20 décembre)
 * L'utilisateur choisit sa langue (Paramètres > Langue), client comme chauffeur. Réponse : le
 * profil à jour (même objet que GET /me).
 */
export const SetMyLanguageRequestSchema = z.object({ language: LanguageSchema });
export type SetMyLanguageRequest = z.infer<typeof SetMyLanguageRequestSchema>;

export const SetMyLanguageResponseSchema = AuthenticatedUserSchema;
export type SetMyLanguageResponse = z.infer<typeof SetMyLanguageResponseSchema>;

export const SetMyLanguageErrors = [] as const;

export const setMyLanguageRequestExample: SetMyLanguageRequest = { language: 'en' };

export const setMyLanguageResponseExample: SetMyLanguageResponse = {
  ...googleAuthResponseExample.user,
  language: 'en',
};

/**
 * POST /me/photo (13 décembre)
 * Le client change sa photo de profil -- elle vaut tout de suite ; seuls lui et le chauffeur de
 * sa course la voient. Corps `multipart/form-data` : `file` (JPEG ou PNG) et `contentType`, le
 * type déclaré, revérifié par signature comme pour les pièces (L1-05). Réponse : le profil à
 * jour (même objet que GET /me).
 */
export const SetMyPhotoResponseSchema = AuthenticatedUserSchema;
export type SetMyPhotoResponse = z.infer<typeof SetMyPhotoResponseSchema>;

// PHOTO_NOT_EDITABLE : un chauffeur -- sa photo se dépose comme une pièce, validée par l'agence.
export const SetMyPhotoErrors = ['PHOTO_NOT_EDITABLE', 'DOCUMENT_TYPE_MISMATCH'] as const;

export const setMyPhotoResponseExample: SetMyPhotoResponse = {
  ...setMyNameResponseExample,
  photoUrl: 'https://storage.babana.cm/babana-documents/clients/42/profile_photo/3f2a.jpg?X-Amz-Expires=3600',
};

/**
 * POST /me/delete-account (20 décembre) -- exigée par Google Play pour tout compte créé dans l'app.
 * Sans corps. Client : le compte est anonymisé et archivé tout de suite (`status: 'deleted'`) ; sa
 * session ne vaut plus rien, l'app se déconnecte. Chauffeur : une demande, traitée par l'agence
 * (`status: 'requested'`, `requestedAt` -- la même date à chaque nouvel appel).
 *
 * Supprimés : profil, numéro, nom, photos et documents, selfies, jetons de notification, tracés GPS
 * détaillés. Gardés : courses et paiements, et ce qui touche un incident ouvert
 * (https://babana.dev/suppression-compte).
 */
export const DeleteMyAccountResponseSchema = z.object({
  status: z.enum(['deleted', 'requested']),
  requestedAt: z.string().datetime().nullable(),
});
export type DeleteMyAccountResponse = z.infer<typeof DeleteMyAccountResponseSchema>;

// ACCOUNT_HAS_ACTIVE_RIDE : une course en cours, ou qui attend un chauffeur.
export const DeleteMyAccountErrors = ['ACCOUNT_HAS_ACTIVE_RIDE'] as const;

export const deleteMyAccountResponseExample: DeleteMyAccountResponse = { status: 'deleted', requestedAt: null };
