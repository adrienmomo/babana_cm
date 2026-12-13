# PROFILE-PHOTO — la photo de profil : changée par le client et le chauffeur, montrée pendant la course, exigée du chauffeur (13 décembre 2026)

Demandes du maître d'ouvrage :
1. « Drivers and client should be able to edit their profile photo. »
2. (en cours de route) « And those pictures should be made available during rides. Drivers Must
   have a profile photo to access rides. »

## Constat (avant)

- **Client** : aucun moyen de donner une photo. `photoUrl` ne venait que de la photo Google, à la
  seule connexion Google (que plus aucune app n'utilise) ; `GET /me` renvoyait `null`.
- **Chauffeur** : « Changer ma photo » existait (15 novembre), caché dans « Mes documents », et la
  nouvelle photo attendait la validation de l'agence. Mais son propre avatar ne la montrait jamais
  (`photoUrl` toujours `null` pour un chauffeur).
- **Pendant la course** : le client voyait déjà la photo validée de son chauffeur
  (`ride.assigned`) ; le chauffeur ne voyait rien de son client.
- Un chauffeur approuvé avant le 15 novembre pouvait rouler sans photo : seule l'approbation du
  dossier l'exigeait, pas le passage en ligne.

## Fait

**Règles retenues** (à confirmer, voir « Propositions ») :
- La photo du **client** vaut tout de suite : seuls lui et le chauffeur de sa course la voient.
- La photo du **chauffeur** reste validée par l'agence (règle du 15 novembre) : c'est celle que voit
  le client, et celle à laquelle l'agence compare les selfies. Une nouvelle photo en attente ne
  remplace pas la précédente validée.
- **Pas de course sans photo validée** : nouveau motif `PROFILE_PHOTO_REQUIRED`, dans la règle
  unique du passage en ligne (`_online_blockers`) — donc aussi pour la course directe, et la tâche
  planifiée de conformité met hors ligne (après sa course, jamais pendant) un chauffeur en ligne qui
  n'en a pas. Le message dit si la photo manque ou attend sa validation.
- Le chauffeur voit la photo de son client **de l'acceptation à la fin du trajet**, comme le numéro
  (D42) : rien à la proposition, plus rien après la course.

**Odoo**
- `res.partner.babana_photo_key` : clé de la photo du client sur le stockage privé (jamais exposée ;
  URL signée, `babana.client_photo_url_ttl_seconds`, 3600 s par défaut).
- `POST /api/v1/me/photo` (multipart, mêmes contrôles que les pièces : type réel par signature,
  JPEG ou PNG, plafond `babana.document_max_upload_bytes`) : une écriture, sur le geste du client.
  Un chauffeur : `PHOTO_NOT_EDITABLE` (403).
- `GET /api/v1/rides/{id}/client-photo` : chauffeur affecté seulement ; `{ photoUrl }` en
  `assigned`/`in_progress`, `null` sinon.
- `photoUrl` du profil (`GET /me`, session) : dernière photo validée pour un chauffeur, photo donnée
  pour un client, à défaut la photo Google de la connexion.
- `babana.driver._babana_verified_profile_photo()` / `_babana_photo_url()` : une seule lecture de
  « la dernière photo validée », pour la fiche vue par le client (`internal_profiles.py`), le profil
  du chauffeur, la règle du passage en ligne et la comparaison des selfies au back-office (rendue à
  l'environnement du gestionnaire : l'accès reste vérifié à son nom, D54).
- `make seed` : la cliente de démonstration a une photo (D63), une seule fois.

**Contrats** : `setMyPhoto`, `rideClientPhoto` ; codes `PHOTO_NOT_EDITABLE`,
`PROFILE_PHOTO_REQUIRED` (passage en ligne et course directe) ; `docs/contracts/http-api.md` ;
exercices d'intégration. **`@babana/api-client`** : `createProfilePhotoUploader` (dans un navigateur,
le fichier choisi part tel quel), messages des deux codes.

**App Client** (nouvelle dépendance native : `react-native-image-picker` 8.2.1, celle de l'app
Chauffeur — un nouveau build est nécessaire) : « Ajouter une photo » / « Changer ma photo » sous
l'avatar du profil, appareil photo ou galerie (photo réduite à 1024 px) ; export web : sélecteur de
fichiers (`photoPicker.web.ts`). La photo vaut tout de suite, l'avatar de l'accueil la reprend.
Plafond côté app : `BABANA_PROFILE_PHOTO_MAX_BYTES` (2 Mio par défaut).

**App Chauffeur** : l'avatar montre la photo validée ; « Changer ma photo » passe sous l'avatar
(appareil photo avant, comme avant) ; « Nouvelle photo envoyée : vos clients la verront quand
l'agence l'aura validée. » ; ligne « Ma photo de profil » dans « Pour passer en ligne » (mène au
profil) ; la photo du client en tête du panneau de course, relue au retour du réseau si besoin.

## Tests

Vus rouges puis verts : Odoo `test_me_photo.py` (9), `test_ride_client_photo.py` (6),
`test_driver_online_blockers.py` (+5 : sans photo, photo en attente, nouvelle photo en attente qui
garde la validée, ordre des motifs, mise hors ligne par la tâche de conformité) ; contrats (4) ;
`@babana/api-client` (4) ; Client `photoPicker`, `photoPicker.web`, `AccountScreen` (6) ; Chauffeur
`onlineBlockerActions`, `AccountScreen` (3), `ActiveRidePanel` (4). Écrit avec le code et vert
d'emblée : l'avatar de l'accueil Client après un changement de photo (`AppNavigator`) — l'en-tête se
redessine déjà au retour.

