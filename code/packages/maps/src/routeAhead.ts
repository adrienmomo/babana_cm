import type { LatLng, MapMarker, MapRoute } from './types';

/**
 * Le tracé ne montre que ce qui reste à parcourir (3 décembre) : la portion que la moto a déjà
 * dépassée disparaît. Un affichage, jamais une donnée métier -- la distance facturée vient du
 * serveur (L3-10), pas de ce découpage.
 *
 * La moto est projetée sur le segment le plus proche du tracé ; il reste ce point, puis la suite.
 * Distances planes en degrés corrigés de la latitude : à l'échelle d'une course à Douala, l'écart
 * avec une géodésique ne se voit pas.
 */
export function routeAhead(points: LatLng[], position: LatLng): LatLng[] {
  if (points.length < 2) return points;
  const scale = Math.cos((position.latitude * Math.PI) / 180);
  let best = { distance: Infinity, index: 0, point: points[0] as LatLng };
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i] as LatLng;
    const to = points[i + 1] as LatLng;
    const dx = (to.longitude - from.longitude) * scale;
    const dy = to.latitude - from.latitude;
    const px = (position.longitude - from.longitude) * scale;
    const py = position.latitude - from.latitude;
    const length2 = dx * dx + dy * dy;
    const t = length2 === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / length2));
    const distance = (px - t * dx) ** 2 + (py - t * dy) ** 2;
    if (distance < best.distance) {
      best = {
        distance,
        index: i,
        point: { latitude: from.latitude + t * (to.latitude - from.latitude), longitude: from.longitude + t * (to.longitude - from.longitude) },
      };
    }
  }
  const rest = points.slice(best.index + 1);
  const last = rest[rest.length - 1];
  // Au bout du tracé, la projection est l'arrivée elle-même : pas deux fois le même point.
  if (rest.length === 1 && last && last.latitude === best.point.latitude && last.longitude === best.point.longitude) return rest;
  return [best.point, ...rest];
}

/** Identité d'un tracé, prise sur le tracé entier : elle ne change pas quand la moto avance. */
export function routeKeyOf(route: MapRoute | undefined): string | null {
  if (route?.key) return route.key;
  const points = route?.points ?? [];
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) return null;
  return `${points.length}:${first.latitude},${first.longitude}:${last.latitude},${last.longitude}`;
}

/**
 * Le tracé à dessiner : coupé derrière la moto quand il y en a exactement une sur la carte (suivi
 * de course côté client, course côté chauffeur), entier sinon. Sa clé reste celle du tracé entier,
 * pour qu'un fournisseur ne le recadre pas à chaque relevé.
 */
export function routeForDisplay(route: MapRoute | undefined, markers: MapMarker[]): MapRoute | undefined {
  if (!route) return undefined;
  const drivers = markers.filter((marker) => marker.kind === 'driver');
  const driver = drivers.length === 1 ? drivers[0] : undefined;
  if (!driver) return route;
  return { points: routeAhead(route.points, driver.position), key: routeKeyOf(route) ?? undefined };
}
