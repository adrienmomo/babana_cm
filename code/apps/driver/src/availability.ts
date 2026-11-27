import { locationTracker } from './location';
import { realtimeClient } from './realtime';
import { askOverlayPermissionOnce } from './floatingBubble';

/**
 * Applique sur ce téléphone une disponibilité qu'Odoo vient d'accorder (L6-11) : le service temps
 * réel (`availability.set`, C-02 -- seul ce message fait exister le chauffeur côté vivier) et la
 * capture GPS (L6-05), au même instant. Jamais avant la réponse d'Odoo, jamais à sa place.
 *
 * Deux appelants : la bascule en ligne (`AvailabilityToggle`), et la course directe (27 novembre),
 * qui met en ligne un chauffeur hors ligne côté serveur -- l'app doit alors suivre.
 */
export function applyAvailability(online: boolean): void {
  realtimeClient.send('availability.set', { online });
  locationTracker.setOnline(online);
  // 15 novembre : l'icône flottante a besoin d'une autorisation, demandée une seule fois.
  if (online) askOverlayPermissionOnce();
}
