/**
 * Code de parrainage reçu par le lien du QR code (`https://<domaine>/r/<CODE>`). Le lien ouvre le
 * bundle web (D46) ; l'app native ne déclare pas encore de lien d'application (App Links) : sur
 * téléphone, le client saisit le code affiché sous le QR code. Voir `referralLink.web.ts`.
 */
export function pendingReferralCode(): string | null {
  return null;
}

export function clearPendingReferralCode(): void {}
