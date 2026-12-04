import { useEffect, useMemo, useRef, useState } from 'react';
import { bearingBetween } from './heading';
import { getRoutingUrl } from './routingConfig';
import type { LatLng, MapMarker, MapRoute } from './types';

/**
 * La moto sur la route, dans le sens de la route (4 décembre). Un relevé GPS brut tombe dans une
 * cour, sur un toit, et le cap déduit de deux relevés bruités pointait la moto vers une maison.
 * Ici, chaque moto est posée sur le tronçon de route le plus proche et tournée parallèlement à
 * lui -- dans celui des deux sens que son déplacement le long de la route désigne. Plus loin
 * qu'`roadSnapMeters` de toute route, la position brute est gardée : on ne ment pas sur un
 * chauffeur réellement hors route.
 *
 * Deux sources de route, dans cet ordre :
 * - le tracé affiché, quand il n'y a qu'une moto sur la carte (course en cours) : aucun appel ;
 * - sinon le service de routage (format OSRM) : un itinéraire court depuis la moto donne le
 *   tronçon sur lequel elle se trouve. Il est gardé, et les relevés suivants y sont projetés sans
 *   appel tant que la moto ne le quitte pas -- un appel tous les ~150 m, pas à chaque relevé.
 *
 * Un affichage, jamais une donnée métier : rien de ceci ne quitte l'appareil.
 */

/** Configuration (invariant 5) : posée par l'app, via `configureMapsProvider({ roadSnapMeters })`.
 * Absente : aucune accroche, les motos restent à leur position brute. */
let roadSnapMeters: number | undefined;

export function setRoadSnapMeters(meters: number | undefined): void {
  roadSnapMeters = typeof meters === 'number' && meters > 0 ? meters : undefined;
}

export function getRoadSnapMeters(): number | undefined {
  return roadSnapMeters;
}

/** Longueur du tronçon demandé au service de routage : la moto le parcourt avant d'en redemander un. */
export const ROAD_LOOKAHEAD_METERS = 150;
/** En deçà de ce déplacement le long de la route (bruit GPS, arrêt), le sens ne change pas. */
export const ROAD_MIN_MOVE_METERS = 5;
/** Après un échec (aucune route à portée, réseau coupé), un nouveau tronçon n'est demandé qu'une
 * fois la moto déplacée, ou passé ce délai : une moto garée hors route ne relance pas sans fin. */
export const ROAD_RETRY_COOLDOWN_MS = 30_000;
const REQUEST_TIMEOUT_MS = 8_000;
const METERS_PER_DEGREE = 111_320;

/** Distance plane en mètres -- à l'échelle d'une rue, l'écart avec une géodésique ne se voit pas. */
export function metersBetween(a: LatLng, b: LatLng): number {
  const scale = Math.cos((a.latitude * Math.PI) / 180);
  return Math.hypot((b.latitude - a.latitude) * METERS_PER_DEGREE, (b.longitude - a.longitude) * METERS_PER_DEGREE * scale);
}

export interface RoadProjection {
  point: LatLng;
  /** Cap du tronçon dans l'ordre du tracé (degrés, 0 = nord). */
  bearing: number;
  distanceMeters: number;
  /** La projection est sur le dernier point du tracé : la moto en est au bout, ou au-delà. */
  atEnd: boolean;
  /** Distance (m) dont la moto est derrière le premier point du tracé, 0 si elle n'y est pas. */
  behindStartMeters: number;
}

/** Projection de `position` sur le segment le plus proche de `points`. */
export function projectOnPolyline(points: readonly LatLng[], position: LatLng): RoadProjection | null {
  if (points.length < 2) return null;
  const scale = Math.cos((position.latitude * Math.PI) / 180);
  let best: { distance2: number; index: number; t: number; rawT: number; length: number } | null = null;
  for (let i = 0; i < points.length - 1; i += 1) {
    const from = points[i] as LatLng;
    const to = points[i + 1] as LatLng;
    const dx = (to.longitude - from.longitude) * scale;
    const dy = to.latitude - from.latitude;
    const length2 = dx * dx + dy * dy;
    if (length2 === 0) continue;
    const px = (position.longitude - from.longitude) * scale;
    const py = position.latitude - from.latitude;
    const rawT = (px * dx + py * dy) / length2;
    const t = Math.max(0, Math.min(1, rawT));
    const distance2 = (px - t * dx) ** 2 + (py - t * dy) ** 2;
    if (!best || distance2 < best.distance2) best = { distance2, index: i, t, rawT, length: Math.sqrt(length2) };
  }
  if (!best) return null;
  const from = points[best.index] as LatLng;
  const to = points[best.index + 1] as LatLng;
  const point = {
    latitude: from.latitude + best.t * (to.latitude - from.latitude),
    longitude: from.longitude + best.t * (to.longitude - from.longitude),
  };
  return {
    point,
    bearing: bearingBetween(from, to),
    distanceMeters: metersBetween(position, point),
    atEnd: best.index === points.length - 2 && best.t >= 1,
    behindStartMeters: best.index === 0 && best.rawT < 0 ? -best.rawT * best.length * METERS_PER_DEGREE : 0,
  };
}

