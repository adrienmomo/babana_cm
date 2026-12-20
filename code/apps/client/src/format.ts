/**
 * Mise en forme partagée par les écrans du parcours de course (Quote, Waiting, Tracking,
 * RideSummary) -- un même montant, une même distance routée, un même ETA affichés de façon
 * identique partout, une seule fois écrits (même raisonnement que `components/driverFormatting.ts`
 * pour la fiche chauffeur).
 */
import { formatNumber } from '@babana/i18n';

export function formatMoney(amount: number): string {
  return `${formatNumber(amount)} FCFA`;
}

/** Distance routée (quote, résumé de fin), calculée par l'API de routage. */
export function formatDistance(distanceMeters: number): string {
  return `${(distanceMeters / 1000).toFixed(1)} km`;
}

/**
 * Distance à vol d'oiseau d'un lieu proposé (« Votre trajet », 10 décembre) -- un repère pour
 * départager deux résultats du même nom, pas la longueur du trajet : « ≈ » et un arrondi à 100 m
 * (puis à 100 m près en km) pour ne pas promettre une précision qu'elle n'a pas (L6-06, critère 5).
 */
export function formatApproxDistance(distanceMeters: number): string {
  if (distanceMeters < 950) return `≈ ${Math.max(100, Math.round(distanceMeters / 100) * 100)} m`;
  return `≈ ${(distanceMeters / 1000).toFixed(1)} km`;
}

/** Distance à vol d'oiseau entre deux points (haversine), en mètres -- pour l'affichage seulement. */
export function crowFliesMeters(
  from: { latitude: number; longitude: number },
  to: { latitude: number; longitude: number }
): number {
  const earthRadiusMeters = 6_371_000;
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = toRadians(to.latitude - from.latitude);
  const dLon = toRadians(to.longitude - from.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.latitude)) * Math.cos(toRadians(to.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function formatEta(etaSeconds: number): string {
  // La durée vient d'un modèle voiture corrigé côté serveur (É8, L10-03) par un facteur qui vaut
  // 1.0 aujourd'hui -- non calibré. "≈" et l'arrondi à la minute évitent d'afficher une précision
  // que ce chiffre n'a pas.
  return `≈ ${Math.max(1, Math.round(etaSeconds / 60))} min`;
}

function twoDigits(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** Date et heure d'une course (historique, facture), dans le fuseau du téléphone : « 29/10/2026 · 18:12 ». */
export function formatRideDate(iso: string): string {
  const date = new Date(iso);
  return `${twoDigits(date.getDate())}/${twoDigits(date.getMonth() + 1)}/${date.getFullYear()} · ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}
