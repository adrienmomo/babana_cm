import { http } from '@babana/contracts';
import { t } from '@babana/i18n';
import { reportMetric } from '../metrics';

export class ApiError extends Error {
  constructor(
    public readonly code: http.ErrorCode,
    message: string,
    public readonly status: number,
    public readonly details?: unknown
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * Une phrase en français par code du catalogue C-01 -- la clé de sa traduction (I18N-EN,
 * `i18n/en.ts` ; `translateApiError` rend la phrase dans la langue courante) (L6-03, critère d'acceptation 4 ; D20 --
 * exigence non esthétique). Écrite une seule fois ici, pas dans chaque écran qui l'affiche :
 * quinze écrans qui traduisent chacun `DRIVER_ALREADY_TAKEN` à leur façon donnent quinze phrases
 * différentes. Compréhensible par quelqu'un qui n'a jamais utilisé d'application de transport --
 * ni jargon technique (« back-office », « idempotence »), ni code brut. Registre distinct
 * d'`ERROR_DESCRIPTION` (@babana/contracts) : celui-là documente le contrat pour un développeur,
 * celui-ci s'adresse à l'utilisateur final.
 *
 * `satisfies Record<http.ErrorCode, string>` : si le catalogue C-01 gagne un code, ce fichier ne
 * compile plus tant qu'il n'a pas sa phrase -- même discipline que les suites générées depuis des
 * données (CLAUDE.md, "un filet contre l'oubli, pas seulement contre l'erreur").
 */
export const USER_MESSAGES = {
  VALIDATION_ERROR: "Une information saisie n'est pas valide. Vérifiez et réessayez.",
  INTERNAL_ERROR: "Une erreur inattendue s'est produite. Réessayez dans un instant.",
  RATE_LIMITED: 'Trop de tentatives. Patientez un instant avant de réessayer.',

  INVALID_GOOGLE_TOKEN: 'La connexion avec Google a échoué. Réessayez.',
  TOKEN_EXPIRED: 'Votre session a expiré. Reconnectez-vous.',
  TOKEN_REVOKED: "Votre session n'est plus valide. Reconnectez-vous.",
  SESSION_REPLACED: 'Votre compte a été connecté sur un autre téléphone.',
  UNAUTHORIZED: 'Vous devez être connecté pour continuer.',
  DRIVER_NOT_APPROVED: 'Votre dossier chauffeur est en cours de validation.',
  ACCOUNT_IS_CLIENT:
    "Ce numéro est celui d'un compte client Babana. Pour devenir chauffeur, inscrivez-vous avec un autre numéro.",

  MOTORCYCLE_NOT_ASSIGNED: "Aucune moto ne vous a encore été attribuée. Contactez l'assistance.",
  INSURANCE_EXPIRED: "L'assurance de votre moto a expiré. Contactez l'assistance.",
  LICENSE_EXPIRED: 'Votre permis de conduire a expiré. Contactez l\'assistance.',
  DRIVER_HAS_ACTIVE_RIDE: 'Impossible de vous mettre hors ligne pendant une course.',

  PHONE_ALREADY_VERIFIED: 'Ce numéro est déjà vérifié.',
  PHONE_NOT_VERIFIED: "Vous devez d'abord vérifier votre numéro de téléphone.",
  OTP_INVALID: 'Le code saisi est incorrect.',
  OTP_EXPIRED: 'Ce code a expiré. Demandez-en un nouveau.',
  SMS_UNAVAILABLE: "Impossible d'envoyer le SMS pour le moment. Réessayez dans un instant.",

  QUOTE_EXPIRED: 'Cette estimation a expiré. Demandez-en une nouvelle.',
  QUOTE_NOT_FOUND: "Cette estimation n'est plus disponible.",
  PROMO_CODE_INVALID: "Ce code promotionnel n'est pas valide.",
  ROUTE_UNAVAILABLE: "Impossible de calculer l'itinéraire pour le moment. Réessayez.",
  STOP_NOT_FOUND: "Cet arrêt n'existe plus. Actualisez la course.",
  TOO_MANY_STOPS: "Trop d'arrêts pour une seule course.",

  RIDE_NOT_FOUND: "Cette course n'existe pas ou n'est plus disponible.",
  CLIENT_HAS_ACTIVE_RIDE: 'Vous avez déjà une course en cours. Annulez-la avant d\'en commander une autre.',
  INVOICE_NOT_AVAILABLE: "La facture n'est disponible qu'une fois la course payée.",
  CLIENT_EMAIL_MISSING: "Aucune adresse email n'est associée à votre compte.",
  INVOICE_EMAIL_FAILED: "L'envoi de la facture a échoué. Réessayez dans un instant.",
  RIDE_INVALID_TRANSITION: "Cette action n'est plus possible pour cette course.",
  NO_SHOW_TOO_EARLY: "Le délai d'attente du client n'est pas encore écoulé.",
  RIDE_NOT_OWNED: "Cette course ne vous appartient pas.",
  NO_DRIVER_AVAILABLE: "Aucun chauffeur n'est disponible pour le moment.",
  DRIVER_ALREADY_TAKEN: "Ce chauffeur vient d'être choisi par quelqu'un d'autre.",
  DRIVER_NOT_IN_PROPOSAL: 'Cette proposition ne vous concerne plus.',
  PROPOSAL_EXPIRED: 'Le délai pour répondre à cette proposition est dépassé.',
  RATING_ALREADY_SUBMITTED: 'Vous avez déjà noté cette course.',
  RATING_NOT_ALLOWED: 'Vous pourrez noter la course dès que le chauffeur aura confirmé le paiement.',
  RIDE_NOT_ACTIVE: "Cette action n'est possible que pendant une course en cours.",

  SELFIE_REQUIRED: 'Prenez un selfie avec votre casque pour passer en ligne.',
  WALLET_REQUEST_PENDING: "Une demande de ce type est déjà en attente. Passez à l'agence pour la finaliser.",
  WALLET_INSUFFICIENT_FUNDS: 'Ce montant dépasse vos fonds disponibles.',
  INSUFFICIENT_BALANCE: "Votre solde est épuisé. Rechargez-le à l'agence pour passer en ligne.",
  SETTLEMENT_AMOUNT_MISMATCH: "Le montant ne correspond pas à ce qui est attendu.",

  LOCATION_REQUIRED: 'Votre position est nécessaire pour continuer.',

  DOCUMENT_NOT_FOUND: "Ce document n'existe pas.",
  DOCUMENT_NOT_OWNED: "Ce document ne vous appartient pas.",
  DOCUMENT_TYPE_MISMATCH: "Le fichier envoyé ne correspond pas au type attendu.",

  REFERRAL_CODE_UNKNOWN: "Ce code de parrainage n'existe pas. Vérifiez-le auprès de votre chauffeur.",
  REFERRAL_ALREADY_LINKED: 'Votre compte a déjà un parrain.',
  REFERRAL_WINDOW_CLOSED: 'Le code de parrainage ne peut plus être ajouté à votre compte.',
  REFERRAL_NOT_ALLOWED: "Le parrainage est réservé aux comptes clients.",
  NAME_NOT_EDITABLE: "Le nom d'un chauffeur se change à l'agence, pas dans l'app.",
  PHOTO_NOT_EDITABLE: "La photo d'un chauffeur se change depuis son profil : l'agence la valide.",
  PROFILE_PHOTO_REQUIRED: 'Ajoutez votre photo de profil pour recevoir des courses.',
  ACCOUNT_HAS_ACTIVE_RIDE: 'Une course est en cours : terminez-la ou annulez-la avant de supprimer votre compte.',
  NO_MOTORCYCLE_ASSIGNED: "Aucune moto ne vous est affectée. Contactez l'agence.",
  PLACES_LIMIT_REACHED: "Vous avez atteint le nombre maximal d'adresses. Supprimez-en une pour en ajouter une autre.",
  PLACE_NOT_FOUND: 'Cette adresse n’existe plus.',
  TRUSTED_CONTACTS_LIMIT_REACHED: 'Vous avez atteint le nombre maximal de contacts. Supprimez-en un pour en ajouter un autre.',
  TRUSTED_CONTACT_NOT_FOUND: 'Ce contact n’existe plus.',
  TRAINING_CARD_NOT_FOUND: 'Cette fiche n’est plus disponible.',
} satisfies Record<http.ErrorCode, string>;

export const GENERIC_MESSAGE = "Une erreur inattendue s'est produite. Réessayez, ou contactez l'assistance si le problème persiste.";

/**
 * Traduit une `ApiError` en message affichable (critères 4 et 5). Un code absent du catalogue
 * C-01 -- normalement impossible côté serveur, mais une app plus ancienne qu'un serveur qui a
 * gagné un code n'est pas à exclure -- produit le message générique et une remontée technique,
 * jamais le code brut affiché à l'utilisateur.
 */
export function translateApiError(error: ApiError): string {
  const message = (USER_MESSAGES as Record<string, string | undefined>)[error.code];
  if (message) return t(message);
  reportMetric('api_client.unknown_error_code', { code: error.code });
  return t(GENERIC_MESSAGE);
}

/** La phrase d'un code, dans la langue courante (I18N-EN) -- pour un écran qui affiche un code
 * sans avoir reçu d'`ApiError` (une estimation expirée sur place, aucun chauffeur trouvé). */
export function userMessage(code: http.ErrorCode): string {
  return t(USER_MESSAGES[code]);
}
