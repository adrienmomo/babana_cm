import { clearPlacesCache } from './placesCache';

/**
 * « Vider le cache de la carte » (Paramètres, 20 décembre) : les réponses de recherche de lieu
 * gardées en mémoire (`placesCache.ts`) et les tuiles gardées par chaque carte OpenStreetMap ouverte
 * (`providers/osm/tileCache.ts`, dans l'IndexedDB de sa WebView). Chaque carte OpenStreetMap montée
 * s'inscrit ici ; l'accueil des deux apps garde la sienne montée sous les autres écrans, c'est donc
 * par elle que le magasin de tuiles se vide. La carte Google tient son propre cache, hors de portée.
 */
type Listener = () => void;

const listeners = new Set<Listener>();

export function subscribeMapCacheClear(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function clearMapCache(): void {
  clearPlacesCache();
  listeners.forEach((listener) => listener());
}
