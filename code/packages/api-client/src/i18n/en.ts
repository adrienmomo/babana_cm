import type { http, realtime } from '@babana/contracts';

/**
 * Traductions anglaises de @babana/api-client (I18N-EN). Rangées par code, comme les textes
 * français qu'elles traduisent (`USER_MESSAGES`, `QUICK_MESSAGE_LABELS`) : un code ajouté au
 * catalogue C-01 sans sa phrase anglaise ne compile pas, même filet que pour la française.
 */
export const EN_USER_MESSAGES = {
  VALIDATION_ERROR: 'Some information you entered is not valid. Check it and try again.',
  INTERNAL_ERROR: 'Something unexpected went wrong. Try again in a moment.',
  RATE_LIMITED: 'Too many attempts. Wait a moment before trying again.',

  INVALID_GOOGLE_TOKEN: 'Signing in with Google failed. Try again.',
  TOKEN_EXPIRED: 'Your session has expired. Sign in again.',
  TOKEN_REVOKED: 'Your session is no longer valid. Sign in again.',
  SESSION_REPLACED: 'Your account was signed in on another phone.',
  UNAUTHORIZED: 'You need to be signed in to continue.',
  DRIVER_NOT_APPROVED: 'Your driver application is being reviewed.',
  ACCOUNT_IS_CLIENT:
    'This number belongs to a Babana passenger account. To become a driver, sign up with another number.',

  MOTORCYCLE_NOT_ASSIGNED: 'No motorbike has been assigned to you yet. Contact support.',
  INSURANCE_EXPIRED: 'Your motorbike insurance has expired. Contact support.',
  LICENSE_EXPIRED: 'Your driving licence has expired. Contact support.',
  DRIVER_HAS_ACTIVE_RIDE: 'You cannot go offline during a ride.',

  PHONE_ALREADY_VERIFIED: 'This number is already verified.',
  PHONE_NOT_VERIFIED: 'You need to verify your phone number first.',
  OTP_INVALID: 'The code you entered is incorrect.',
  OTP_EXPIRED: 'This code has expired. Ask for a new one.',
  SMS_UNAVAILABLE: 'The SMS cannot be sent right now. Try again in a moment.',

  QUOTE_EXPIRED: 'This estimate has expired. Ask for a new one.',
  QUOTE_NOT_FOUND: 'This estimate is no longer available.',
  PROMO_CODE_INVALID: 'This promo code is not valid.',
  ROUTE_UNAVAILABLE: 'The route cannot be calculated right now. Try again.',
  STOP_NOT_FOUND: 'This stop no longer exists. Refresh the ride.',
  TOO_MANY_STOPS: 'Too many stops for a single ride.',

  RIDE_NOT_FOUND: 'This ride does not exist or is no longer available.',
  CLIENT_HAS_ACTIVE_RIDE: 'You already have a ride in progress. Cancel it before booking another one.',
  INVOICE_NOT_AVAILABLE: 'The invoice is only available once the ride is paid.',
  CLIENT_EMAIL_MISSING: 'No email address is linked to your account.',
  INVOICE_EMAIL_FAILED: 'Sending the invoice failed. Try again in a moment.',
  RIDE_INVALID_TRANSITION: 'This action is no longer possible for this ride.',
  NO_SHOW_TOO_EARLY: 'The passenger waiting time is not over yet.',
  RIDE_NOT_OWNED: 'This ride is not yours.',
  NO_DRIVER_AVAILABLE: 'No driver is available right now.',
  DRIVER_ALREADY_TAKEN: 'This driver has just been picked by someone else.',
  DRIVER_NOT_IN_PROPOSAL: 'This offer is no longer for you.',
  PROPOSAL_EXPIRED: 'The time to answer this offer is over.',
  RATING_ALREADY_SUBMITTED: 'You have already rated this ride.',
  RATING_NOT_ALLOWED: 'You can rate the ride as soon as the driver has confirmed the payment.',
  RIDE_NOT_ACTIVE: 'This action is only possible during a ride in progress.',

  SELFIE_REQUIRED: 'Take a selfie wearing your helmet to go online.',
  WALLET_REQUEST_PENDING: 'A request of this kind is already waiting. Visit the agency to complete it.',
  WALLET_INSUFFICIENT_FUNDS: 'This amount is more than your available funds.',
  INSUFFICIENT_BALANCE: 'Your balance is used up. Top it up at the agency to go online.',
  SETTLEMENT_AMOUNT_MISMATCH: 'The amount does not match what is expected.',

  LOCATION_REQUIRED: 'Your location is needed to continue.',

  DOCUMENT_NOT_FOUND: 'This document does not exist.',
  DOCUMENT_NOT_OWNED: 'This document is not yours.',
  DOCUMENT_TYPE_MISMATCH: 'The file sent does not match the expected type.',

  REFERRAL_CODE_UNKNOWN: 'This referral code does not exist. Check it with your driver.',
  REFERRAL_ALREADY_LINKED: 'Your account already has a referrer.',
  REFERRAL_WINDOW_CLOSED: 'A referral code can no longer be added to your account.',
  REFERRAL_NOT_ALLOWED: 'Referral is for passenger accounts only.',
  NAME_NOT_EDITABLE: "A driver's name is changed at the agency, not in the app.",
  PHOTO_NOT_EDITABLE: "A driver's photo is changed from their profile: the agency approves it.",
  PROFILE_PHOTO_REQUIRED: 'Add your profile photo to receive rides.',
  ACCOUNT_HAS_ACTIVE_RIDE: 'A ride is in progress: finish or cancel it before deleting your account.',
  NO_MOTORCYCLE_ASSIGNED: 'No motorbike is assigned to you. Contact the agency.',
  PLACES_LIMIT_REACHED: 'You have reached the maximum number of addresses. Delete one to add another.',
  PLACE_NOT_FOUND: 'This address no longer exists.',
  TRUSTED_CONTACTS_LIMIT_REACHED: 'You have reached the maximum number of contacts. Delete one to add another.',
  TRUSTED_CONTACT_NOT_FOUND: 'This contact no longer exists.',
  TRAINING_CARD_NOT_FOUND: 'This card is no longer available.',
} satisfies Record<http.ErrorCode, string>;

export const EN_GENERIC_MESSAGE = 'Something unexpected went wrong. Try again, or contact support if the problem continues.';

export const EN_QUICK_MESSAGE_LABELS = {
  driver_on_my_way: 'On my way',
  driver_outside: "I'm outside",
  driver_where_are_you: 'Where are you?',
  driver_in_traffic: "I'm stuck in traffic",
  client_coming: 'On my way',
  client_wait_please: 'Please wait for me',
  client_where_are_you: 'Where are you?',
  client_at_pickup: "I'm at the pickup point",
} satisfies Record<realtime.QuickMessageCode, string>;
