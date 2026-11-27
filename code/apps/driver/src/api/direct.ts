import type { http } from '@babana/contracts';
import { apiClient } from '../auth';

/**
 * Course directe (27 novembre) : le chauffeur saisit un client rencontré dans la rue. Seul endroit
 * de l'app qui sait quels endpoints servent ce parcours. Aucune règle ici (invariant 3) : le prix
 * vient du serveur, l'éligibilité aussi -- ces fonctions relaient la requête et rendent la réponse.
 *
 * Pas de file hors connexion : une course directe n'existe qu'au prix que le client a vu, calculé
 * par le serveur à l'instant (arbitrage du 27 novembre, en ligne uniquement).
 */
export async function fetchDirectQuote(body: http.DirectQuoteRequest): Promise<http.DirectQuoteResponse> {
  return (await apiClient.request('directQuote', { body })) as http.DirectQuoteResponse;
}

export async function createDirectRide(body: http.CreateDirectRideRequest): Promise<http.CreateDirectRideResponse> {
  return (await apiClient.request('createDirectRide', { body })) as http.CreateDirectRideResponse;
}
