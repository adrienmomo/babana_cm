import type { LatLng, MapAppearance, MapMarker, MapRoute } from '../../types';
import { MAP_MARKER_COLORS, MAP_MARKER_INACTIVE_COLOR } from '../../markerColors';
import { RECENTER_EPSILON } from '../../heading';
import { GLIDE_JUMP_DEG, GLIDE_MAX_MS, GLIDE_MIN_MS } from '../../glide';
import { DEFAULT_ZOOM } from '../../defaultZoom';
import { tileCacheScript } from './tileCache';

/**
 * Page Leaflet servie à la WebView. Tout ce qui varie (centre, repères, tracé, adresse des tuiles)
 * entre par `JSON.stringify` -- jamais concaténé dans le code de la page -- avec les « < » échappés
 * (`<`) : un libellé de repère contenant `</script>` ne peut ainsi pas sortir de la balise.
 *
 * Leaflet vient d'une version **épinglée** du CDN (jamais « latest ») avec son empreinte
 * d'intégrité : une page qui charge du code exécutable sans le vérifier est une porte ouverte.
 * Limite connue, à traiter avant le pilote : hors connexion, la page ne charge pas Leaflet (les
 * tuiles non plus, mais Leaflet pourrait être embarqué dans l'APK).
 *
 * Repères dessinés en SVG dans la page (`L.divIcon`), jamais des images : l'icône par défaut de
 * Leaflet est un fichier relatif au CDN, qui n'existe pas dans une WebView à `baseUrl` neutre, et
 * un SVG reste net sur un écran dense. Un dessin par rôle (24 octobre) : épingle au départ et à
 * l'arrivée, moto pour un chauffeur, point pulsé pour le client.
 *
 * Netteté : une adresse de tuiles en `{r}` reçoit `@2x` de Leaflet sur un écran dense -- c'est au
 * fournisseur de servir ces tuiles. Pas de `detectRetina` : il demanderait des tuiles d'un niveau
 * de zoom au-dessus, quatre fois plus de données pour des libellés minuscules, sur un forfait compté.
 */
const LEAFLET_VERSION = '1.9.4';
const LEAFLET_CSS_SRI = 'sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=';
const LEAFLET_JS_SRI = 'sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=';
const MAX_ZOOM = 19;
// Rotation de la carte (3 décembre, `followHeading`) : Leaflet ne tourne pas seul. 0.2.8, la
// version stable depuis 2023 -- les 0.5 à 0.6 sont sorties en un mois, en novembre 2026.
const LEAFLET_ROTATE_VERSION = '0.2.8';
const LEAFLET_ROTATE_SRI = 'sha256-Ta4E5oRGbcJDRqmfp6qbzK7uDvaQyR0yDOGP6Bi1Ng8=';
export { RECENTER_EPSILON };

// `inactive` : le gris d'un repère à l'arrêt (chauffeur hors ligne, 11 décembre).
const MARKER_COLORS = { ...MAP_MARKER_COLORS, inactive: MAP_MARKER_INACTIVE_COLOR };

export interface LeafletState {
  center: LatLng;
  markers: MapMarker[];
  route?: MapRoute;
  /** `false` : ne jamais cadrer le tracé (`MapViewProps.frameRoute`). */
  frameRoute?: boolean;
  appearance?: MapAppearance;
  /** `MapViewProps.recenterSignal` : une nouvelle valeur recentre, même centre inchangé. */
  recenterSignal?: number;
  /** `MapViewProps.followHeading` : le sens de la marche en haut. */
  followHeading?: boolean;
  /** `MapViewProps.reveal`, zoom déjà calculé (`zoomToReveal`) : appliqué une fois par clé. */
  reveal?: { key: string; zoom: number };
  /** `MapViewProps.bottomInset` : le bas couvert par une feuille, en px. */
  bottomInset?: number;
}

