import type { RideId } from '@babana/navigation';
import type { LatLng } from '@babana/maps';

/**
 * Ce qu'une proposition porte (L6-12, L7-04). Elle ne se présente plus comme un écran : elle
 * s'affiche sur la carte de `Home` (voir `rideFlow/`), qui la reçoit du temps réel ou de la
 * notification (`Home: { proposal }`).
 *
 * Deux façons d'arriver (L6-12, L7-04) :
 *
 * - `source: 'realtime'` (par défaut) -- l'app tenait déjà tous les détails, portés par
 *   `proposal.new` (C-02) ou par `session.synced.activeProposal` à une reconnexion. `proposal.new`
 *   n'arrive qu'une fois, diffusé aux seuls abonnés déjà en écoute : c'est `Home`, toujours
 *   monté, qui le reçoit et le passe au panneau.
 * - `source: 'notification'` -- l'app était **fermée** à l'émission, ouverte depuis la
 *   notification push. Elle n'a jamais reçu `proposal.new` : elle n'a que le `rideId` et, au
 *   mieux, une échéance approximative. Le panneau **revalide auprès du serveur** (une
 *   resynchronisation forcée) avant d'afficher quoi que ce soit -- détails et **véritable**
 *   échéance, ou « cette course n'est plus à prendre » si la réponse ne porte pas de
 *   proposition active (jamais des boutons pour une course déjà attribuée ou expirée).
 */
export type ProposalParams =
  | {
      source?: 'realtime';
      rideId: RideId;
      origin: LatLng;
      destination: LatLng;
      amount: number;
      /** Distance de la course (départ -> arrivée), celle qui sert au tarif. */
      distanceMeters: number;
      /** Distance à vide jusqu'au client (D51), à vol d'oiseau -- `null` si le serveur n'a pas
       * pu lire la position du chauffeur au moment de la réservation. */
      distanceToOriginMeters: number | null;
      /** ISO 8601 -- le serveur seul est juge de l'expiration (L3-07), ce champ n'est
       * qu'indicatif, mais il porte la **véritable** échéance restante, pas trente secondes
       * fraîches. */
      expiresAt: string;
      /** Émission d'origine de la proposition -- signalée au serveur quand l'écran s'est
       * réellement affiché (`proposal.seen`, L7-04 critère 4). */
      emittedAt: string;
      /** Repère laissé par le client (« devant la pharmacie »), `null` s'il n'en a pas laissé. */
      thirdParty?: boolean;
      pickupNote: string | null;
      /** L'heure du SERVEUR à l'envoi (enveloppe de `proposal.new`, ou `serverTime` de
       * `session.synced`) : le compte à rebours se mesure sur elle, jamais sur l'horloge du
       * téléphone, qui peut dériver de plusieurs minutes. */
      serverNow: string;
    }
  | {
      source: 'notification';
      rideId: RideId;
      /** Échéance portée par la notification, si elle en portait une -- `null` sinon. Sert un
       * premier compte à rebours en attendant la revalidation ; la véritable échéance vient de
       * `session.synced.activeProposal`. */
      expiresAt: string | null;
    };

/**
 * Passée du panneau de proposition au panneau de course (L6-13) : la course en cours a besoin des
 * points (itinéraire, phases) et du montant (transmis ensuite à `Settlement`). Rien n'est relu
 * depuis un abonnement -- `proposal.new` a déjà tout porté, le panneau de proposition le fait
 * suivre.
 */
export type ActiveRideParams = {
  rideId: RideId;
  origin: LatLng;
  destination: LatLng;
  /** Montant dû, transmis tel quel à `Settlement` -- l'app ne le recalcule jamais (invariant 3). */
  amount: number;
  /** Distance de référence de la course (celle du tarif) -- voir `apps/driver/src/ride/completion.ts`. */
  distanceMeters: number;
  /**
   * D42 (2 septembre, amoa/questions/REPONSES-2026-09-02.md §1, referme
   * `amoa/questions/L6-13.md`) : le numéro du client, porté par `proposal.accepted` --
   * le panneau de proposition le fait suivre ici. `null` si l'enregistrement a expiré côté serveur
   * entre la résolution atomique et sa lecture (filet D30), ou si la reprise passe par le
   * filet `session.synced` plutôt que par `proposal.accepted` lui-même (rien à faire suivre
   * dans ce cas -- absent, jamais inventé). Effacé à `Settlement` : n'y figure jamais.
   */
  thirdParty?: boolean;
  clientPhoneNumber: string | null;
  /** Repère du client, montré pendant l'approche et sur place ; `null` s'il n'en a pas laissé. */
  pickupNote: string | null;
  /**
   * Course directe (27 novembre) : le nom que le chauffeur a saisi pour un client pris dans la rue.
   * Absent ou `null` pour une course de l'app -- dont le chauffeur ne connaît jamais le nom (D80).
   * Le panneau s'en sert pour taire ce qui suppose un client équipé : messages, « client absent ».
   */
  directClientName?: string | null;
};

/** Une course directe que le serveur vient de créer -- elle s'ouvre sur la carte, « Sur place ». */
export type DirectRideStart = {
  ride: ActiveRideParams;
  /** Délai « client absent » du serveur, porté tel quel jusqu'au panneau (jamais affiché ici). */
  noShowGraceSeconds: number;
};

