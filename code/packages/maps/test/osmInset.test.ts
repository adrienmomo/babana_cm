import vm from 'node:vm';
import { buildLeafletHtml } from '../src/providers/osm/leafletHtml';

// 27 décembre : le bas de la carte couvert par une feuille (`bottomInset`). Le centre, le cadrage
// et les recentrages se font dans la partie visible ; quand la feuille bouge, la carte glisse de
// la moitié de l'écart -- jamais relayé comme une désignation.

type Listener = () => void;
type Point = { x: number; y: number; add: (d: [number, number]) => Point };
const point = (x: number, y: number): Point => ({ x, y, add: ([dx, dy]) => point(x + dx, y + dy) });
// Projection simplifiée : 1 px = 0,001 degré, le nord vers le haut.
const project = (at: [number, number]) => point(at[1] * 1000, -at[0] * 1000);
const unproject = (p: Point): [number, number] => [-p.y / 1000, p.x / 1000];

const START = { latitude: 4.0511, longitude: 9.7679 };

function runPage() {
  let zoom = 0;
  const setViews: Array<{ at: [number, number]; zoom: number }> = [];
  const pans: Array<[number, number]> = [];
  const fits: unknown[] = [];
  const posted: Array<{ type: string }> = [];
  const mapListeners: Record<string, Listener> = {};
  const L = {
    map: () => {
      const map = {
        setView: (at: [number, number], nextZoom: number) => {
          setViews.push({ at, zoom: nextZoom });
          zoom = nextZoom;
          return map;
        },
        attributionControl: { setPrefix: () => undefined },
        getContainer: () => ({ addEventListener: () => undefined }),
        on: (event: string, listener: Listener) => {
          mapListeners[event] = listener;
        },
        getZoom: () => zoom,
        getCenter: () => ({ lat: START.latitude, lng: START.longitude }),
        panTo: () => undefined,
        panBy: (offset: [number, number]) => pans.push(offset),
        fitBounds: (_bounds: unknown, options: unknown) => fits.push(options),
        project,
        unproject,
      };
      return map;
    },
    tileLayer: () => ({ addTo: () => undefined }),
    layerGroup: () => {
      const group = { addTo: () => group, clearLayers: () => undefined, removeLayer: () => undefined };
      return group;
    },
    divIcon: (options: unknown) => options,
    polyline: () => ({ addTo: () => ({ getBounds: () => 'bounds' }) }),
    marker: () => {
      const marker = { setLatLng: () => undefined, bindTooltip: () => undefined, addTo: () => marker, getElement: () => null };
      return marker;
    },
  };
  const window: Record<string, unknown> = {
    performance: { now: () => 0 },
    requestAnimationFrame: () => undefined,
    ReactNativeWebView: { postMessage: (raw: string) => posted.push(JSON.parse(raw)) },
  };
  const html = buildLeafletHtml({ tileUrlTemplate: 'https://t.example.test/{z}/{x}/{y}.png', tileAttribution: '© Test', center: START, markers: [] });
  const script = html.split('<script>\n')[1]!.split('</script>')[0]!;
  vm.runInNewContext(script, { window, document: { documentElement: { className: '' } }, L, Date, Math, JSON, setTimeout });
  const babana = window.babana as { update: (state: unknown) => void };
  setViews.length = 0;
  return {
    setViews,
    pans,
    fits,
    update: (state: Record<string, unknown>) => babana.update({ center: START, markers: [], colors: {}, ...state }),
    endMove: () => mapListeners.moveend?.(),
    moveEnds: () => posted.filter((message) => message.type === 'moveend'),
  };
}

describe('Leaflet -- bas couvert par une feuille (27 décembre)', () => {
  it('la feuille qui monte ou descend fait glisser la carte de la moitié de l’écart, sans désignation', () => {
    const page = runPage();
    page.update({ bottomInset: 400 });
    expect(page.pans.at(-1)).toEqual([0, 200]);
    page.update({ bottomInset: 100 });
    expect(page.pans.at(-1)).toEqual([0, -150]);
    page.endMove();
    expect(page.moveEnds()).toHaveLength(0);
  });

  it('la même hauteur ne fait rien glisser', () => {
    const page = runPage();
    page.update({ bottomInset: 300 });
    const count = page.pans.length;
    page.update({ bottomInset: 300 });
    expect(page.pans).toHaveLength(count);
  });

  it('un recentrage pose le point au milieu de la partie visible : la carte vise plus bas', () => {
    const page = runPage();
    page.update({ bottomInset: 400 });
    page.update({ bottomInset: 400, recenterSignal: 1 });
    const view = page.setViews.at(-1)!;
    // 200 px sous le point (la moitié de la feuille), soit 0,2 degré au sud dans cette projection.
    expect(view.at[0]).toBeCloseTo(START.latitude - 0.2, 6);
    expect(view.at[1]).toBeCloseTo(START.longitude, 6);
  });

  it('un itinéraire se cadre au-dessus de la feuille', () => {
    const page = runPage();
    page.update({ bottomInset: 320, route: { points: [START, { latitude: 4.06, longitude: 9.78 }] } });
    expect(page.fits.at(-1)).toEqual(expect.objectContaining({ paddingTopLeft: [48, 48], paddingBottomRight: [48, 368] }));
  });

  it('sans feuille, rien ne change : le centre tel quel', () => {
    const page = runPage();
    page.update({ recenterSignal: 1 });
    expect(page.setViews.at(-1)!.at).toEqual([START.latitude, START.longitude]);
    expect(page.pans).toHaveLength(0);
  });
});
