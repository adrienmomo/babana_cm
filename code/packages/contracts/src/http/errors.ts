import { z } from 'zod';

/**
 * Catalogue nommé des erreurs métier de l'API mobile <-> Odoo (C-01).
 * Indépendant du HTTP : le code est la clé stable, le statut HTTP n'est qu'une projection.
 * Aucun endpoint ne peut renvoyer un code absent de ce catalogue (critère d'acceptation 4).
 */
export const ErrorCode = z.enum([
  // Générique
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
  'RATE_LIMITED',

  // Authentification
  'INVALID_GOOGLE_TOKEN',
  'TOKEN_EXPIRED',
  'TOKEN_REVOKED',
  'SESSION_REPLACED',
  'UNAUTHORIZED',
  'DRIVER_NOT_APPROVED',
  // 18 décembre : connexion depuis l'app chauffeur avec le numéro (ou le compte Google) d'un
  // compte client -- refusée plutôt qu'une session client sans candidature dans Babana Pro.
  'ACCOUNT_IS_CLIENT',

  // Bascule en ligne / hors ligne (L3-04) -- chaque condition de refus a son propre code
  // (spécification, critère 1) : DRIVER_NOT_APPROVED (ci-dessus) complète cette liste. Le
  // plafond d'encaisse (CASH_LIMIT_REACHED) a été retiré le 29 novembre avec l'encaisse ;
  // le solde insuffisant (INSUFFICIENT_BALANCE) est désormais le seul refus d'argent.
  'MOTORCYCLE_NOT_ASSIGNED',
  'INSURANCE_EXPIRED',
  'LICENSE_EXPIRED',
  'DRIVER_HAS_ACTIVE_RIDE',

  // Rattachement du numéro de téléphone
  'PHONE_ALREADY_VERIFIED',
  'PHONE_NOT_VERIFIED',
  'OTP_INVALID',
  'OTP_EXPIRED',
  // La passerelle SMS n'a pas pu envoyer le code (compte refusé, crédit épuisé, panne).
  'SMS_UNAVAILABLE',

  // Estimation
  'QUOTE_EXPIRED',
  'QUOTE_NOT_FOUND',
  'PROMO_CODE_INVALID',
  // L2-05 : indisponibilité de l'API de routage -- jamais d'estimation dégradée silencieuse
  // (amoa/questions/L2-04.md).
  'ROUTE_UNAVAILABLE',
  // L2-08 : plus d'arrêts que babana.max_stops_per_ride.
  'TOO_MANY_STOPS',
  // L4-14 : arrêt inconnu de cette course.
  'STOP_NOT_FOUND',

  // Cycle de vie de la course
  'RIDE_NOT_FOUND',
  // Le client a déjà une course active (`requested` compris) : l'index
  // babana_ride_one_active_per_client (L4-01, critère 2 bis) refuse la seconde -- traduit le
  // 7 décembre, il remontait jusque-là en INTERNAL_ERROR.
  'CLIENT_HAS_ACTIVE_RIDE',
  'RIDE_INVALID_TRANSITION',
  // « Client absent » demandé avant la fin du délai de grâce compté depuis « Sur place ».
  'NO_SHOW_TOO_EARLY',
  'RIDE_NOT_OWNED',
  'NO_DRIVER_AVAILABLE',
  'DRIVER_ALREADY_TAKEN',
  'DRIVER_NOT_IN_PROPOSAL',
  'PROPOSAL_EXPIRED',
  'RATING_ALREADY_SUBMITTED',
  'RATING_NOT_ALLOWED',
  // Incident (L8-04) et partage de trajet (L8-03) : tous deux réservés à une course dont l'état
  // place effectivement le client et le chauffeur ensemble (assigned/in_progress) -- avant
  // l'affectation, personne n'est encore réuni ; après un état terminal, ce n'est plus "pendant".
  'RIDE_NOT_ACTIVE',
  // Historique et factures (L6-10) : facture d'une course non encaissée, client sans adresse
  // email, envoi tenté mais refusé (SMTP).
  'INVOICE_NOT_AVAILABLE',
  'CLIENT_EMAIL_MISSING',
  'INVOICE_EMAIL_FAILED',

  // Caisse
  'SETTLEMENT_AMOUNT_MISMATCH',
  // Selfie de contrôle et solde prépayé (15 novembre)
  'SELFIE_REQUIRED',
  'INSUFFICIENT_BALANCE',

  // Position et disponibilité
  'LOCATION_REQUIRED',

  // Documents chauffeur (L1-05)
  'DOCUMENT_NOT_FOUND',
  'DOCUMENT_NOT_OWNED',
  'DOCUMENT_TYPE_MISMATCH',

  // Parrainage (28 novembre)
  'REFERRAL_CODE_UNKNOWN',
  'REFERRAL_ALREADY_LINKED',
  'REFERRAL_WINDOW_CLOSED',
  'REFERRAL_NOT_ALLOWED',

  // Demandes de recharge et de retrait du solde (28 novembre)
  'WALLET_REQUEST_PENDING',
  'WALLET_INSUFFICIENT_FUNDS',

  // Nom du compte (11 décembre)
  'NAME_NOT_EDITABLE',

  // Photo de profil (13 décembre)
  'PHOTO_NOT_EDITABLE',
  'PROFILE_PHOTO_REQUIRED',

  // Suppression du compte (20 décembre)
  'ACCOUNT_HAS_ACTIVE_RIDE',

  // Ma moto (20 décembre)
  'NO_MOTORCYCLE_ASSIGNED',

  // Adresses enregistrées (20 décembre)
  'PLACES_LIMIT_REACHED',
  'PLACE_NOT_FOUND',
  'TRUSTED_CONTACTS_LIMIT_REACHED',
  'TRUSTED_CONTACT_NOT_FOUND',

  // « Se former » (21 décembre)
  'TRAINING_CARD_NOT_FOUND',
]);