/** Écart angulaire (0 à 180) entre deux caps. */
function angleBetween(a: number, b: number): number {
  const d = Math.abs((((a - b) % 360) + 360) % 360);
  return d > 180 ? 360 - d : d;
}

/** Le cap du tronçon, ou son opposé : celui des deux qui est le plus proche de `reference`. */
export function alignToRoad(roadBearing: number, reference: number): number {
  const reverse = (roadBearing + 180) % 360;
  return angleBetween(roadBearing, reference) <= angleBetween(reverse, reference) ? roadBearing : reverse;
}

/** Point à `meters` de `from` dans la direction `bearing`. */
function offset(from: LatLng, bearing: number, meters: number): LatLng {
  const rad = (bearing * Math.PI) / 180;
  const scale = Math.cos((from.latitude * Math.PI) / 180) || 1;
  return {
    latitude: from.latitude + (meters * Math.cos(rad)) / METERS_PER_DEGREE,
    longitude: from.longitude + (meters * Math.sin(rad)) / (METERS_PER_DEGREE * scale),
  };
}

/**
 * Tronçon de route sous `position` : un itinéraire court vers un point à `ROAD_LOOKAHEAD_METERS`
 * dans la direction `towards`. Son premier point est la position accrochée par le service, son
 * premier segment longe la route sur laquelle elle se trouve. `null` si aucune route n'est à moins
 * de `radiusMeters` (le service refuse alors d'accrocher), ou si le service est injoignable.
 */
export async function fetchRoadAt(position: LatLng, towards: number, radiusMeters: number): Promise<LatLng[] | null> {
  const base = getRoutingUrl();
  if (!base) return null;
  const target = offset(position, towards, ROAD_LOOKAHEAD_METERS);
  const coordinates = [position, target].map((p) => `${p.longitude},${p.latitude}`).join(';');
  const url =
    `${base}/route/v1/driving/${coordinates}` +
    `?overview=full&geometries=geojson&alternatives=false&steps=false&radiuses=${Math.round(radiusMeters)};unlimited`;
  try {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS) : null;
    let response: Response;
    try {
      response = await fetch(url, controller ? { signal: controller.signal } : undefined);
    } finally {
      if (timer) clearTimeout(timer);
    }
    if (!response.ok) return null;
    const body = (await response.json()) as {
      code?: string;
      routes?: Array<{ geometry?: { coordinates?: Array<[number, number]> } }>;
    };
    const coords = body.code === 'Ok' ? body.routes?.[0]?.geometry?.coordinates : undefined;
    if (!coords || coords.length < 2) return null;
    return coords.map(([longitude, latitude]) => ({ latitude, longitude }));
  } catch {
    return null;
  }
}

interface MarkerState {
  /** Dernière position (accrochée ou brute) où le sens a été décidé. */
  anchor: LatLng;
  bearing: number;
  /** Tronçon obtenu du service de routage, réutilisé tant que la moto reste dessus. */
  road: LatLng[] | null;
  pending: boolean;
  /** Dernier échec : où, et jusqu'à quand ne pas redemander sur place. */
  failed: { at: LatLng; until: number } | null;
}

/**
 * État d'accroche des motos d'une carte. `snap` est pur pour un même état d'entrée (rappelé sans
 * déplacement, il rend le même résultat) ; un tronçon reçu du service rappelle `onChange`, qui
 * fait recalculer la carte.
 */
export class RoadSnapper {
  private readonly states = new Map<string, MarkerState>();
  private disposed = false;

  constructor(
    private readonly onChange: () => void,
    private readonly now: () => number = Date.now,
    private readonly fetchRoad: typeof fetchRoadAt = fetchRoadAt
  ) {}

  dispose(): void {
    this.disposed = true;
  }

