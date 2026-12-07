import vm from 'node:vm';
import { buildLeafletHtml } from '../src/providers/osm/leafletHtml';

// Motos proches révélées (7 décembre), côté page Leaflet : `reveal` élargit le cadrage autour du
// centre, une fois par clé, jamais pendant un toucher, jamais vers un zoom plus serré -- et ce
// cadrage programmé n'est jamais relayé comme une désignation (`moveend`).

type Listener = () => void;

function runPage() {
  let zoom = 0;
  const setViews: Array<{ at: [number, number]; zoom: number }> = [];
  const posted: Array<{ type: string }> = [];
  const containerListeners: Record<string, Listener> = {};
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
        getContainer: () => ({
          addEventListener: (event: string, listener: Listener) => {
            containerListeners[event] = listener;
          },
        }),
        on: (event: string, listener: Listener) => {
          mapListeners[event] = listener;
        },
        getZoom: () => zoom,
        getCenter: () => ({ lat: 4.0511, lng: 9.7679 }),
        panTo: () => undefined,
        fitBounds: () => undefined,
      };
      return map;
    },
    tileLayer: () => ({ addTo: () => undefined }),
    layerGroup: () => {
      const group = { addTo: () => group, clearLayers: () => undefined, removeLayer: () => undefined };
      return group;
    },
    divIcon: (options: unknown) => options,
    polyline: () => ({ addTo: () => ({ getBounds: () => undefined }) }),
    marker: () => {
      const marker = {
        setLatLng: () => undefined,
        getLatLng: () => ({ lat: 0, lng: 0 }),
        bindTooltip: () => undefined,
        unbindTooltip: () => undefined,
        addTo: () => marker,
        getElement: () => ({ querySelector: () => ({ style: {} }) }),
      };
      return marker;
    },
  };
  const window: Record<string, unknown> = {
    performance: { now: () => 0 },
    requestAnimationFrame: () => undefined,
    ReactNativeWebView: { postMessage: (raw: string) => posted.push(JSON.parse(raw)) },
  };
  const html = buildLeafletHtml({
    tileUrlTemplate: 'https://tiles.example.test/{z}/{x}/{y}.png',
    tileAttribution: '© Test',
    center: START,
    markers: [],
  });
  const script = html.split('<script>\n')[1]!.split('</script>')[0]!;
  vm.runInNewContext(script, { window, document: { documentElement: { className: '' } }, L, Date, Math, JSON, setTimeout });
  const babana = window.babana as { update: (state: unknown) => void };
  // L'ouverture de la carte (au zoom 17) est faite ; hors sujet ici.
  if (zoom !== 17) throw new Error(`zoom d'ouverture inattendu : ${zoom}`);
  setViews.length = 0;
  return {
    setViews,
    moveEnds: () => posted.filter((message) => message.type === 'moveend'),
    reveal: (key: string, revealZoom: number) => babana.update({ center: START, markers: [], colors: {}, reveal: { key, zoom: revealZoom } }),
    touch: (event: 'touchstart' | 'touchend') => containerListeners[event]?.(),
    /** Le zoom choisi au doigt après l'ouverture (pincer). */
    userZoom: (next: number) => {
      zoom = next;
    },
    endMove: () => mapListeners.moveend?.(),
  };
}

const START = { latitude: 4.0511, longitude: 9.7679 };

test('une nouvelle clé élargit le cadrage au zoom demandé, centré sur le même point', () => {
  const page = runPage();
  page.reveal('depart-1', 15);
  expect(page.setViews).toEqual([{ at: [START.latitude, START.longitude], zoom: 15 }]);
});

test('une fois par clé : la même liste qui revient toutes les 5 s ne recadre pas', () => {
  const page = runPage();
  page.reveal('depart-1', 15);
  page.reveal('depart-1', 15);
  expect(page.setViews).toHaveLength(1);
});

test('jamais plus serré que le zoom courant : la carte déjà élargie au doigt le reste', () => {
  const page = runPage();
  page.userZoom(14);
  page.reveal('depart-1', 15);
  expect(page.setViews).toHaveLength(0);
});

test('jamais pendant un toucher : la carte ne part pas sous le doigt', () => {
  const page = runPage();
  page.touch('touchstart');
  page.reveal('depart-1', 15);
  expect(page.setViews).toHaveLength(0);
});

test('un simple toucher avant le cadrage ne fait pas passer celui-ci pour une désignation', () => {
  const page = runPage();
  page.touch('touchstart');
  page.touch('touchend');
  page.reveal('depart-1', 15);
  page.endMove();
  expect(page.setViews).toHaveLength(1);
  expect(page.moveEnds()).toHaveLength(0);
});
