/**
 * Accroche des motos à la route (4 décembre) : posées sur le tronçon le plus proche, tournées
 * parallèlement à lui dans le sens de leur déplacement -- position brute au-delà du rayon.
 * `fetch` est mocké : aucun appel réseau réel.
 */
import { configureMapsProvider } from '../src/configure';
import { _resetRoutingUrlForTests } from '../src/routingConfig';
import {
  RoadSnapper,
  ROAD_RETRY_COOLDOWN_MS,
  alignToRoad,
  fetchRoadAt,
  metersBetween,
  projectOnPolyline,
  setRoadSnapMeters,
} from '../src/roadSnap';
import type { LatLng, MapMarker } from '../src/types';

const ORIGIN = { latitude: 4.05, longitude: 9.7 };
const M_LAT = 1 / 111_320;
const M_LNG = 1 / (111_320 * Math.cos((ORIGIN.latitude * Math.PI) / 180));
/** Point à `north` m au nord et `east` m à l'est de l'origine. */
const at = (north: number, east: number): LatLng => ({ latitude: ORIGIN.latitude + north * M_LAT, longitude: ORIGIN.longitude + east * M_LNG });
/** Route est-ouest de 1 km, parcourue vers l'est. */
const EAST_ROAD = [at(0, 0), at(0, 500), at(0, 1000)];
const ROUTING_URL = 'https://router.example.test';

const driver = (position: LatLng, id = 'd'): MapMarker => ({ id, kind: 'driver', position });
const snapped = (snapper: RoadSnapper, position: LatLng, route?: LatLng[]) =>
  snapper.snap([driver(position)], route ? { points: route } : undefined)[0] as MapMarker;
const near = (a: LatLng, b: LatLng, meters = 0.5) => metersBetween(a, b) <= meters;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(() => {
  setRoadSnapMeters(30);
});

afterEach(() => {
  setRoadSnapMeters(undefined);
  _resetRoutingUrlForTests();
  jest.restoreAllMocks();
});

describe('projectOnPolyline / alignToRoad', () => {
  it('projette sur le segment le plus proche, avec son cap et la distance en mètres', () => {
    const p = projectOnPolyline(EAST_ROAD, at(12, 700));
    expect(p).not.toBeNull();
    expect(near(p!.point, at(0, 700))).toBe(true);
    expect(p!.bearing).toBeCloseTo(90, 0);
    expect(p!.distanceMeters).toBeCloseTo(12, 0);
    expect(p!.atEnd).toBe(false);
  });

  it('signale le bout du tracé et une position derrière son début', () => {
    expect(projectOnPolyline(EAST_ROAD, at(0, 1020))!.atEnd).toBe(true);
    expect(projectOnPolyline(EAST_ROAD, at(0, -20))!.behindStartMeters).toBeCloseTo(20, 0);
    expect(projectOnPolyline(EAST_ROAD, at(3, 0))!.behindStartMeters).toBe(0);
  });

  it('garde le sens de la route, ou son opposé : le plus proche de la référence', () => {
    expect(alignToRoad(90, 80)).toBe(90);
    expect(alignToRoad(90, 260)).toBe(270);
    expect(alignToRoad(350, 10)).toBe(350);
    expect(alignToRoad(10, 200)).toBe(190);
  });
});

describe('RoadSnapper -- tracé de la course', () => {
  it('pose la moto sur le tracé, parallèle à lui, sans appel réseau', () => {
    const fetchRoad = jest.fn();
    const snapper = new RoadSnapper(() => undefined, Date.now, fetchRoad);
    const m = snapped(snapper, at(15, 300), EAST_ROAD);
    expect(near(m.position, at(0, 300))).toBe(true);
    expect(m.bearing).toBeCloseTo(90, 0);
    expect(fetchRoad).not.toHaveBeenCalled();
  });

  it('au-delà du rayon, garde la position GPS brute', () => {
    const snapper = new RoadSnapper(() => undefined, Date.now, jest.fn().mockResolvedValue(null));
    const raw = at(45, 300);
    expect(snapped(snapper, raw, EAST_ROAD).position).toEqual(raw);
  });

  it("une moto qui remonte le tracé pointe à rebours -- toujours parallèle à la route", () => {
    const snapper = new RoadSnapper(() => undefined);
    snapped(snapper, at(5, 600), EAST_ROAD);
    const m = snapped(snapper, at(-4, 560), EAST_ROAD);
    expect(m.bearing).toBeCloseTo(270, 0);
  });

  it("le bruit GPS en travers de la route ne retourne pas la moto, ni ne la fait pointer vers une maison", () => {
    const snapper = new RoadSnapper(() => undefined);
    snapped(snapper, at(0, 300), EAST_ROAD);
    snapped(snapper, at(0, 320), EAST_ROAD); // elle avance vers l'est
    for (const [north, east] of [[12, 318], [-10, 321], [14, 317], [-13, 319]] as const) {
      const m = snapped(snapper, at(north, east), EAST_ROAD);
      expect(m.bearing).toBeCloseTo(90, 0);
      expect(Math.abs(m.position.latitude - ORIGIN.latitude)).toBeLessThan(1e-9);
    }
  });

  it("plusieurs motos : le tracé n'est la route d'aucune (pas d'accroche au tracé)", () => {
    const snapper = new RoadSnapper(() => undefined);
    const raw = at(15, 300);
    const [first] = snapper.snap([driver(raw, 'a'), driver(at(15, 400), 'b')], { points: EAST_ROAD });
    expect(first!.position).toEqual(raw);
  });

  it("sans rayon configuré, rien n'est accroché", () => {
    setRoadSnapMeters(undefined);
    const snapper = new RoadSnapper(() => undefined);
    const raw = at(15, 300);
    expect(snapped(snapper, raw, EAST_ROAD).position).toEqual(raw);
  });

  it("laisse les autres repères tels quels", () => {
    const snapper = new RoadSnapper(() => undefined);
    const pickup: MapMarker = { id: 'p', kind: 'pickup', position: at(15, 300) };
    expect(snapper.snap([pickup], { points: EAST_ROAD })[0]).toBe(pickup);
  });
});