  snap(markers: readonly MapMarker[], route: MapRoute | undefined): MapMarker[] {
    const radius = getRoadSnapMeters();
    const drivers = markers.filter((marker) => marker.kind === 'driver');
    const seen = new Set(drivers.map((marker) => marker.id));
    for (const id of [...this.states.keys()]) if (!seen.has(id)) this.states.delete(id);
    // Le tracé affiché n'est la route d'une moto que s'il n'y en a qu'une (même règle que
    // `routeForDisplay`) : plusieurs motos proches ne suivent pas l'itinéraire d'une course.
    const routePoints = drivers.length === 1 && route && route.points.length >= 2 ? route.points : null;
    return markers.map((marker) => (marker.kind === 'driver' ? this.snapOne(marker, routePoints, radius) : marker));
  }

  private snapOne(marker: MapMarker, routePoints: readonly LatLng[] | null, radius: number | undefined): MapMarker {
    const state = this.states.get(marker.id);
    if (radius === undefined) return { ...marker, bearing: this.rawBearing(marker, state) };

    // 1. Le tracé de la course, sans appel.
    const onRoute = routePoints ? projectOnPolyline(routePoints, marker.position) : null;
    if (onRoute && onRoute.distanceMeters <= radius) return this.place(marker, onRoute.point, onRoute.bearing);

    // 2. Le tronçon déjà obtenu du service, tant que la moto ne l'a ni quitté ni dépassé.
    const onRoad = state?.road ? projectOnPolyline(state.road, marker.position) : null;
    const usable = onRoad && onRoad.distanceMeters <= radius;
    if (!usable || onRoad.atEnd || onRoad.behindStartMeters > ROAD_MIN_MOVE_METERS) this.requestRoad(marker, radius);
    if (usable) return this.place(marker, onRoad.point, onRoad.bearing);

    // 3. Hors route (ou tronçon pas encore reçu) : la position brute, le sens de son déplacement.
    return { ...marker, bearing: this.rawBearing(marker, this.states.get(marker.id)) };
  }

  /** Pose la moto sur la route : sens du tronçon, ou son opposé si elle avance à rebours. */
  private place(marker: MapMarker, point: LatLng, roadBearing: number): MapMarker {
    const state = this.states.get(marker.id);
    if (!state) {
      this.states.set(marker.id, { anchor: point, bearing: roadBearing, road: null, pending: false, failed: null });
      return { ...marker, position: point, bearing: roadBearing };
    }
    let reference = state.bearing;
    if (metersBetween(state.anchor, point) > ROAD_MIN_MOVE_METERS) {
      reference = bearingBetween(state.anchor, point);
      state.anchor = point;
    }
    state.bearing = alignToRoad(roadBearing, reference);
    return { ...marker, position: point, bearing: state.bearing };
  }

  /** Sans route : le cap du dernier déplacement significatif, comme avant l'accroche. */
  private rawBearing(marker: MapMarker, state: MarkerState | undefined): number {
    if (!state) {
      this.states.set(marker.id, { anchor: marker.position, bearing: 0, road: null, pending: false, failed: null });
      return 0;
    }
    if (metersBetween(state.anchor, marker.position) > ROAD_MIN_MOVE_METERS) {
      state.bearing = bearingBetween(state.anchor, marker.position);
      state.anchor = marker.position;
    }
    return state.bearing;
  }

  private requestRoad(marker: MapMarker, radius: number): void {
    let state = this.states.get(marker.id);
    if (!state) {
      state = { anchor: marker.position, bearing: 0, road: null, pending: false, failed: null };
      this.states.set(marker.id, state);
    }
    if (state.pending || !getRoutingUrl()) return;
    const failed = state.failed;
    if (failed && this.now() < failed.until && metersBetween(failed.at, marker.position) <= ROAD_MIN_MOVE_METERS) return;
    state.pending = true;
    const requested = state;
    // Vers où la moto se dirige : le tronçon s'étend devant elle, pas derrière.
    const at = marker.position;
    this.fetchRoad(at, state.bearing, radius).then((road) => {
      requested.pending = false;
      if (this.disposed || this.states.get(marker.id) !== requested) return;
      requested.failed = road ? null : { at, until: this.now() + ROAD_RETRY_COOLDOWN_MS };
      if (!road) return;
      requested.road = road;
      this.onChange();
    });
  }
}

/** Les repères de la carte, motos accrochées à la route. Recalculé quand un tronçon arrive. */
export function useRoadSnappedMarkers(markers: MapMarker[], route: MapRoute | undefined): MapMarker[] {
  const [version, setVersion] = useState(0);
  const snapper = useRef<RoadSnapper | null>(null);
  if (!snapper.current) snapper.current = new RoadSnapper(() => setVersion((v) => v + 1));
  useEffect(() => {
    const current = snapper.current;
    return () => current?.dispose();
  }, []);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `version` : un tronçon reçu change le résultat.
  return useMemo(() => (snapper.current as RoadSnapper).snap(markers, route), [markers, route, version]);
}
