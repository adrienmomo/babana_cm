# FAVORITE-PLACES — adresses enregistrées du client (20 décembre 2026)

Lot 3 de la feuille de route du 20 décembre : « Maison », « Travail » et des lieux nommés, chacun
avec un **repère** — à Douala, « portail bleu après la boulangerie » guide mieux le chauffeur
qu'une adresse. Sur le modèle des raccourcis de Yango, Uber et Bolt.

## Fait

**Serveur**

- Nouveau modèle `babana.client.place` (client, type `home`/`work`/`other`, nom, lieu,
  coordonnées, repère). Une seule Maison et un seul Travail : en enregistrer un nouveau remplace
  l'ancien. Le nombre d'autres lieux est plafonné par `babana.client_places_max` (10 par défaut,
  **Paramètres › Babana › Adresses du client**, invariant 5).
- `GET /me/places` (Maison, Travail, puis les autres) ; `POST /me/places` (201, ou
  `PLACES_LIMIT_REACHED` 409) ; avec `id`, **modifie** le lieu en place (200, ni remplacement ni
  plafond — modifier à 10/10 reste possible) ; `POST /me/places/{id}/delete` (rend la liste ;
  `PLACE_NOT_FOUND` 404 si le lieu n'est pas à l'appelant). Le catalogue ne connaît que GET et
  POST : l'effacement est un POST, comme le client HTTP. Clients seulement : un chauffeur reçoit 401.
- Les adresses sont effacées avec le compte client (`res_users_deletion.py`).
- Contrat `places.ts` (`clientPlaces`, `saveClientPlace`, `deleteClientPlace`), erreurs et messages
  de l'api-client, `docs/contracts/http-api.md`. Matrice d'habilitations complétée (aucun accès
  direct des comptes d'app ; admin seul en base) — **à relire, L8-02**.
- `make seed` : Maison (avec repère) et « Marché Sandaga » pour le client de démonstration, Travail
  laissé vide pour que la pastille « Ajouter Travail » soit vue aussi. Idempotent.

**App client**

- Accueil : une rangée de pastilles au-dessus des destinations récentes — 🏠 Maison, ★ lieux
  nommés, et « Ajouter Maison » / « Ajouter Travail » en pointillé quand ils manquent. Une adresse
  se touche comme une destination récente : départ connu, **directement l'estimation** ; sinon
  « Votre trajet » sur le départ. Relue à chaque retour sur l'accueil ; hors connexion, rien.
- Profil : « Mes adresses » (après « Mes courses ») — Maison, Travail, les autres, chacune avec son
  lieu et son repère ; toucher modifie, « Supprimer » demande confirmation (`ConfirmDialog`, pas
  d'`Alert`, export web compris) ; « Ajouter une adresse ».
- Enregistrer / modifier : la carte et la recherche de « Ajouter un arrêt », le nom (lieux nommés
  seulement), le repère. **Une nouvelle adresse s'ouvre sur la position du client, déjà
  désignée** : vu sur émulateur, le bouton restait grisé tant qu'on n'avait pas glissé la carte,
  alors qu'on enregistre souvent « Maison » depuis chez soi (test ajouté, vu rouge puis vert). Le
  « vers » qui marque un point approximatif d'une course est retiré du lieu enregistré.

## Points à arbitrer

1. **« Votre trajet »** (le champ d'arrivée ouvert) ne montre pas encore les adresses — seulement
   l'accueil. Facile à ajouter à côté des destinations récentes si souhaité.
2. **Le repère ne voyage pas avec la course** : la course n'a qu'un libellé d'arrivée. Pour que le
   chauffeur voie « portail bleu… », il faudrait un champ de note sur la course (création de
   course, contrat, écran chauffeur) — c'est une décision de modèle, pas prise ici.
3. Le back-office n'a pas de vue des adresses des clients (rien ne l'exige ; elles sont
   personnelles). À dire si l'agence en veut une.

## Vérifications

- Odoo : `test_client_places.py` (8 tests : ordre et remplacement, repère, plafond réglable,
  refus des formes invalides, effacement de ses seuls lieux, modification en place même au plafond
  et refus sur le lieu d'un autre, chauffeur 401, effacement avec le compte) avec les habilitations :
  344/0. Suite complète 1416/0.
- Contrat HTTP réel : `clientPlaces`, `saveClientPlace` (création puis modification),
  `deleteClientPlace` (refus pour un autre client, puis effacement) verts contre Odoo redémarré.
- Apps : écrans d'adresse (5), « Mes adresses » (6), accueil (4), profil (1) ; client 363/363,
  chauffeur 634/634, api-client 111/111, contrats 196/196 ; lint (un avertissement préexistant dans
  `packages/maps/src/routing.ts`) et typecheck verts.
- **Vu sur émulateur** (client, OSM) : pastilles « Ajouter Maison / Ajouter Travail », ajout réel
  de Maison avec repère, pastille « Maison » au retour, « Mes adresses », confirmation de
  suppression (annulée), ajout réel de « Chez maman » après avoir glissé la carte, pastille « Chez
  maman » → estimation directe (300 FCFA). **Back-office** (Chrome sans interface) : bloc
  « Adresses du client » des paramètres.
- Base fraîche : la passe lancée en fin de lot précédent s'est figée (dernière ligne à 10 h 26,
  `Request timed out`, aucun test en échec jusque-là) ; arrêtée, relancée en fin de ce lot.