/** JSON sûr à l'intérieur d'une balise <script> et d'une chaîne injectée. */
export function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/** Code à injecter dans la page pour la mettre à jour sans la recharger. */
export function updateScript(state: LeafletState): string {
  return `window.babana && window.babana.update(${safeJson({ ...state, colors: MARKER_COLORS })}); true;`;
}

/** Garde des tuiles dans la page (`tileCache.ts`) : durée et plafond, réglés par l'app. */
export interface TileCacheSettings {
  maxAgeDays: number;
  maxTiles: number;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function buildLeafletHtml(
  input: LeafletState & { tileUrlTemplate: string; tileAttribution: string; tileCache?: TileCacheSettings }
): string {
  const { tileUrlTemplate, tileAttribution, tileCache, ...state } = input;
  const cached = tileCache && tileCache.maxTiles > 0 && tileCache.maxAgeDays > 0 ? tileCache : undefined;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1" />
<link rel="stylesheet" href="https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.css" integrity="${LEAFLET_CSS_SRI}" crossorigin="" />
<style>
html,body,#map{height:100%;margin:0;padding:0;background:#ebe7df}
.leaflet-control-attribution{font-size:9px;line-height:12px;padding:0 4px;color:#6B7280;background:rgba(255,255,255,.6)!important}
.babana-marker{background:transparent;border:0}
.babana-marker svg{display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,.35))}
.babana-moto{width:32px;height:50px;transform-origin:50% 50%;transition:transform .4s ease-out}
.babana-dot{position:relative;display:block;width:14px;height:14px;border-radius:50%;border:2px solid #fff;background:currentColor;box-shadow:0 1px 3px rgba(0,0,0,.4)}
.babana-dot::after{content:'';position:absolute;left:-2px;top:-2px;width:18px;height:18px;border-radius:50%;background:currentColor;opacity:.45;animation:babana-pulse 2s ease-out infinite}
.babana-marker--reticle .babana-dot::after{display:none}
/* Thème sombre ou noir de l'app : tuiles inversées puis remises dans leurs teintes (l'eau reste
   bleue, la végétation verte), sans autre fournisseur de tuiles. Les repères ne sont pas filtrés. */
html.appearance-dark,html.appearance-dark body,html.appearance-dark #map{background:#1b1d21}
html.appearance-black,html.appearance-black body,html.appearance-black #map{background:#000}
html.appearance-dark .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.95) contrast(.9)}
html.appearance-black .leaflet-tile-pane{filter:invert(1) hue-rotate(180deg) brightness(.75) contrast(.95)}
html.appearance-dark .leaflet-control-attribution,html.appearance-black .leaflet-control-attribution{color:#9CA3AF;background:rgba(0,0,0,.5)!important}
@keyframes babana-pulse{from{transform:scale(1);opacity:.45}to{transform:scale(3.2);opacity:0}}
</style>
</head>
<body>
<div id="map"></div>
<script src="https://unpkg.com/leaflet@${LEAFLET_VERSION}/dist/leaflet.js" integrity="${LEAFLET_JS_SRI}" crossorigin=""></script>
<script src="https://unpkg.com/leaflet-rotate@${LEAFLET_ROTATE_VERSION}/dist/leaflet-rotate.js" integrity="${LEAFLET_ROTATE_SRI}" crossorigin=""></script>
<script>${cached ? tileCacheScript() : ''}</script>
<script>
(function () {
  var post = function (message) {
    if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
  };
  var initial = ${safeJson({ ...state, colors: MARKER_COLORS })};
  // Rotative, mais seulement par le code (followHeading) : ni geste, ni bouton, ni boussole.
  var map = L.map('map', { zoomControl: false, attributionControl: true, rotate: true, rotateControl: false, touchRotate: false, compassBearing: false, shiftKeyRotate: false })
    .setView([initial.center.latitude, initial.center.longitude], ${DEFAULT_ZOOM});
  map.attributionControl.setPrefix(false);
  // tileLayer, pas layer : la page déclare plus bas layer pour les repères (un même var).
  var tileLayer = L.tileLayer(${safeJson(tileUrlTemplate)}, {
    maxZoom: ${MAX_ZOOM},
    attribution: ${safeJson(tileAttribution)}
  });${cached ? `
  // Tuiles gardées dans la page (tileCache.ts) : une ouverture de l'app ne retélécharge pas la
  // carte. En cas d'échec du cache et du réseau, la tuile part par son adresse, comme avant.
  if (window.indexedDB && window.fetch && window.URL && URL.createObjectURL) {
    var tileStore = babanaIdbStore(window.indexedDB);
    var loadTile = babanaTileLoader(tileStore, window.fetch.bind(window), Date.now, ${cached.maxAgeDays * DAY_MS}, ${Math.round(cached.maxTiles)});
    // « Vider le cache de la carte » (Paramètres) : appelée par l'app (clearMapCache, mapCache.ts).
    window.babanaClearTiles = function () {
      tileStore.clear().catch(function () {});
    };
    tileLayer.createTile = function (coords, done) {
      var tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');
      var url = tileLayer.getTileUrl(coords);
      var show = function (src, objectUrl) {
        tile.onload = function () {
          if (objectUrl) URL.revokeObjectURL(src);
          done(null, tile);
        };
        tile.onerror = function (error) {
          if (objectUrl) URL.revokeObjectURL(src);
          done(error, tile);
        };
        tile.src = src;
      };
      loadTile(url).then(function (blob) { show(URL.createObjectURL(blob), true); }, function () { show(url, false); });
      return tile;
    };
  }` : ''}
  tileLayer.addTo(map);

  // Épingle (départ, arrivée) : pointe sur le lieu exact par son extrémité basse.
  var pinSvg = function (color) {
    return '<svg width="30" height="40" viewBox="0 0 30 40" xmlns="http://www.w3.org/2000/svg">' +
      '<path d="M15 1C7.3 1 1 7.2 1 14.9c0 10.4 12.6 23.1 13.1 23.6a1.3 1.3 0 0 0 1.8 0C16.4 38 29 25.3 29 14.9 29 7.2 22.7 1 15 1z" fill="' + color + '" stroke="#fff" stroke-width="2"/>' +
      '<circle cx="15" cy="15" r="5.5" fill="#fff"/></svg>';
  };
  // Moto vue de dessus avec son pilote, avant vers le haut (le nord) : roues, carénage à la
  // couleur du rôle, guidon, bras, épaules et casque. Tournée ensuite dans le sens de la marche.
  var motoSvg = function (color) {
    return '<svg width="32" height="50" viewBox="0 0 28 44" xmlns="http://www.w3.org/2000/svg">' +
      '<rect x="11.2" y="1" width="5.6" height="10" rx="2.8" fill="#1F2937"/>' +
      '<rect x="11.2" y="33" width="5.6" height="10" rx="2.8" fill="#1F2937"/>' +
      '<rect x="8.5" y="7" width="11" height="30" rx="5.5" fill="' + color + '" stroke="#fff" stroke-width="1.5"/>' +
      '<rect x="2.5" y="10" width="23" height="2.8" rx="1.4" fill="#1F2937"/>' +
      '<path d="M6.4 22.5L4.6 12.4M21.6 22.5l1.8-10.1" stroke="#374151" stroke-width="2.8" stroke-linecap="round"/>' +
      '<ellipse cx="14" cy="24" rx="9" ry="5" fill="#374151" stroke="#fff" stroke-width="1"/>' +
      '<circle cx="14" cy="21.5" r="5.2" fill="#111827" stroke="#fff" stroke-width="1.2"/>' +
      '<path d="M10.6 19.4a4.2 4.2 0 0 1 6.8 0" fill="none" stroke="#9CA3AF" stroke-width="1.8" stroke-linecap="round"/>' +
      '</svg>';
  };
  // Cap (degrés, 0 = nord) du segment from -> to. Aucun cap n'arrive sur le fil côté client : on
  // le déduit du déplacement entre deux positions d'un même repère -- un affichage, jamais une
  // donnée métier.
  var bearingBetween = function (from, to) {
    var toRad = Math.PI / 180;
    var lat1 = from.latitude * toRad, lat2 = to.latitude * toRad;
    var dLng = (to.longitude - from.longitude) * toRad;
    var y = Math.sin(dLng) * Math.cos(lat2);
    var x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
    return (Math.atan2(y, x) / toRad + 360) % 360;
  };
  // Dernière position et dernier cap connus par repère : sous ~5 m de déplacement (bruit GPS,
  // arrêt), le cap précédent est gardé plutôt que de faire tourner la moto au hasard.
  var headings = {};
  var MIN_MOVE_DEG = 0.00005;
  var headingFor = function (m) {
    var prev = headings[m.id];
    if (!prev) {
      headings[m.id] = { position: m.position, bearing: 0 };
      return 0;
    }
    var moved = Math.abs(prev.position.latitude - m.position.latitude) > MIN_MOVE_DEG ||
      Math.abs(prev.position.longitude - m.position.longitude) > MIN_MOVE_DEG;
    if (moved) headings[m.id] = { position: m.position, bearing: bearingBetween(prev.position, m.position) };
    return headings[m.id].bearing;
  };
  // Une classe par rôle, écrite en toutes lettres (repérable dans la page comme dans le CSS).
  var KIND_CLASS = {
    pickup: 'babana-marker--pickup', dropoff: 'babana-marker--dropoff', stop: 'babana-marker--stop', driver: 'babana-marker--driver',
    client: 'babana-marker--client', reticle: 'babana-marker--reticle'
  };
  var iconFor = function (kind, color, bearing) {
    var cls = 'babana-marker ' + (KIND_CLASS[kind] || KIND_CLASS.client);
    if (kind === 'pickup' || kind === 'dropoff' || kind === 'stop') {
      return L.divIcon({ className: cls, html: pinSvg(color), iconSize: [30, 40], iconAnchor: [15, 39], tooltipAnchor: [0, -34] });
    }
    if (kind === 'driver') {
      return L.divIcon({
        className: cls,
        html: '<div class="babana-moto" style="transform:rotate(' + Math.round(bearing || 0) + 'deg)">' + motoSvg(color) + '</div>',
        iconSize: [32, 50], iconAnchor: [16, 25], tooltipAnchor: [0, -25]
      });
    }
    // client (point pulsé) et réticule (point fixe).
    return L.divIcon({ className: cls, html: '<span class="babana-dot" style="color:' + color + '"></span>', iconSize: [18, 18], iconAnchor: [9, 9], tooltipAnchor: [0, -9] });
  };

  // La couleur d'un repère : celle de son rôle, ou le gris d'un repère à l'arrêt (markerColors.ts).
  var colorOf = function (m, colors) {
    return (m.inactive ? colors.inactive : colors[m.kind]) || '#0A7D3D';
  };

  var layer = L.layerGroup().addTo(map);
  // Les motos ne sont jamais redessinées : chacune garde son repère, qui glisse d'une position à
  // la suivante (14 novembre) au lieu de sauter. Durée du glissement = temps écoulé depuis la
  // position précédente, borné : la moto arrive à peu près quand la suivante tombe, et le
  // mouvement paraît continu à 3 s de cadence. Au-delà d'environ 500 m (reprise après coupure), elle
  // saute : faire traverser la ville à une moto en glissant serait mentir sur son trajet.
  var driverLayer = L.layerGroup().addTo(map);
  var drivers = {};
  // Mêmes règles que glide.ts (carte Google native et web), constantes reprises d'ici.
  var ANIM_MIN_MS = ${GLIDE_MIN_MS}, ANIM_MAX_MS = ${GLIDE_MAX_MS}, TELEPORT_DEG = ${GLIDE_JUMP_DEG};
  var clock = function () { return (window.performance && window.performance.now) ? window.performance.now() : Date.now(); };
  var nextFrame = window.requestAnimationFrame
    ? function (f) { window.requestAnimationFrame(f); }
    : function (f) { setTimeout(f, 16); };
  var glide = function (entry, to) {
    var from = entry.marker.getLatLng();
    var t0 = clock();
    var gap = t0 - entry.lastAt;
    entry.lastAt = t0;
    var id = ++entry.animation;
    var far = Math.abs(from.lat - to[0]) > TELEPORT_DEG || Math.abs(from.lng - to[1]) > TELEPORT_DEG;
    if (far) { entry.marker.setLatLng(to); return 0; }
    var duration = Math.max(ANIM_MIN_MS, Math.min(ANIM_MAX_MS, gap));
    var step = function () {
      if (entry.animation !== id) return; // une position plus récente a pris la main
      var t = Math.min(1, (clock() - t0) / duration);
      entry.marker.setLatLng([from.lat + (to[0] - from.lat) * t, from.lng + (to[1] - from.lng) * t]);
      if (t < 1) nextFrame(step);
    };
    nextFrame(step);
    return duration;
  };
  // Cap de la carte (degrés). Sans greffon chargé, la carte reste au nord : 0, jamais une erreur.
  var mapBearing = function () { return typeof map.getBearing === 'function' ? map.getBearing() : 0; };
  // Le greffon garde les icônes droites à l'écran : la moto tourne de son cap plus celui de la carte.
  var motoAngle = function (bearing) { return Math.round((((bearing || 0) + mapBearing()) % 360 + 360) % 360); };
  var turnMotos = function () {
    Object.keys(drivers).forEach(function (id) {
      var element = drivers[id].marker.getElement && drivers[id].marker.getElement();
      var moto = element && element.querySelector('.babana-moto');
      if (moto) moto.style.transform = 'rotate(' + motoAngle(drivers[id].bearing) + 'deg)';
    });
  };
  // Tourner la carte vers target par le plus court chemin, sur duration (la durée du glissement
  // de la moto : carte, moto et cap bougent ensemble).
  var turning = 0;
  var turnMap = function (target, duration) {
    if (typeof map.setBearing !== 'function') return;
    var start = mapBearing();
    var delta = ((target - start) % 360 + 540) % 360 - 180;
    if (Math.abs(delta) < 0.5) return;
    var t0 = clock();
    var id = ++turning;
    var step = function () {
      if (id !== turning) return;
      var t = duration > 0 ? Math.min(1, (clock() - t0) / duration) : 1;
      map.setBearing(start + delta * t);
      turnMotos();
      if (t < 1) nextFrame(step);
    };
    nextFrame(step);
  };
  var routeKey = null;
  // « reveal » (7 décembre) : la dernière clé servie, et un doigt posé sur la carte.
  var revealKey = null;
  var touching = false;
  var lastCenter = initial.center;
  // Part zéro : la première mise à jour (\`update(initial)\`) applique la feuille comme un changement.
  var inset = 0;
  var lastRecenterSignal = initial.recenterSignal;
  var update = function (state) {
    document.documentElement.className = 'appearance-' + (state.appearance || 'light');
    layer.clearLayers();
    var seen = {};
    var glideMs = 0;
    (state.markers || []).forEach(function (m) {
      var isDriver = m.kind === 'driver';
      var at = [m.position.latitude, m.position.longitude];
      if (isDriver) {
        seen[m.id] = true;
        // Cap posé par roadSnap.ts (parallèle à la route) ; sinon déduit des positions.
        var bearing = typeof m.bearing === 'number' ? m.bearing : headingFor(m);
        var entry = drivers[m.id];
        var inactive = !!m.inactive;
        if (entry) {
          // En ligne ou hors ligne (11 décembre) : le même repère, recoloré -- l'icône n'est
          // redonnée qu'à ce changement-là, jamais à chaque position.
          if (entry.inactive !== inactive) {
            entry.marker.setIcon(iconFor(m.kind, colorOf(m, state.colors), motoAngle(bearing)));
            entry.inactive = inactive;
          }
          glideMs = Math.max(glideMs, glide(entry, at));
          // Rotation en place : redonner une icône recréerait l'élément et couperait la transition.
          var element = entry.marker.getElement && entry.marker.getElement();
          var moto = element && element.querySelector('.babana-moto');
          entry.bearing = bearing;
          if (moto) moto.style.transform = 'rotate(' + motoAngle(bearing) + 'deg)';
          if ((m.label || null) !== entry.label) {
            entry.marker.unbindTooltip();
            if (m.label) entry.marker.bindTooltip(m.label, { direction: 'top' });
            entry.label = m.label || null;
          }
          return;
        }
        var driverMarker = L.marker(at, {
          icon: iconFor(m.kind, colorOf(m, state.colors), motoAngle(bearing)),
          keyboard: false, interactive: !!m.label,
          // Le chauffeur passe toujours au-dessus des épingles : arrivé, il est exactement sur la
          // prise en charge, et c'est lui que l'on cherche des yeux.
          zIndexOffset: 1000
        });
        if (m.label) driverMarker.bindTooltip(m.label, { direction: 'top' });
        driverMarker.addTo(driverLayer);
        drivers[m.id] = { marker: driverMarker, lastAt: clock(), animation: 0, label: m.label || null, bearing: bearing, inactive: inactive };
        return;
      }
      var marker = L.marker(at, {
        icon: iconFor(m.kind, colorOf(m, state.colors), 0),
        keyboard: false, interactive: !!m.label,
        zIndexOffset: 0
      });
      if (m.label) marker.bindTooltip(m.label, { direction: 'top' });
      marker.addTo(layer);
    });
    Object.keys(drivers).forEach(function (id) {
      if (seen[id]) return;
      driverLayer.removeLayer(drivers[id].marker);
      delete drivers[id];
    });
    var nextInset = Math.max(0, state.bottomInset || 0);
    var insetMoved = nextInset - inset;
    inset = nextInset;
    var framed = false;
    if (state.route && state.route.points && state.route.points.length) {
      var pts = state.route.points;
      var latlngs = pts.map(function (p) { return [p.latitude, p.longitude]; });
      // ROUTE_CASING : liseré blanc sous la ligne -- le tracé reste lisible sur un fond chargé.
      L.polyline(latlngs, { color: '#ffffff', weight: 9, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }).addTo(layer);
      // ROUTE_LINE
      var line = L.polyline(latlngs, { color: '#3E7BFA', weight: 5, opacity: 1, lineCap: 'round', lineJoin: 'round' }).addTo(layer);
      // Cadrer le tracé entier quand il change -- pas à chaque position du chauffeur, qui
      // arracherait la carte au doigt du chauffeur toutes les quelques secondes.
      var first = pts[0], last = pts[pts.length - 1];
      // La clé du tracé entier quand celui-ci est coupé derrière la moto (routeAhead.ts).
      var key = state.route.key || (pts.length + ':' + first.latitude + ',' + first.longitude + ':' + last.latitude + ',' + last.longitude);
      if (key !== routeKey) {
        routeKey = key;
        if (state.frameRoute !== false) {
          map.fitBounds(line.getBounds(), { paddingTopLeft: [48, 48], paddingBottomRight: [48, 48 + inset], maxZoom: ${MAX_ZOOM - 3} });
          framed = true;
        }
      }
    } else {
      routeKey = null;
    }
    // Recentrer seulement quand la PROP « centre » change -- pas dès que la carte diffère du
    // centre (le doigt du chauffeur, ou le cadrage d'un tracé, l'en écartent légitimement).
    var changed = Math.abs(lastCenter.latitude - state.center.latitude) > ${RECENTER_EPSILON} ||
      Math.abs(lastCenter.longitude - state.center.longitude) > ${RECENTER_EPSILON};
    lastCenter = state.center;
    var recenter = state.recenterSignal !== lastRecenterSignal;
    lastRecenterSignal = state.recenterSignal;
    if (recenter && !framed) {
      map.setView(aim(state.center, map.getZoom()), map.getZoom());
    } else if (changed && !framed) {
      // La carte qui suit une moto glisse avec elle, au même rythme : la moto reste au centre au
      // lieu de partir du bord à chaque position.
      if (glideMs > 0) {
        map.panTo(aim(state.center, map.getZoom()), { animate: true, duration: glideMs / 1000, easeLinearity: 1, noMoveStart: true });
      } else {
        map.setView(aim(state.center, map.getZoom()), map.getZoom());
      }
    } else if (insetMoved && !framed && !touching) {
      // La feuille a bougé : le centre reste au milieu de la partie visible.
      userGesture = false;
      map.panBy([0, insetMoved / 2], { animate: true, duration: 0.25, noMoveStart: true });
    }
    // Motos proches révélées (7 décembre) : une fois par clé, élargir autour du centre -- jamais
    // resserrer, jamais sous un doigt posé. Un cadrage programmé n'est pas une désignation : le
    // drapeau de geste laissé par un simple toucher est effacé avant.
    if (state.reveal && state.reveal.key !== revealKey) {
      revealKey = state.reveal.key;
      if (!touching && !framed && state.reveal.zoom < map.getZoom()) {
        userGesture = false;
        map.setView(aim(state.center, state.reveal.zoom), state.reveal.zoom);
      }
    }
    // Sens de la marche en haut : la carte tourne de -cap. Hors suivi, elle revient au nord.
    if (state.followHeading) {
      var heading = headingFor({ id: '__camera', position: state.center });
      if (changed) turnMap(360 - heading, glideMs > 0 ? glideMs : 400);
    } else if (mapBearing() !== 0) {
      turnMap(0, 400);
    }
  };
  // Seul un geste du doigt (glisser, pincer) est une désignation : un recentrage programmé (prop
  // « centre », cadrage d'un tracé) ne doit jamais être relayé comme un choix de l'utilisateur --
  // sinon l'arrivée se remplissait seule avec le départ à l'ouverture de l'accueil Client.
  var userGesture = false;
  var markGesture = function () { userGesture = true; };
  var container = map.getContainer();
  container.addEventListener('touchstart', function () { markGesture(); touching = true; }, { passive: true });
  container.addEventListener('touchend', function () { touching = false; }, { passive: true });
  container.addEventListener('touchcancel', function () { touching = false; }, { passive: true });
  container.addEventListener('mousedown', markGesture);
  container.addEventListener('wheel', markGesture, { passive: true });
  map.on('moveend', function () {
    if (!userGesture) return;
    userGesture = false;
    var c = map.getCenter();
    post({ type: 'moveend', latitude: c.lat, longitude: c.lng });
  });
  // La carte a changé de taille (feuille baissée ou remontée, 27 décembre) : Leaflet reprend la
  // nouvelle taille et charge les tuiles de la place gagnée, le centre gardé au milieu --
  // sur l'accueil, c'est le départ. Un déplacement programmé, jamais relayé comme une désignation.
  // Le bas couvert par une feuille (\`bottomInset\`, 27 décembre) : un point « au centre » est mis au
  // milieu de la partie visible, à mi-hauteur au-dessus du bord de la feuille.
  function aim(c, zoom) {
    if (!inset) return [c.latitude, c.longitude];
    return map.unproject(map.project([c.latitude, c.longitude], zoom).add([0, inset / 2]), zoom);
  }
  window.babanaResize = function () {
    // Le centre est relu avant, puis reposé à la main : le recentrage de \`invalidateSize\` se trompe
    // avec la rotation (leaflet-rotate) -- le départ partait vers le bas, une bande restait vide.
    var keep = map.getCenter();
    map.invalidateSize({ pan: false });
    map.setView(keep, map.getZoom(), { animate: false });
  };
  window.babana = { update: update };
  update(initial);
  post({ type: 'ready' });
})();
</script>
</body>
</html>`;
}
