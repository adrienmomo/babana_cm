import type { http } from '@babana/contracts';
import { apiClient } from '../auth';
import { offlineRunner } from '../offline';

/**
 * Enveloppe fine autour de `apiClient`/`offlineRunner` pour le domaine caisse (L5-07) -- le
 * premier module `api/` de cette app. Les écrans (`CashScreen.tsx`, `RemittanceScreen.tsx`)
 * n'appellent jamais `apiClient` ni `offlineRunner` directement : ce fichier est le seul endroit
 * qui sait quel endpoint sert quelle donnée, même raison que `auth.ts` est le seul endroit qui
 * construit `apiClient` lui-même.
 *
 * Aucune règle métier ici (invariant 3) -- ni calcul de solde, ni décision de blocage : les deux
 * fonctions ne font que relayer la requête et retourner ce qu'Odoo a répondu, tel quel.
 */

export async function fetchCashSummary(): Promise<http.DriverCashResponse> {
  return (await apiClient.request('driverCash')) as http.DriverCashResponse;
}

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

/**
 * `declareRemittance` est autorisée hors connexion (L6-16, spécification) : passe par
 * `offlineRunner`, jamais `apiClient` directement -- mise en file automatique sur un réseau
 * absent, rejouée à la reconnexion avec une clé d'idempotence stable posée par le gestionnaire
 * lui-même (plus besoin que l'écran en garde une). `onQueued` bascule l'affichage de l'écran
 * dès la mise en file, sans attendre un succès qui peut survenir bien plus tard.
 */
export async function declareRemittance(
  amount: number,
  onQueued?: () => void
): Promise<http.CreateRemittanceResponse> {
  return (await offlineRunner.attempt('createRemittance', {
    body: { amount },
    onQueued,
  })) as http.CreateRemittanceResponse;
}
