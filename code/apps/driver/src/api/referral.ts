import type { http } from '@babana/contracts';
import { apiClient } from '../auth';

/**
 * Parrainage (28 novembre) : le code, le lien, le QR code et les filleuls du chauffeur. Seul endroit
 * de l'app qui sait quel endpoint sert cet écran. Aucune règle ici (invariant 3) : la prime, le
 * délai et l'état de chaque parrainage viennent du serveur.
 */
export async function fetchDriverReferral(): Promise<http.DriverReferralResponse> {
  return (await apiClient.request('driverReferral')) as http.DriverReferralResponse;
}
