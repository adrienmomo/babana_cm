import type { ComponentType } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import type { http } from '@babana/contracts';

/**
 * Interface publique du paquet (L6-01, C3). Aucun type du SDK de carte (react-native-maps,
 * Google Maps) n'apparaît ici -- seuls des types propres à @babana/maps, ou hérités de
 * @babana/contracts (D17, jamais redéclarés) et de react-native lui-même (StyleProp/ViewStyle ne
 * sont pas le SDK de carte, seulement le système de style de la plateforme). Vérifié
 * mécaniquement : `packages/maps/src/**` (hors `providers/`) ne peut pas importer les paquets de
 * carte listés dans `.eslintrc.cjs` (critère d'acceptation 1 et 2).
 */

export type LatLng = http.LatLng;

/**
 * Type de marqueur, pas un style -- l'apparence (icône, couleur) est une décision du fournisseur
 * (`providers/google/MapView.tsx`), jamais de l'écran appelant.
 */
/** `stop` : arrêt intermédiaire d'une course (L6-21), une épingle comme départ et arrivée. */
export type MapMarkerKind = 'client' | 'driver' | 'pickup' | 'dropoff' | 'stop' | 'reticle';

export interface MapMarker {
  id: string;
  kind: MapMarkerKind;
  position: LatLng;
  label?: string;
  /**
   * Cap de la moto (degrés, 0 = nord). Posé par `MapView` (`roadSnap.ts` : parallèle à la route),
   * jamais par un écran ; absent, le fournisseur le déduit des positions successives.
   */
  bearing?: number;
  /**
   * Repère à l'arrêt (11 décembre) : le chauffeur hors ligne voit sa moto sur sa carte, en gris --
   * même forme, même place, seule la couleur change (`MAP_MARKER_INACTIVE_COLOR`).
   */
  inactive?: boolean;
}

/** Tracé affiché sur la carte (suivi de course, résumé de course -- L6-09). */
export interface MapRoute {
  points: LatLng[];
  /** Identité du tracé entier, quand `points` n'en montre qu'une partie (`routeAhead.ts`) : un
   * fournisseur recadre sur un changement de clé, pas sur chaque raccourcissement. */
  key?: string;
}

/** Itinéraire calculé (`fetchRoute`) : le tracé plus ce que le service de routage en sait. */
export interface RouteResult extends MapRoute {
  distanceMeters: number | null;
  durationSeconds: number | null;
}

export interface MapViewProps {
  /** Carte centrée sur ce point (L6-06 : position du client par défaut). */
  center: LatLng;
  markers?: MapMarker[];
  route?: MapRoute;
  /**
   * Déplacement de la carte sous un réticule fixe (L6-06, premier des deux moyens de
   * désignation, prioritaire sur la recherche textuelle -- l'adresse formelle n'existe quasiment
   * pas à Douala).
   */
  onRegionChange?: (center: LatLng) => void;
  /**
   * Cadrer un nouvel itinéraire en entier quand il change (défaut). `false` : jamais de cadrage,
   * la carte suit seulement `center` -- la carte du chauffeur (6 novembre), dont l'itinéraire est
   * recalculé dès qu'il s'en écarte : chaque recadrage le rejetait au bord de l'écran.
   */
  frameRoute?: boolean;
  /**
   * Thème de l'app (15 novembre) : `dark` et `black` assombrissent la carte -- tuiles OSM filtrées,
   * style sombre pour Google. Les repères gardent leurs couleurs. Défaut : `light`.
   */
  appearance?: MapAppearance;
  /**
   * Bouton « recentrer » (28 novembre) : chaque nouvelle valeur ramène la caméra sur `center`,
   * même inchangé -- le doigt a pu en écarter la carte. Sans valeur, rien ne change.
   *
   * La carte ne tourne pas d'elle-même (même demande) : le nord reste en haut, sauf `followHeading`.
   */
  recenterSignal?: number;
  /**
   * Le sens de la marche en haut (3 décembre, la carte du chauffeur en course) : la carte tourne
   * avec le cap déduit des valeurs successives de `center`, qui suit alors la moto. Sans valeur ou
   * `false` : nord en haut, la carte y revient. Google natif et Leaflet ; ignoré par Google JS
   * (l'app Chauffeur n'a pas de version web).
   */
  followHeading?: boolean;
  /**
   * Montrer ces points (7 décembre, les motos proches de l'accueil Client) : chaque nouvelle `key`
   * élargit le cadrage juste assez pour qu'ils soient tous visibles, **sans déplacer `center`** --
   * sur l'accueil, le centre est le départ, sous le réticule. Jamais plus serré que le zoom courant,
   * jamais pendant un toucher, et jamais relayé comme une désignation (`onRegionChange`).
   */
  reveal?: MapReveal;
  /**
   * Hauteur (px) du bas de la carte couverte par une feuille (27 décembre, feuilles glissées de
   * l'app Client) : le centre, le recentrage, les motos révélées et le cadrage d'un itinéraire se
   * font dans la partie visible, au-dessus. Quand la valeur change (feuille baissée ou remontée),
   * la carte glisse pour garder le centre au milieu de la partie visible. Défaut : 0.
   *
   * Réservé aux cartes sans désignation : `onRegionChange` relaie toujours le centre de la carte
   * entière. Un écran à réticule ne passe pas de valeur.
   */
  bottomInset?: number;
  style?: StyleProp<ViewStyle>;
}

export interface MapReveal {
  /** Une nouvelle clé déclenche un cadrage ; la même clé, jamais deux fois. */
  key: string;
  points: LatLng[];
}

export type MapAppearance = 'light' | 'dark' | 'black';

export interface PlaceResult {
  label: string;
  position: LatLng;
  /** Adresse complète du lieu (quartier, ville), quand le fournisseur la donne : seconde ligne d'un
   * résultat de recherche, pour départager deux repères du même nom (10 décembre). */
  address?: string;
}

export interface NavigationOptions {
  /** Libellé affiché par l'app de navigation externe, quand elle le supporte. */
  label?: string;
  /**
   * Rappelé quand le guidage est terminé. En v1 (lien profond, D12), approximé par le retour au
   * premier plan de l'app après l'avoir quittée pour Google Maps -- en v2 (SDK embarqué), ce
   * sera un rapport d'arrivée réel. Signature identique dans les deux cas (critère d'acceptation
   * 3) : aucun écran n'aura à changer pour accueillir la v2.
   */
  onComplete?: () => void;
}

/**
 * Contrat qu'un fournisseur doit satisfaire en entier. `providers/google` (réel, v1) et
 * `providers/empty` (vide, critère d'acceptation 5) l'implémentent tous deux -- la preuve que
 * l'abstraction accueille plus d'un fournisseur est qu'`empty` compile sans jamais importer le
 * SDK. `providers/web` (L6-18) l'implémentera à son tour sans qu'aucun écran ne change (critère
 * d'acceptation 6).
 */
export interface MapProvider {
  MapView: ComponentType<MapViewProps>;
  openNavigation(destination: LatLng, options?: NavigationOptions): void;
  searchPlace(query: string): Promise<PlaceResult[]>;
  reverseGeocode(point: LatLng): Promise<string | null>;
}