describe('RoadSnapper -- service de routage', () => {
  it("demande le tronçon une fois, puis y projette les relevés suivants sans appel", async () => {
    configureMapsProvider({ apiKey: 'k', routingUrl: ROUTING_URL, roadSnapMeters: 30 });
    const fetchRoad = jest.fn().mockResolvedValue([at(0, 100), at(0, 250)]);
    const onChange = jest.fn();
    const snapper = new RoadSnapper(onChange, Date.now, fetchRoad);

    const raw = at(10, 100);
    expect(snapped(snapper, raw).position).toEqual(raw); // tronçon pas encore reçu
    expect(fetchRoad).toHaveBeenCalledWith(raw, 0, 30);
    await flush();
    expect(onChange).toHaveBeenCalledTimes(1);

    expect(near(snapped(snapper, raw).position, at(0, 100))).toBe(true);
    const m = snapped(snapper, at(-8, 160));
    expect(near(m.position, at(0, 160))).toBe(true);
    expect(m.bearing).toBeCloseTo(90, 0);
    expect(fetchRoad).toHaveBeenCalledTimes(1);

    // Au bout du tronçon : le suivant est demandé, dans le sens de la marche.
    snapped(snapper, at(0, 260));
    expect(fetchRoad).toHaveBeenCalledTimes(2);
    expect(fetchRoad.mock.calls[1]![1]).toBeCloseTo(90, 0);
  });

  it("sans route à portée : position brute, et pas de nouvel appel tant que la moto n'a pas bougé", async () => {
    configureMapsProvider({ apiKey: 'k', routingUrl: ROUTING_URL, roadSnapMeters: 30 });
    let now = 1_000;
    const fetchRoad = jest.fn().mockResolvedValue(null);
    const snapper = new RoadSnapper(() => undefined, () => now, fetchRoad);
    const raw = at(10, 100);
    snapped(snapper, raw);
    await flush();
    expect(snapped(snapper, at(11, 101)).position).toEqual(at(11, 101));
    expect(fetchRoad).toHaveBeenCalledTimes(1);
    snapped(snapper, at(30, 100)); // déplacée : nouvelle demande
    expect(fetchRoad).toHaveBeenCalledTimes(2);
    await flush();
    now += ROAD_RETRY_COOLDOWN_MS + 1; // ou le délai écoulé
    snapped(snapper, at(30, 100));
    expect(fetchRoad).toHaveBeenCalledTimes(3);
  });

  it("sans service de routage configuré, aucun appel", () => {
    const fetchRoad = jest.fn();
    const snapper = new RoadSnapper(() => undefined, Date.now, fetchRoad);
    snapped(snapper, at(10, 100));
    expect(fetchRoad).not.toHaveBeenCalled();
  });
});

describe('fetchRoadAt', () => {
  function mockFetch(body: unknown) {
    const fn = jest.fn().mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve(body) });
    global.fetch = fn as unknown as typeof fetch;
    return fn;
  }

  it("demande un itinéraire court dans la direction donnée, la moto accrochée dans le rayon", async () => {
    configureMapsProvider({ apiKey: 'k', routingUrl: ROUTING_URL });
    const fn = mockFetch({ code: 'Ok', routes: [{ geometry: { coordinates: [[9.7, 4.05], [9.701, 4.05]] } }] });
    const road = await fetchRoadAt(ORIGIN, 90, 30);
    expect(road).toEqual([{ latitude: 4.05, longitude: 9.7 }, { latitude: 4.05, longitude: 9.701 }]);
    const url = fn.mock.calls[0][0] as string;
    expect(url.startsWith(`${ROUTING_URL}/route/v1/driving/9.7,4.05;`)).toBe(true);
    expect(url).toContain('radiuses=30;unlimited');
    expect(url).toContain('geometries=geojson');
  });

  it("aucune route dans le rayon (NoSegment) : null", async () => {
    configureMapsProvider({ apiKey: 'k', routingUrl: ROUTING_URL });
    mockFetch({ code: 'NoSegment' });
    expect(await fetchRoadAt(ORIGIN, 0, 30)).toBeNull();
  });
});
