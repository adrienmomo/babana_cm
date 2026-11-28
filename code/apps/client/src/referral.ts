import type { http } from '@babana/contracts';
import { apiClient } from './auth';

/**
 * Parrainage (28 novembre) : le client indique le chauffeur qui l'a fait inscrire. Seul endroit de
 * l'app qui sait quels endpoints servent ce parcours. Aucune règle ici (invariant 3) : le serveur
 * dit si un code peut encore être saisi, et jusqu'à quand.
 */
export async function fetchClientReferral(): Promise<http.ClientReferralResponse> {
  return (await apiClient.request('clientReferral')) as http.ClientReferralResponse;
}

/** Rejouable : le même code une seconde fois rend la même réponse (réseau intermittent). */
export async function applyReferralCode(code: string): Promise<http.ClientReferralResponse> {
  return (await apiClient.request('applyReferralCode', { body: { code } })) as http.ClientReferralResponse;
}