Un test existant modifié : « au montage, la seule requête est la lecture des arrêts »
(`ActiveRidePanel`) admet désormais aussi la lecture de la photo — ce qu'il vérifie (aucune écriture
au montage, invariant 1) ne change pas.

Odoo : suite complète, **1311 tests, 0 échec**. Contrats 171, `@babana/api-client` 111, Client 323,
Chauffeur 560 ; intégration `setMyPhoto`, `rideClientPhoto`, `setMyName` contre Odoo réel ;
`tsc` vert (apps, `test/`) ; `make lint` vert (l'avertissement préexistant de `@babana/maps`).
`make seed` lancé deux fois : la photo de la cliente posée une fois, rien la seconde.

**Test instable possible** : une exécution de `ActiveRidePanel.test.tsx` a échoué une fois (sans
que le nom du test soit capturé), lancée en parallèle de deux `tsc` ; 26 exécutions suivantes vertes,
y compris sous charge. Non reproduit, donc non corrigé — à surveiller.

## Vu sur les émulateurs (13 décembre, OSM ; redémarrés à froid à la demande, DNS rétabli)

- **Chauffeur 711** : avatar = photo validée. Sa photo remise « en attente » dans la base locale :
  « Pour passer en ligne » affiche la ligne photo (« attend sa validation par l'agence ») avant le
  selfie ; le profil montre les initiales, « Changer ma photo » et la note d'attente. Photo prise à
  l'appareil photo de l'émulateur → document `profile_photo` en attente ; validée dans un shell Odoo
  (geste de l'agence) → avatar = nouvelle photo, ligne photo disparue ; selfie pris → « Tout est en
  ordre », passage en ligne.
- **Cliente Awa Test** : « Ajouter une photo » → « Prendre une photo » / « Choisir dans la
  galerie » ; photo de l'appareil photo, puis une image de la galerie : avatar du profil et de
  l'accueil à jour aussitôt.
- **Course** : proposition sans photo du client ; acceptée → la photo de la cliente en tête de
  « En route vers le client » ; côté client, la nouvelle photo du chauffeur sur sa fiche. Course
  annulée ensuite par la cliente.

## Points ouverts

1. **Bouton « Appeler » absent côté chauffeur pour un client inscrit par téléphone** (trouvé ici,
   préexistant) — **corrigé le jour même à la demande du maître d'ouvrage**, voir
   `CLIENT-PHONE-2026-12-13.md` : le chauffeur reçoit désormais le numéro vérifié du client.
2. **Photon (komoot) refuse notre adresse.** Diagnostic : depuis le Mac (adresse publique
   129.0.205.143, « PUBLIC_SUBNET_YAOUNDE_II »), `photon.komoot.io` refuse la connexion sur 443 et 80 ;
   depuis le serveur de dev (Allemagne), il répond 200 en 0,13 s. Le refus arrive après ~1 s, plus
   qu'un aller-retour vers l'Allemagne (0,23 s) : il vient du côté de Photon, pas d'un filtre local ;
   les autres services (tuiles OSM, Nominatim, OSRM, hetzner.com) répondent. Ce n'est donc ni les
   émulateurs ni leur DNS : l'instance publique de Photon refuse notre adresse (sa règle d'usage
   prévoit le blocage des usages intensifs ; l'adresse est peut-être partagée par d'autres abonnés).
   **Risque pour les vrais téléphones** : un client sur le même réseau serait refusé de la même façon.
   Options : passer la recherche par notre serveur (relais sur le serveur de dev, puis production),
   ou héberger notre propre Photon (Cameroun seulement : quelques Go). À décider.
3. Les anciennes photos d'un client restent sur le stockage (plus rien ne les désigne), comme les
   pièces remplacées d'un chauffeur.
4. Le chauffeur ne voit que la photo de son client, pas son nom — conformément à D80.

## Propositions

- Je propose D-suivant : la photo du client vaut sans validation (vue de lui seul et du chauffeur de
  sa course, de l'acceptation à la fin du trajet) ; celle du chauffeur reste validée par l'agence,
  et sans photo validée, pas de course (`PROFILE_PHOTO_REQUIRED`, y compris course directe et mise
  hors ligne par la tâche de conformité).
- Conséquence à décider : les chauffeurs approuvés **avant le 15 novembre** sans photo validée
  seront bloqués (et mis hors ligne après leur course) dès le déploiement — l'agence doit valider
  leurs photos avant, ou ils doivent en déposer une.

## Déploiement

Serveur de dev : `-u babana` (nouveau champ `res.partner.babana_photo_key`). Apps : un **nouveau
build des deux apps** (le Client gagne un module natif). Ordre indifférent : une app ancienne ignore
les nouveaux champs ; une app nouvelle sur un serveur ancien n'aura pas la photo du client
(`POST /me/photo` absent → message d'échec d'envoi).

Données locales modifiées : chauffeur 711 — nouvelle photo (émulateur) validée, ancienne photo de
démonstration revalidée ; cliente Awa Test — photo ; Nadège Eloundou — photo de démonstration (seed).
