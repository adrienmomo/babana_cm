import { reverseGeocode, type LatLng } from '@babana/maps';

/**
 * Libellé d'un point désigné sous le réticule (course directe, 27 novembre) -- même forme que
 * l'app Client (`apps/client/src/placeLabel.ts`) : le repère connu le plus proche, présenté comme
 * une approximation (« vers … »), ou les coordonnées si le géocodage ne répond pas. C'est le point
 * sur la carte qui fait foi, jamais ce texte.
 */
export async function labelFor(position: LatLng): Promise<string> {
  const label = await reverseGeocode(position).catch(() => null);
  const landmark = label?.split(',')[0]?.trim();
  return landmark ? `vers ${landmark}` : `${position.latitude.toFixed(4)}, ${position.longitude.toFixed(4)}`;
}
