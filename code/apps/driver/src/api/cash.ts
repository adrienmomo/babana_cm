import type { http } from '@babana/contracts';
import { apiClient } from '../auth';

/**
 * Enveloppe fine autour de `apiClient` pour l'argent du chauffeur : son solde, ses demandes de
 * recharge et de retrait, son activité encaissée. Les écrans n'appellent jamais `apiClient`
 * directement : ce fichier est le seul endroit qui sait quel endpoint sert quelle donnée.
 * (29 novembre : le compte d'encaisse et les remises de caisse ont été retirés.)
 *
 * Aucune règle métier ici (invariant 3) -- ni calcul de solde, ni décision de blocage : ces
 * fonctions ne font que relayer la requête et retourner ce qu'Odoo a répondu, tel quel.
 */

/** Solde (15 novembre) : recharges à l'agence moins commissions et retraits, tel qu'Odoo le tient. */
export async function fetchWallet(): Promise<http.DriverWalletResponse> {
  return (await apiClient.request('driverWallet')) as http.DriverWalletResponse;
}

/**
 * Demande de recharge ou de retrait (28 novembre) : enregistrée en attente, l'agence la valide
 * quand l'argent change de mains. Répond le solde à jour, demande comprise. Jamais mise en file
 * hors connexion : le chauffeur doit savoir tout de suite si l'agence l'attend.
 */
export async function requestWalletOperation(
  type: http.CreateWalletRequestRequest['type'],
  amount: number
): Promise<http.DriverWalletResponse> {
  return (await apiClient.request('createWalletRequest', { body: { type, amount } })) as http.DriverWalletResponse;
}

/** Recette encaissée par jour, semaine et mois -- les trois vues en un seul appel. */
export async function fetchActivity(): Promise<http.DriverActivityResponse> {
  return (await apiClient.request('driverActivity')) as http.DriverActivityResponse;
}

/** Les courses réglées d'une période du graphique (« Ma caisse », 29 novembre) -- le serveur pose
 * les bornes de la période, l'app ne calcule aucune date. */
export async function fetchActivityRides(query: http.ActivityRidesQuery): Promise<http.DriverActivityRidesResponse> {
  return (await apiClient.request('driverActivityRides', { query })) as http.DriverActivityRidesResponse;
}