export type ErrorCode = z.infer<typeof ErrorCode>;

/** Statut HTTP associé à chaque code — une seule projection possible par code. */
export const ERROR_HTTP_STATUS: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 400,
  INTERNAL_ERROR: 500,
  RATE_LIMITED: 429,

  INVALID_GOOGLE_TOKEN: 401,
  TOKEN_EXPIRED: 401,
  TOKEN_REVOKED: 401,
  SESSION_REPLACED: 401,
  UNAUTHORIZED: 401,
  DRIVER_NOT_APPROVED: 403,
  ACCOUNT_IS_CLIENT: 409,

  MOTORCYCLE_NOT_ASSIGNED: 403,
  INSURANCE_EXPIRED: 403,
  LICENSE_EXPIRED: 403,
  DRIVER_HAS_ACTIVE_RIDE: 409,

  PHONE_ALREADY_VERIFIED: 409,
  PHONE_NOT_VERIFIED: 403,
  OTP_INVALID: 400,
  OTP_EXPIRED: 410,
  SMS_UNAVAILABLE: 503,

  QUOTE_EXPIRED: 410,
  QUOTE_NOT_FOUND: 404,
  PROMO_CODE_INVALID: 400,
  ROUTE_UNAVAILABLE: 503,
  TOO_MANY_STOPS: 400,
  STOP_NOT_FOUND: 404,

  RIDE_NOT_FOUND: 404,
  CLIENT_HAS_ACTIVE_RIDE: 409,
  INVOICE_NOT_AVAILABLE: 409,
  CLIENT_EMAIL_MISSING: 409,
  INVOICE_EMAIL_FAILED: 502,
  RIDE_INVALID_TRANSITION: 409,
  NO_SHOW_TOO_EARLY: 409,
  RIDE_NOT_OWNED: 403,
  NO_DRIVER_AVAILABLE: 404,
  DRIVER_ALREADY_TAKEN: 409,
  DRIVER_NOT_IN_PROPOSAL: 403,
  PROPOSAL_EXPIRED: 410,
  RATING_ALREADY_SUBMITTED: 409,
  RATING_NOT_ALLOWED: 403,
  RIDE_NOT_ACTIVE: 409,

  SETTLEMENT_AMOUNT_MISMATCH: 400,
  SELFIE_REQUIRED: 403,
  INSUFFICIENT_BALANCE: 403,

  LOCATION_REQUIRED: 400,

  DOCUMENT_NOT_FOUND: 404,
  DOCUMENT_NOT_OWNED: 403,
  DOCUMENT_TYPE_MISMATCH: 400,

  REFERRAL_CODE_UNKNOWN: 404,
  REFERRAL_ALREADY_LINKED: 409,
  REFERRAL_WINDOW_CLOSED: 409,
  REFERRAL_NOT_ALLOWED: 403,

  WALLET_REQUEST_PENDING: 409,
  WALLET_INSUFFICIENT_FUNDS: 409,

  NAME_NOT_EDITABLE: 403,

  ACCOUNT_HAS_ACTIVE_RIDE: 409,
  NO_MOTORCYCLE_ASSIGNED: 409,
  PLACES_LIMIT_REACHED: 409,
  PLACE_NOT_FOUND: 404,
  TRUSTED_CONTACTS_LIMIT_REACHED: 409,
  TRUSTED_CONTACT_NOT_FOUND: 404,
  TRAINING_CARD_NOT_FOUND: 404,

  PHOTO_NOT_EDITABLE: 403,
  PROFILE_PHOTO_REQUIRED: 403,
};

