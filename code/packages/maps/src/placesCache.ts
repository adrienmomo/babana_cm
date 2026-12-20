/**
 * Cache de la recherche de lieu et du géocodage inverse (18 décembre), en mémoire, pour la durée de
 * vie de l'app. Une recherche retapée, un retour en arrière sur l'écran de trajet, le même point de
 * départ relu à chaque écran : autant d'appels qui ne repartent plus vers le fournisseur -- Photon,
 * service public sans engagement, ou Google, payant et plafonné (200 appels par jour sur le serveur
 * de dev). Indépendant du fournisseur : posé devant `activeMapProvider` (`places.ts`).
 *
 * Une demande en cours est partagée (deux frappes identiques, un appel) ; un échec n'est jamais
 * gardé. Au-delà du plafond, la réponse la moins récemment servie part. Durée et plafond : réglés
 * par l'app (`configureMapsProvider`, invariant 5) ; absents, rien n'est gardé.
 */
export interface PlacesCacheSettings {
  ttlMinutes: number;
  maxEntries: number;
}

interface Entry {
  value: Promise<unknown>;
  at: number;
}

let settings: PlacesCacheSettings | undefined;
const entries = new Map<string, Entry>();

/** Pose (ou retire) le réglage ; vide le cache, qui pouvait venir d'un autre fournisseur. */
export function setPlacesCache(next: PlacesCacheSettings | undefined): void {
  settings = next && next.ttlMinutes > 0 && next.maxEntries > 0 ? next : undefined;
  entries.clear();
}

/** « Vider le cache de la carte » (Paramètres, 20 décembre) : le réglage reste, les réponses partent. */
export function clearPlacesCache(): void {
  entries.clear();
}

export function cachedPlaceLookup<T>(key: string, lookup: () => Promise<T>): Promise<T> {
  if (!settings) return lookup();
  const now = Date.now();
  const found = entries.get(key);
  if (found && now - found.at < settings.ttlMinutes * 60_000) {
    // Servie : remise en dernière position, la moins récemment servie part d'abord.
    entries.delete(key);
    entries.set(key, found);
    return found.value as Promise<T>;
  }

  const value = lookup();
  const entry: Entry = { value, at: now };
  entries.delete(key);
  entries.set(key, entry);
  value.catch(() => {
    if (entries.get(key) === entry) entries.delete(key);
  });
  while (entries.size > settings.maxEntries) {
    const oldest = entries.keys().next().value as string;
    entries.delete(oldest);
  }
  return value;
}