/**
 * Arborescence de l'app Chauffeur (L6-00) : un écran permanent (Home) -- la carte, où se déroule
 * toute la course : proposition, approche, « sur place », trajet (`rideFlow/`) -- plus les écrans
 * qui n'ont pas besoin de la carte. La fin de course bascule vers `Settlement` par `reset()`
 * (`./transitions.ts`) : un retour ne doit pas rouvrir une course déjà terminée.
 */
export type DriverParamList = {
  /** `proposal` : l'app a été ouverte (ou ramenée au premier plan) depuis la notification d'une
   * proposition -- la carte l'affiche, après revalidation auprès du serveur (L7-04). */
  Home: { proposal?: ProposalParams; directRide?: DirectRideStart } | undefined;
  /** `direct` : course directe (27 novembre) -- son client n'a pas de compte, il ne se note pas. */
  Settlement: { rideId: RideId; amount: number; direct?: boolean };
  /** « Ma caisse » (L5-07) : recette encaissée du jour, graphique d'activité et, sous lui, les
   * courses de la période choisie (29 novembre, à la place du solde à remettre retiré). Ouvert
   * par la tuile de l'accueil et depuis le profil. */
  Cash: undefined;
  /** Profil (2 novembre) : ouvert par l'avatar en haut à droite de la carte -- priorité,
   * parrainage, « Mes courses », documents, déconnexion. */
  Account: undefined;
  /** « Mes courses » (2 novembre) : l'historique du chauffeur, où il pose ou corrige la note
   * donnée à chaque client. */
  RideHistory: undefined;
  /** « Ma priorité » (19 novembre) : ouverte depuis la carte et depuis le profil. */
  Priority: undefined;
  /** « Courses acceptées » : le journal des points de course (+1 / −1). */
  RidePoints: undefined;
  /** « Note des clients » : le calcul des points de note, sans la liste des avis. */
  StarPoints: undefined;
  /** « Course directe » (27 novembre) : le chauffeur saisit un client rencontré dans la rue --
   * destination, arrêts, nom ; le prix vient du serveur. Ouverte depuis la carte, au repos. */
  DirectRide: undefined;
  /** « Parrainer un client » (28 novembre) : code, QR code, filleuls et primes. Ouvert depuis le profil. */
  Referral: undefined;
  /** « Argent » (28 novembre) : recette du jour choisi, dernières commandes, accès au solde.
   * Ouvert par le bouton « Solde » de la carte. */
  Money: undefined;
  /** « Solde » (28 novembre) : solde, fonds disponibles, limite, demandes de recharge et de
   * retrait, historique des opérations. Ouvert depuis la carte « Solde » d'`Money`. */
  Wallet: undefined;
  /** « Pour passer en ligne » (1er décembre) : ce qui bloque le passage en ligne, une action par
   * ligne. Ouvert par la barre rouge de l'accueil et par la bascule grisée. */
  OnlineChecklist: undefined;
  /** Paramètres (20 décembre) : apparence, sonnerie, revenus masqués, bulle, cache de la carte,
   * pages légales, version. Ouverts depuis le profil. */
  Settings: undefined;
  /** « Mes documents » (20 décembre) : les pièces et leur état, ouvert depuis le profil. */
  MyDocuments: undefined;
  /** « Supprimer mon compte » (20 décembre) : une demande, traitée par l'agence. */
  DeleteAccount: undefined;
  /** « Ma moto » (20 décembre) : la moto affectée, son assurance, ses signalements. */
  MyBike: undefined;
  /** « Signaler un problème » sur la moto (20 décembre). */
  ReportBikeProblem: undefined;
  /** « Aide » (20 décembre) : joindre l'agence, questions fréquentes. */
  Help: undefined;
  /** « Se former » (21 décembre) : les fiches de formation rédigées par l'agence. */
  Training: undefined;
  /** « Signaler un problème » sur une course passée (20 décembre), depuis « Mes courses ». */
  RideReport: { rideId: string; rideLabel?: string };
};

/**
 * Chauffeur dont le dossier n'est pas (ou plus) approuvé -- `pending` explicitement (spécification
 * L6-00), et par défaut-refus tout statut qui n'est pas `approved` (`rejected`, `suspended`, ou
 * inconnu tant que `AuthClient.restore()` n'a pas encore été rafraîchi, voir
 * `src/navigation/index.tsx`).
 *
 * Parcours d'inscription (L6-15) : profil, dépôt des pièces, écran d'attente. L'écran d'entrée
 * se calcule à l'ouverture depuis l'état serveur (`resolveOnboardingRoute`, `screens/onboarding/
 * state.ts`) -- c'est ce qui rend le parcours reprenable après une fermeture (critère 1).
 * `Documents` peut porter `focusType` quand on y revient pour renvoyer une pièce précise.
 *
 * `Rejected` (amoa/questions/REPONSES-2026-09-04.md §2) : dossier refusé globalement (`rejected`
 * ou `suspended`), avec son motif et le chemin pour corriger -- distinct de `Pending`
 * (« en cours de validation », rien à faire) et de `Documents` (« il manque telle pièce »),
 * parce que les trois situations n'appellent pas la même action.
 */
export type DriverOnboardingParamList = {
  Profile: undefined;
  Documents: { focusType?: 'license' | 'id_card' } | undefined;
  Pending: undefined;
  Rejected: undefined;
};

export type AuthParamList = {
  SignIn: undefined;
};
