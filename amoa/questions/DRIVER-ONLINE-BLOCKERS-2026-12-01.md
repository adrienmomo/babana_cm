# Ce qui bloque le passage en ligne — app Chauffeur, 1er décembre 2026

Demande du maître d'ouvrage : « quand le GPS et la position en arrière-plan ne sont pas actifs, le
chauffeur ne doit pas pouvoir passer en ligne. Tout ce qui bloque le passage en ligne grise le
curseur et le bouton « Course directe ». Une fine barre rouge en haut mène à une page qui liste ce
qu'il faut faire, chaque ligne ouvrant l'action correspondante. » Une capture d'une autre app de
VTC a donné le dessin : barre rouge sous l'heure et la batterie, « Commandes indisponibles » et un
chevron rond blanc ; curseur grisé « Commandes de courses indisponibles… / Corrigez les problèmes ».
Dans la même demande : plus de contour sur les boutons de l'accueil, et le bouton de sécurité en
icône noire sur fond blanc (précision donnée en cours de route, après un premier essai tout noir).

## Ce qui a été fait

- **Serveur.** `babana_driver._online_blockers()` rend **tous** les motifs (dossier, moto,
  assurance, permis, solde, selfie) ; `_check_online_eligibility()` n'en est plus que le premier
  — une seule règle pour la liste et pour le refus du `POST`. Nouvelle route
  `GET /api/v1/drivers/me/availability` → `{ online, blockers: [{ code, message }] }`, au contrat
  (`getAvailability`, `driver.ts`), exercée contre le vrai Odoo par `endpoint-coverage`.
  `code` est une chaîne, pas une énumération : un motif ajouté au serveur s'affiche avec son
  message dans une app plus ancienne au lieu de faire échouer la réponse entière.
- **Téléphone.** `onlineReadiness.ts` ajoute trois motifs que le serveur ne peut pas connaître :
  localisation coupée, position refusée, position en arrière-plan refusée (Android 10+). La
  localisation se lit par une méthode ajoutée au module natif existant (`BabanaOnlineService.
  isLocationEnabled`) ; son changement depuis les réglages rapides arrive par un événement
  (`PROVIDERS_CHANGED`), sans minuterie. Relu aussi au retour sur l'accueil et au retour dans
  l'app.
- **Accueil.** Une liste non vide : barre rouge (la barre d'état prend sa couleur tant que
  l'accueil est à l'écran), curseur remplacé par une piste grisée, « Course directe » grisée ; les
  trois ouvrent « Pour passer en ligne ». **En ligne, le curseur reste actif** : se mettre hors
  ligne est toujours permis, même avec un motif apparu entre-temps. Un refus du serveur au
  glissement relit la liste.
- **« Pour passer en ligne »** (`OnlineChecklistScreen`). Une ligne par motif : réglages de
  localisation, fenêtre de permission (les réglages de l'app après un refus définitif), selfie pris
  sur place, « Solde », profil (documents, moto, dossier). Une ligne réglée disparaît ; liste vide :
  « Tout est en ordre ».

## Vu sur l'émulateur (emulator-5556, app debug)

Position en arrière-plan refusée et selfie dû au départ : barre, piste grisée et « Course
directe » grisée comme sur la capture. Localisation coupée par `cmd location` pendant que la page
était ouverte : la ligne est apparue seule. Chaque ligne essayée : réglages de localisation
ouverts, selfie pris puis ligne disparue, page de permission Android ouverte, « Toujours
autoriser » → « Tout est en ordre » ; retour sur la carte : barre partie, curseur vert, barre
d'état normale. Bouton de sécurité vérifié après la précision.

## Tests

Odoo : `test_driver_online_blockers.py` (5), plus les suites selfie et solde (25 au total, 0
échec). App Chauffeur : `onlineReadiness.test.ts` (12), `OnlineChecklistScreen.test.tsx` (7),
3 de plus dans `AvailabilityToggle.test.tsx`, 7 de plus dans `HomeScreen.test.tsx` — 508 au
total. Dans `HomeScreen.test.tsx`, le test « relu au retour sur l'accueil » ne réveillait que le
premier écouteur `focus` ; il les réveille désormais tous, comme la navigation réelle — la valeur
attendue n'a pas changé.

`make test` complet, deux constats qui ne viennent pas de ce lot :

- **`config/app-names.test.ts` est rouge avant ce lot** (vérifié en mettant le lot de côté) : le
  nom sous l'icône iOS (`LaunchScreen.storyboard`) ne correspond plus. Non corrigé ici.
- **Seize tests de `concurrency/`, `e2e/` et `http-contract/` ont échoué une fois**, tous sur un
  chauffeur « jamais apparu dans nearby.drivers ». `dispatch-replay` seul : vert ; la suite
  d'intégration relancée en entier : 107 verts, seuls les deux tests de noms ci-dessus restent
  rouges. Une interférence entre fichiers lancés en parallèle — un test instable, donc un défaut à
  traiter dans sa propre tâche. Le web, `bootstrap`, nginx et la résilience (3/3) : verts.

## À arbitrer

- **Je propose D-suivant** : « Le passage en ligne exige, côté téléphone, la localisation activée
  et la position autorisée en arrière-plan (Android 10+) ; l'app grise la bascule et liste les
  actions. Les motifs du serveur sont listés par `GET /drivers/me/availability`, même règle que le
  refus. » Elle resserre L6-05 (« un refus ne bloque jamais l'app ») : refuser l'arrière-plan
  n'empêche plus d'ouvrir l'app, mais empêche désormais de passer en ligne.
- **iOS** : aucun motif du téléphone n'est lu (pas de module natif ; voir `L6-05.md`). Un iPhone
  n'est donc jamais bloqué par l'app — seul le serveur décide.
- **Pendant une course**, la barre n'apparaît pas (rien ne doit détourner du déroulé). Une
  localisation coupée en pleine course n'est donc pas signalée par cet écran — à décider si elle
  doit l'être.
- La ligne « assurance expirée » ouvre le profil, qui ne montre pas l'assurance (elle se renouvelle
  à l'agence) ; le message du serveur dit quoi faire.