/** Description courte, pour la documentation générée et les messages par défaut. */
export const ERROR_DESCRIPTION: Record<ErrorCode, string> = {
  VALIDATION_ERROR: "Le corps de la requête ne correspond pas au schéma attendu.",
  INTERNAL_ERROR: "Erreur inattendue côté serveur.",
  RATE_LIMITED: "Trop de requêtes ; réessayer après un délai.",

  INVALID_GOOGLE_TOKEN: "L'ID token Google est invalide, expiré, ou sa signature ne correspond à aucune clé publiée.",
  TOKEN_EXPIRED: "Le jeton applicatif a expiré ; utiliser /auth/refresh.",
  TOKEN_REVOKED: "Le jeton applicatif a été révoqué par /auth/logout.",
  SESSION_REPLACED:
    "Le compte chauffeur s'est connecté sur un autre téléphone : cette session-ci est fermée (un appareil par chauffeur, 15 novembre).",
  UNAUTHORIZED: "En-tête Authorization manquant ou malformé.",
  DRIVER_NOT_APPROVED: "Le compte chauffeur n'est pas encore validé par le back-office.",
  ACCOUNT_IS_CLIENT:
    "Connexion chauffeur (role=driver) d'un compte client existant : aucune session, aucune candidature. Un compte garde son rôle d'origine (18 décembre).",

  MOTORCYCLE_NOT_ASSIGNED: "Aucune moto n'est affectée à ce chauffeur.",
  INSURANCE_EXPIRED: "L'assurance de la moto affectée a expiré.",
  LICENSE_EXPIRED: "Le permis de conduire du chauffeur a expiré.",
  DRIVER_HAS_ACTIVE_RIDE: "Le chauffeur ne peut pas se mettre hors ligne pendant une course.",

  PHONE_ALREADY_VERIFIED: "Un numéro est déjà rattaché et vérifié pour ce compte ; un seul OTP dans la vie du compte (01-architecture.md §5).",
  PHONE_NOT_VERIFIED: "Cette action nécessite un numéro de téléphone vérifié.",
  OTP_INVALID: "Le code OTP fourni ne correspond pas à celui envoyé.",
  OTP_EXPIRED: "Le code OTP a expiré, été annulé (trop d'essais, nouvelle demande) ou est inconnu ; relancer /auth/otp/request.",
  SMS_UNAVAILABLE: "La passerelle SMS n'a pas pu envoyer le code ; réessayer plus tard.",

  QUOTE_EXPIRED: "L'estimation a dépassé sa date d'expiration ; en redemander une.",
  QUOTE_NOT_FOUND: "Aucune estimation active pour cet identifiant.",
  PROMO_CODE_INVALID: "Le code promotionnel est inconnu, expiré, ou déjà épuisé.",
  ROUTE_UNAVAILABLE: "L'API de routage est indisponible ; réessayer plus tard (aucune estimation dégradée n'est produite).",
  STOP_NOT_FOUND: "Arrêt inconnu pour cette course.",
  TOO_MANY_STOPS: "Plus d'arrêts que le maximum autorisé par course (babana.max_stops_per_ride).",

  RIDE_NOT_FOUND: "Aucune course pour cet identifiant.",
  CLIENT_HAS_ACTIVE_RIDE: "Le client a une course acceptée par un chauffeur ou commencée ; la terminer ou l'annuler avant d'en commander une autre. Une course sans chauffeur (recherche, proposition, refus) ne bloque pas : la nouvelle commande l'annule.",
  INVOICE_NOT_AVAILABLE: "Cette course n'a pas de facture : seule une course encaissée en a une.",
  CLIENT_EMAIL_MISSING: "Aucune adresse email n'est connue pour ce client.",
  INVOICE_EMAIL_FAILED: "L'envoi de la facture par email a été tenté mais a échoué ; réessayer plus tard.",
  RIDE_INVALID_TRANSITION: "La transition demandée n'est pas permise depuis l'état courant de la course (voir docs/contracts/ride-state-machine.md).",
  NO_SHOW_TOO_EARLY: "« Client absent » n'est permis qu'une fois le délai de grâce écoulé depuis « Sur place » (paramètre babana.no_show_grace_seconds).",
  RIDE_NOT_OWNED: "Cette course n'appartient pas à l'appelant.",
  NO_DRIVER_AVAILABLE: "Aucun chauffeur disponible dans le rayon de recherche (babana.dispatch_radius_meters), ou tous ceux du tour en cours ont déjà été sollicités.",
  DRIVER_ALREADY_TAKEN: "Le chauffeur vient d'être réservé par un autre client (réservation atomique, L3-06).",
  DRIVER_NOT_IN_PROPOSAL: "Le chauffeur qui répond n'est pas celui de la proposition active de cette course.",
  PROPOSAL_EXPIRED: "Le délai d'acceptation de la proposition est dépassé.",
  RATING_ALREADY_SUBMITTED: "Cette course a déjà été notée.",
  RATING_NOT_ALLOWED: "Une course ne peut être notée qu'une fois encaissée (settled).",
  RIDE_NOT_ACTIVE: "Cette action n'est possible que pendant une course affectée ou en cours.",

  SELFIE_REQUIRED: "Un selfie de contrôle est à prendre avant de passer en ligne (15 novembre).",
  INSUFFICIENT_BALANCE: "Le solde prépayé du chauffeur est épuisé : recharge en espèces à l'agence (15 novembre).",
  SETTLEMENT_AMOUNT_MISMATCH: "Le montant déclaré ne correspond pas au montant dû.",

  LOCATION_REQUIRED: "Une position (latitude, longitude) est requise pour cette requête.",

  DOCUMENT_NOT_FOUND: "Aucun document chauffeur pour cet identifiant.",
  DOCUMENT_NOT_OWNED: "Ce document n'appartient pas à l'appelant, et l'appelant n'est pas gestionnaire.",
  DOCUMENT_TYPE_MISMATCH: "Le type MIME réel du fichier ne correspond pas au type déclaré.",

  REFERRAL_CODE_UNKNOWN: "Aucun chauffeur en activité n'a ce code de parrainage.",
  REFERRAL_ALREADY_LINKED: "Ce compte client a déjà un parrain ; il n'en a qu'un.",
  REFERRAL_WINDOW_CLOSED:
    "Le code ne peut plus être ajouté : le délai après l'inscription (babana.referral_link_window_days) est passé, ou le client a déjà réglé une course.",
  REFERRAL_NOT_ALLOWED: "Un compte chauffeur n'a pas de parrain.",

  WALLET_REQUEST_PENDING: "Une demande du même type (recharge ou retrait) attend déjà d'être traitée à l'agence.",
  WALLET_INSUFFICIENT_FUNDS: 'Le montant demandé en retrait dépasse les fonds disponibles (availableForWithdrawal).',

  NAME_NOT_EDITABLE: "Le nom d'un chauffeur vient de son dossier ; il ne se change pas depuis l'app.",

  ACCOUNT_HAS_ACTIVE_RIDE:
    "Une course est en cours (ou attend un chauffeur) : la terminer ou l'annuler avant de supprimer le compte.",
  NO_MOTORCYCLE_ASSIGNED: "Aucune moto n'est affectée au chauffeur : il n'y a rien à signaler.",
  PLACES_LIMIT_REACHED: "Le client a déjà autant d'adresses nommées que le permet babana.client_places_max.",
  PLACE_NOT_FOUND: "Aucune adresse enregistrée du client pour cet identifiant.",
  TRUSTED_CONTACTS_LIMIT_REACHED: "Le client a déjà autant de contacts de confiance que le permet babana.trusted_contacts_max.",
  TRUSTED_CONTACT_NOT_FOUND: "Aucun contact de confiance du client pour cet identifiant.",
  TRAINING_CARD_NOT_FOUND: "Aucune fiche de formation active pour cet identifiant (inconnue, ou archivée par l'agence).",

  PHOTO_NOT_EDITABLE:
    "La photo d'un chauffeur se dépose comme une pièce (POST /driver/documents, profile_photo) : l'agence la valide avant que ses clients ne la voient.",
  PROFILE_PHOTO_REQUIRED:
    "Pas de course sans photo de profil validée : le client voit celle de son chauffeur pendant la course (13 décembre). Le message dit si elle manque ou attend sa validation.",
};

/** Enveloppe d'erreur commune à toutes les réponses non-2xx de l'API. */
export const ApiErrorSchema = z.object({
  error: z.object({
    code: ErrorCode,
    message: z.string(),
    details: z.unknown().optional(),
  }),
});

export type ApiError = z.infer<typeof ApiErrorSchema>;
