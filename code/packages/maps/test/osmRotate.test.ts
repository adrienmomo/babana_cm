import vm from 'node:vm';
import { buildLeafletHtml } from '../src/providers/osm/leafletHtml';

// 3 décembre : en course, la carte du chauffeur tourne pour que le sens de la marche soit en haut
// (demande du maître d'ouvrage, qui remplace « la carte ne tourne jamais » du 28 novembre pour ce
// seul cas). Leaflet ne tourne pas seul : greffon leaflet-rotate.

const HTML = buildLeafletHtml({
  tileUrlTemplate: 'https://tiles.example.test/{z}/{x}/{y}.png',
  tileAttribution: '© Test',
  center: { latitude: 4.05, longitude: 9.7 },
  markers: [],
});

function runPage() {
  let clock = 0;
  let bearing = 0;
  const frames: Array<() => void> = [];
  const motoStyle: { transform?: string } = {};
  const mapOptions: Array<Record<string, unknown>> = [];
  const map = {
    setView: () => map,
    attributionControl: { setPrefix: () => undefined },
    getContainer: () => ({ addEventListener: () => undefined }),
    on: () => undefined,
    getZoom: () => 17,
    getCenter: () => ({ lat: 0, lng: 0 }),
    panTo: () => undefined,
    fitBounds: () => undefined,
    setBearing: (theta: number) => {
      bearing = ((theta % 360) + 360) % 360;
    },
    getBearing: () => bearing,
  };
  const L = {
    map: (_id: string, options: Record<string, unknown>) => {
      mapOptions.push(options);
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
        getElement: () => ({ querySelector: () => ({ style: motoStyle }) }),
      };
      return marker;
    },
  };
  const window: Record<string, unknown> = {
    performance: { now: () => clock },
    requestAnimationFrame: (f: () => void) => frames.push(f),
  };
  const script = HTML.split('<script>\n')[1]!.split('</script>')[0]!;
  vm.runInNewContext(script, { window, document: { documentElement: { className: '' } }, L, Date, Math, JSON, setTimeout });
  const babana = window.babana as { update: (state: unknown) => void };
  return {
    mapOptions,
    bearing: () => bearing,
    motoStyle,
    update: (at: { latitude: number; longitude: number }, followHeading: boolean) =>
      babana.update({ center: at, markers: [{ id: 'me', kind: 'driver', position: at }], colors: { driver: '#1A9E5C' }, followHeading }),
    settle: (ms: number) => {
      clock += ms;
      for (let i = 0; i < 5; i += 1) frames.splice(0).forEach((frame) => frame());
    },
  };
}

test('charge leaflet-rotate, version figée et empreinte vérifiée, après Leaflet', () => {
  const plugin = HTML.indexOf('https://unpkg.com/leaflet-rotate@0.2.8/dist/leaflet-rotate.js');
  expect(plugin).toBeGreaterThan(HTML.indexOf('/dist/leaflet.js'));
  expect(HTML).toContain('integrity="sha256-Ta4E5oRGbcJDRqmfp6qbzK7uDvaQyR0yDOGP6Bi1Ng8="');
});

test('la carte est rotative, sans geste ni bouton de rotation', () => {
  const page = runPage();
  expect(page.mapOptions[0]).toMatchObject({ rotate: true, rotateControl: false, touchRotate: false, compassBearing: false, shiftKeyRotate: false });
});

test('en course, le sens de la marche passe en haut, et la moto pointe vers le haut', () => {
  const page = runPage();
  page.update({ latitude: 4.05, longitude: 9.7 }, true);
  page.settle(1_000);
  page.update({ latitude: 4.05, longitude: 9.701 }, true); // vers l'est : cap 90°
  page.settle(1_000);
  expect(page.bearing()).toBeCloseTo(270, 0); // la carte tourne de -90° : l'est en haut
  expect(page.motoStyle.transform).toBe('rotate(0deg)');
});

test('hors course, la carte revient au nord', () => {
  const page = runPage();
  page.update({ latitude: 4.05, longitude: 9.7 }, true);
  page.settle(1_000);
  page.update({ latitude: 4.05, longitude: 9.701 }, true);
  page.settle(1_000);
  page.update({ latitude: 4.05, longitude: 9.702 }, false);
  page.settle(1_000);
  expect(page.bearing()).toBeCloseTo(0, 0);
  expect(page.motoStyle.transform).toBe('rotate(90deg)');
});

test('sans suivi du cap, la carte ne tourne jamais', () => {
  const page = runPage();
  page.update({ latitude: 4.05, longitude: 9.7 }, false);
  page.settle(1_000);
  page.update({ latitude: 4.05, longitude: 9.701 }, false);
  page.settle(1_000);
  expect(page.bearing()).toBe(0);
});
