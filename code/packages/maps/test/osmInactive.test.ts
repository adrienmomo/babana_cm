import vm from 'node:vm';
import { buildLeafletHtml } from '../src/providers/osm/leafletHtml';
import { MAP_MARKER_COLORS, MAP_MARKER_INACTIVE_COLOR } from '../src/markerColors';

// 11 décembre : hors ligne, le chauffeur voit sa moto en gris sur sa carte ; en ligne, elle reprend
// sa couleur -- le même repère, recoloré, jamais un second. Le script de la page est exécuté tel
// quel contre une imitation minimale de Leaflet (même principe que osmGlide.test.ts).

function runPage(markers: unknown[]) {
  const created: Array<{ html: string }> = [];
  const icons: string[] = [];
  const L = {
    map: () => {
      const map = {
        setView: () => map,
        attributionControl: { setPrefix: () => undefined },
        getContainer: () => ({ addEventListener: () => undefined }),
        on: () => undefined,
        getZoom: () => 15,
        getCenter: () => ({ lat: 0, lng: 0 }),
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
    divIcon: (options: { html: string }) => options,
    polyline: () => ({ addTo: () => ({ getBounds: () => undefined }) }),
    marker: (_at: [number, number], options: { icon: { html: string } }) => {
      const record = { html: options.icon.html };
      created.push(record);
      const marker = {
        setLatLng: () => undefined,
        getLatLng: () => ({ lat: 0, lng: 0 }),
        setIcon: (icon: { html: string }) => {
          record.html = icon.html;
          icons.push(icon.html);
        },
        bindTooltip: () => undefined,
        unbindTooltip: () => undefined,
        addTo: () => marker,
        getElement: () => ({ querySelector: () => ({ style: {} }) }),
      };
      return marker;
    },
  };
  const window: Record<string, unknown> = { performance: { now: () => 0 }, requestAnimationFrame: () => undefined };
  const html = buildLeafletHtml({
    tileUrlTemplate: 'https://tiles.example.test/{z}/{x}/{y}.png',
    tileAttribution: '© Test',
    center: { latitude: 4.05, longitude: 9.7 },
    markers: [],
  });
  const script = html.split('<script>\n')[1]!.split('</script>')[0]!;
  vm.runInNewContext(script, { window, document: { documentElement: { className: '' } }, L, Date, Math, JSON, setTimeout });
  const babana = window.babana as { update: (state: unknown) => void };
  // Les couleurs telles que `updateScript` (MapView.tsx) les passe à la page.
  const colors = html.match(/var initial = (\{.*?\});\n/s)![1]!;
  const update = (next: unknown[]) =>
    babana.update({ center: { latitude: 4.05, longitude: 9.7 }, markers: next, colors: JSON.parse(colors).colors });
  update(markers);
  return { created, icons, update };
}

const AT = { latitude: 4.05, longitude: 9.7 };
// La couleur du carénage (le corps de la moto) -- le casque porte déjà un gris à lui.
const bodyFill = (html: string) => html.match(/rx="5\.5" fill="([^"]+)"/)![1];

test('hors ligne : la moto est dessinée en gris', () => {
  const page = runPage([{ id: 'me', kind: 'driver', position: AT, inactive: true }]);
  expect(page.created).toHaveLength(1);
  expect(bodyFill(page.created[0]!.html)).toBe(MAP_MARKER_INACTIVE_COLOR);
});

test('passé en ligne : le même repère reprend la couleur du chauffeur', () => {
  const page = runPage([{ id: 'me', kind: 'driver', position: AT, inactive: true }]);
  page.update([{ id: 'me', kind: 'driver', position: AT }]);
  expect(page.created).toHaveLength(1);
  expect(bodyFill(page.created[0]!.html)).toBe(MAP_MARKER_COLORS.driver);

  // Une position suivante, toujours en ligne : rien n'est redessiné.
  page.update([{ id: 'me', kind: 'driver', position: { latitude: 4.051, longitude: 9.7 } }]);
  expect(page.icons).toHaveLength(1);
});
