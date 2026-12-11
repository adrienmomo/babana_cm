# DRIVER-POSITION — position lue en continu, moto grise hors ligne, localisation rallumée prise aussitôt, réouverture sur la dernière position (11 décembre 2026)

Demandes du maître d'ouvrage, dans l'ordre :
1. « Even when the driver is offline his position should show on the map with a grey biker icon »
2. « The position is not being sent to the apps (client/driver) instantly when the gps is
   activated. I've activated my gps for 5+ min and still not getting the map update »
3. « The rider position should be read and printed all the time on the phone but should be sent
   as already specified » — compris comme le chauffeur (le « rider » de la moto) : l'affichage lit
   toutes les positions, l'envoi garde ses règles (L6-05).
4. « When the driver app is in background the position is reset when the app is reopened. The
   driver position should continuously be streamed when the app is in background. The apps should
   reopen with the last user position but the server should only receive fresh positions from
   gps. The icon can stay grey until a fresh position is obtained »

## Ce qui ne marchait pas (reproduit sur les émulateurs avant de toucher au code)

- **Client** : localisation coupée à l'ouverture, refus de la fenêtre Google, puis localisation
  allumée depuis les réglages rapides : 40 s plus tard, l'accueil disait toujours « La
  localisation du téléphone est coupée. » Rien ne redemandait la position (une seule demande, à
  l'ouverture).
- **Chauffeur hors ligne** : même scénario, aucune moto 40 s après. La position ne venait que
  d'une lecture à l'ouverture et des relevés de la capture — et la capture ne tourne qu'en ligne.
- Chauffeur en ligne : la capture relançait son abonnement GPS au relevé suivant (jusqu'à 15 s
  immobile) ; la carte ne bougeait qu'à la cadence d'envoi.

## Fait

**`@babana/maps`** — `MapMarker.inactive` : un repère « à l'arrêt » garde sa forme, en gris
(`MAP_MARKER_INACTIVE_COLOR` = `#94A3B8`, distinct du gris du casque de la moto). Les trois
fournisseurs : Google (repère natif refait quand l'état change), Leaflet (le même repère,
recoloré par `setIcon` au seul changement d'état), web.

**Chauffeur**
- **Un seul abonnement GPS** (`location/watcher.ts`) sert la capture et, désormais, l'affichage :
  `watchPhonePosition` livre chaque position du système à la carte, en ligne comme hors ligne.
  Hors ligne, l'abonnement reste ouvert pour l'affichage seul (cadence immobile, sans filtre de
  distance), tant que l'accueil est à l'écran et l'app au premier plan. **Rien de ce qui part ne
  change** : la capture (`tracker.ts`) garde sa cadence, n'envoie qu'en ligne ou en course, et
  n'envoie que ses propres relevés du GPS.
- **Localisation rallumée** : le module natif existant (`BabanaOnlineService`,
  `BabanaLocationProvidersChanged`, déjà utilisé par la liste « Commandes indisponibles ») sert un
  `onLocationEnabled` qui ne prévient qu'au passage de coupée à allumée. La capture réveille alors
  l'abonnement GPS tombé (`watcher.wake`) et, en ligne, relève et envoie sur-le-champ au lieu
  d'attendre la cadence (sans lancer un second relevé si l'un attend déjà).
- **Moto grise** : `useDriverPosition` (nouveau) donne à l'accueil `position`, `live` (la position
  part au serveur : en ligne ou en course) et `fresh` (elle vient du GPS depuis l'ouverture). La
  moto est grise tant que la position n'est pas à la fois `live` et `fresh`.
- **Dernière position** (`location/lastPosition.ts`) : chaque position fraîche est gardée sur le
  téléphone (au plus une fois par `LAST_POSITION_SAVE_INTERVAL_MS`, 30 s par défaut, et au passage
  en arrière-plan) ; l'accueil rouvre dessus, moto grise, jusqu'à une position fraîche. Jamais lue
  par la capture, donc jamais envoyée. Effacée à la fin de la session (déconnexion, session
  révoquée).
- En ligne, les relevés de la capture continuent en arrière-plan et tiennent la position de
  l'accueil à jour ; hors ligne, la position n'est plus « fraîche » au retour de l'arrière-plan.

**Client**
- `LocationSettingsModule.kt` émet `BabanaLocationProvidersChanged` (même récepteur que
  l'app Chauffeur). `location.ts` : `onLocationEnabled` (même règle) et l'option `justEnabled` (les
  nouveaux essais du premier relevé, comme après la fenêtre « activer »). L'accueil cherche la
  position dès que la localisation s'allume, si le départ manque encore — sans geste du client,
  donc jamais les réglages.
- **Dernière position** (`lastPosition.ts`) : gardée à chaque position fraîche ; l'accueil rouvre
  la carte dessus, épingle grise « Dernière position connue », « Départ à préciser ». **Ni départ ni
  envoi** : le départ d'une course et le centre des motos proches ne viennent que d'une position
  fraîche du GPS. Effacée à la fin de la session. Une position gardée lue après une position
  fraîche ne ramène jamais la carte en arrière (défaut trouvé par test, vu rouge puis corrigé).

## Tests

Vus rouges puis verts : `@babana/maps` (Google, Leaflet, web : repère gris, recoloré en ligne) ;
`watcher.test.ts` (`wake`, abonnés d'affichage) ; `tracker.test.ts` (localisation rallumée en
ligne, relevé en attente, hors ligne, abonnés d'état) ; `useDriverPosition.test.tsx` ; accueil
Chauffeur (moto grise hors ligne, couleur en ligne) ; `lastPosition.test.ts` (Chauffeur et
Client) ; `location.test.ts` Client (`justEnabled`, `onLocationEnabled`) ; accueil Client
(position cherchée à l'allumage, réouverture sur la position gardée, course entre les deux).
Écrits avec leur code, verts d'emblée : `locationSwitch.test.ts` (Chauffeur), et le test d'accueil
Chauffeur « réouverture : moto grise même en ligne ».

Deux tests existants de l'accueil Chauffeur reçoivent leurs positions par `watchPhonePosition` au
lieu des relevés envoyés (« la position suit chaque position du téléphone », « pendant la course,
la carte suit le chauffeur ») : la demande 3 change la source de l'affichage, pas ce que ces tests
vérifient (la carte suit le chauffeur, sans second GPS).

`@babana/maps` 163, Client 297, Chauffeur 551 tests verts ; `make lint` vert (un avertissement
préexistant dans `@babana/maps`) ; `tsc` vert. `make test` non relancé en entier (reliquats Redis
locaux des scénarios de concurrence, effacement en attente d'accord).

## Vu sur les émulateurs (11 décembre, OSM et Photon)

Les deux émulateurs ont perdu leur résolution de noms pendant la séance (tuiles OSM et Photon
injoignables, piège connu ; un redémarrage à froid le règle, non fait sans accord). Les repères
s'affichent sur une carte sans tuiles ; les libellés de départ sont des coordonnées.

- **Chauffeur** (hors ligne, `Commandes indisponibles`) : moto grise à sa position. GPS déplacé
  (4.0990, 9.7450) : la position gardée sur le téléphone le suit — la carte lit bien les positions
  hors ligne. Relance GPS coupé : moto grise à la position gardée (après ~20 s, le temps que la
  page de carte se charge sans réseau). GPS allumé depuis l'extérieur : position fraîche prise en
  **~2 s** (gardée : 4.101, 9.748).
- **Client** : relance GPS coupé, fenêtre refusée : carte sur la position gardée, épingle grise,
  « Départ à préciser ». GPS allumé depuis l'extérieur : **départ trouvé en ~6 s**, épingle bleue.
- Une fois, juste après l'allumage, l'épingle Client est restée hors de la vue (carte agrandie,
  tuiles mises à l'échelle) : la page de carte n'avait pas fini de se charger sans réseau
  (Leaflet vient de `unpkg.com`, servi du cache) et les mises à jour attendent sa fin de
  chargement. Non reproduit une fois la page chargée ; à revoir après un redémarrage à froid.

## Diffusion en arrière-plan, chauffeur en ligne (vérifié)

Le chauffeur local (711, Emmanuel Ndoumbè, émulateur 5556) était bloqué par un selfie « en
attente » pris le jour même : approuvé dans la base de développement locale (`odoo shell`,
`action_approve` puis `_babana_release_compliance_hold`, procédure des vérifications de dev). Le
serveur le tenait déjà en ligne : l'app s'est alignée (`session.synced`), moto turquoise.

- App en arrière-plan (lanceur au premier plan), GPS déplacé de (4.101, 9.748) à (4.103, 9.750) :
  la position du chauffeur côté temps réel (`babana:driver:position:<id>`, Redis) est passée à la
  nouvelle en **~5 s**, puis `capturedAtMs` a avancé toutes les 5 s pendant une minute (cadence
  « en mouvement »). La diffusion continue donc en arrière-plan, comme D84 le prévoit (service de
  premier plan et tâche JS `BabanaDriverOnline` qui garde les minuteurs actifs) — aucun changement
  de code nécessaire pour ce point.
- Retour au premier plan : la moto, turquoise, est déjà à la position courante (2 s après) — plus
  de « remise à zéro » : en ligne, les relevés de la capture tiennent la position de l'accueil à
  jour en arrière-plan ; et après un arrêt du processus, l'accueil rouvre sur la dernière position
  gardée.
- Le « reset » signalé par le maître d'ouvrage venait de la version installée : la position de
  l'accueil n'était gardée nulle part, et un accueil remonté (processus arrêté par Android)
  repartait du centre de Douala jusqu'au premier relevé.
