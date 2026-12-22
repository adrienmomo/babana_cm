import type { LatLng } from '@babana/maps';
import type { DriverId, RideId } from '@babana/navigation';
import type { http } from '@babana/contracts';

/**
 * Arborescence de l'app Client (L6-00) : une séquence -- accueil, estimation, attente, suivi,
 * résumé -- pas un écran permanent interrompu par des événements (voir apps/driver pour
 * l'arborescence inverse). Un seul navigateur plutôt que des sous-navigateurs emboîtés : le
 * point qui distingue "empiler" de "remplacer" (le piège du bouton retour Android, spécification
 * L6-00) est `navigation.reset()` au bon moment (`./transitions.ts`), pas la forme de l'arbre.
 *
 * Écrans métier réels écrits par L6-06 à L6-10 -- ici, seuls les noms de route et leurs
 * paramètres existent, portés par `PlaceholderScreen` (@babana/navigation) en attendant.
 */

/**
 * Point désigné par le client (départ ou arrivée, L6-06) -- une position et le libellé qui l'a
 * produite (géocodage inverse ou résultat de recherche), pour que QuoteScreen (L6-07) puisse
 * afficher « prise en charge : <label> » sans reformuler des coordonnées brutes.
 */
export interface RidePoint {
  position: LatLng;
  label: string;
}

/**
 * Ce que le client a demandé : départ et arrivée désignés sur « Votre trajet ». Le client ne choisit
 * pas son chauffeur -- la course part au plus proche disponible, choisi par le serveur (D10
 * retiré) -- il n'y a donc plus de liste de chauffeurs ni d'exclusions à faire voyager.
 */
export interface Passenger { name: string; phone: string }

export interface RideRequest {
  passenger?: Passenger;
  origin: RidePoint;
  destination: RidePoint;
  /** Arrêts intermédiaires, dans l'ordre (L6-21). Absent ou vide : course directe. */
  stops?: RidePoint[];
}

/**
 * Le champ ouvert sur « Votre trajet » (10 décembre) : `stop-N` est le N-ième arrêt -- N égal au
 * nombre d'arrêts, c'est un arrêt à ajouter.
 */
export type TripField = 'departure' | 'arrival' | `stop-${number}`;

/**
 * « Votre trajet » (10 décembre, flux de création de course sur le modèle de Yango) : les points
 * déjà connus, tous facultatifs, et le champ à ouvrir. L'écran rend la main à l'estimation dès que
 * le départ et l'arrivée sont désignés.
 */
export interface TripRequest {
  passenger?: Passenger;
  origin?: RidePoint;
  destination?: RidePoint;
  stops?: RidePoint[];
  focus: TripField;
}

export type ClientParamList = {
  Home: undefined;
  Trip: TripRequest;
  Quote: RideRequest;
  /** La course existe (POST /rides) ; la recherche du chauffeur se lance et se relance ici. */
  Waiting: RideRequest & {
    rideId: RideId;
    amount: number;
    /** Horodatage de la commande (Date.now()) -- L6-08 critère 5 : instrumenter chaque abandon
     * avec son délai suppose de savoir depuis quand le client attend. */
    requestedAt: number;
    /** Attente rouverte après une relance de l'app (7 décembre, `rideResume.ts`) : l'état de la
     * course côté serveur. Présent, l'écran ne relance pas la recherche lui-même. */
    resumedState?: 'requested' | 'proposed' | 'rejected';
  };
  Tracking: {
    rideId: RideId;
    origin: RidePoint;
    destination: RidePoint;
    driver: AssignedDriverInfo;
  };
  /** Ajout d'un arrêt pendant la course (L6-21) -- la carte s'ouvre sur `center`. */
  AddStop: {
    rideId: RideId;
    center: LatLng;
  };
  RideSummary: {
    rideId: RideId;
    // `null` quand la course s'est terminée sans relevé de trajet accumulé (J24, `measured` faux
    // dans `ride.completed`) -- le résumé affiche « Trajet non relevé », jamais un chiffre faux.
    distanceMeters: number | null;
    durationSeconds: number | null;
    amount: number;
    breakdown: http.FareBreakdown;
  };
  /** Profil (2 novembre) : ouvert par l'avatar de l'accueil, mène à « Mes courses ». */
  Account: undefined;
  /** Paramètres (20 décembre) : apparence, cache de la carte, pages légales, version. */
  Settings: undefined;
  /** « Supprimer mon compte » (20 décembre), ouvert depuis les Paramètres. */
  DeleteAccount: undefined;
  /** « Aide » (20 décembre) : joindre l'agence, questions fréquentes. */
  Help: undefined;
  /** « Signaler un problème » sur une course passée (20 décembre), depuis « Mes courses ». */
  RideReport: { rideId: string; rideLabel?: string };
  /** « Mes adresses » (20 décembre) : Maison, Travail et lieux nommés, depuis le profil. */
  Places: undefined;
  /** Enregistrer ou modifier une adresse : la carte s'ouvre sur `center` (ou sur le lieu modifié). */
  EditPlace: { kind: http.ClientPlaceKind; center: LatLng; place?: http.ClientPlace };
  /** « Contacts de confiance » (20 décembre) : à qui envoyer le lien de suivi ; le premier est le contact d'urgence. */
  TrustedContacts: undefined;
  History: undefined;
  Invoice: { rideId: RideId };
  /** Code de parrainage (28 novembre) : `code` pré-remplit la saisie (lien du QR code). */
  Referral: { code?: string } | undefined;
};

/**
 * Cliché du chauffeur affecté, porté par `ride.assigned` (D41) -- ce que TrackingScreen (L6-09)
 * affiche pendant l'approche et la course. Volontairement absent de `RideSummary` ci-dessus :
 * l'immatriculation et l'identité du chauffeur cessent d'être affichées exactement à la
 * transition Tracking -> RideSummary (`navigation.replace`, qui fait disparaître les paramètres
 * de Tracking de la pile) -- décision explicite, pas un champ qu'on aurait oublié de retirer
 * (doute relevé le 26 août, amoa/questions/REPONSES-2026-08-26.md §5).
 */
export interface AssignedDriverInfo {
  driverId: DriverId;
  firstName: string | null;
  /** 15 novembre : le client voit le nom complet de son chauffeur (absent d'un profil ancien). */
  lastName?: string | null;
  /** Photo de profil validée au back-office, en URL signée à durée limitée. */
  photoUrl: string | null;
  motorcycleClass: http.VehicleClass | null;
  licensePlate: string | null;
  /** D42 (2 septembre, amoa/questions/REPONSES-2026-09-02.md §1) : le numéro du chauffeur, pour
   * l'appeler pendant l'approche puis la course (`amoa/questions/L6-09.md`). Même effacement que
   * `licensePlate` -- absent de `RideSummary`, disparaît avec le reste de cette interface à
   * `navigation.replace('RideSummary', ...)`. */
  phoneNumber: string | null;
}

export type AuthParamList = {
  SignIn: undefined;
};

/** « Votre nom » (11 décembre) : seul écran d'un compte dont le serveur dit le nom manquant. */
export type NameParamList = {
  Name: undefined;
};
