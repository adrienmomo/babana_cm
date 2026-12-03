# PLAY-STORE — signature d'envoi et bundles Google Play (2 décembre 2026)

## Fait

- État de la console relevé : Babana et Babana Pro existent en brouillon. Internal testing a un
  « Untitled release » en brouillon ; App content et fiche Play non commencés ; closed testing
  verrouillé. Production : 12 testeurs opt-in pendant 14 jours, par app (compte personnel).
- Deux clés d'envoi (une par app) créées **hors dépôt**, dans `babana-secrets/android-signing/` (dossier frère du dépôt, déplacé le jour même depuis `~/.config/babana/`),
  avec leurs `.properties`. Empreintes et procédure : `code/docs/play-store.md`.
- `build.gradle` des deux apps : release signée avec la clé d'envoi quand
  `BABANA_ANDROID_SIGNING_DIR` est posée, sinon clé debug comme avant (APK du serveur de dev
  inchangés) ; `bundleRelease` sans clé échoue. `versionCode`/`versionName` depuis
  `BABANA_VERSION_CODE`/`BABANA_VERSION_NAME`.
- `make android-bundles` (`infra/scripts/android-bundles.sh`) lancé de bout en bout (D62) :
  `dist/android/babana-client-1.aab` et `babana-driver-1.aab`, pointant sur `api.babana.dev`,
  signature vérifiée contre chaque keystore. Gardes vérifiées : clé absente, `http://`,
  `versionCode` absent, `.properties` introuvable.
- Le script donne à chaque build un `TMPDIR` neuf au lieu de vider le cache Metro : des Metro de
  développement tournaient pendant la construction.

## Non fait / à décider

- **Sauvegarde des clés d'envoi** hors de ce poste : à faire par l'utilisateur.
- **Clé Google Maps A** : restreinte à l'empreinte debug. Y ajouter les SHA-1 d'envoi et celles de
  la clé de signature Play une fois Play App Signing activé, sinon carte blanche depuis Play.
- **Permissions du chauffeur** : toutes utilisées (`RECORD_AUDIO` par le centre de sécurité,
  `SYSTEM_ALERT_WINDOW` par la bulle flottante) ; aucune à retirer. Textes de déclaration prêts
  à coller : `code/docs/play-store-declarations.md`. Reste : la vidéo de localisation en
  arrière-plan.
- **Divulgation de la position en arrière-plan** (exigée par Play avant la boîte système) : posée
  dans l'app chauffeur, carte « Pour passer en ligne » et justification système, test
  `backgroundLocationDisclosure.test.ts` (rouge avant, vert après). Écran ouvert sur l'émulateur,
  permission retirée puis rendue. Bundles version 1 reconstruits avec ce texte.
- **Enregistrements audio** : aucune durée de conservation ni suppression prévue côté serveur.
  Le formulaire Data safety la demande, et c'est à arbitrer.
- **Politique de confidentialité** : aucune page publiée ; exigée par Play.
- `make secrets-scan` est rouge **avant ce changement** : faux positif sur `collapse_key` dans
  `babana_driver_wallet_request.py` (commit cfc13fd, 29 novembre). Non traité ici.
- `make test` non relancé : aucun code TS/Python touché, seulement la configuration Gradle, couverte
  par les deux builds release ci-dessus.

## 3 décembre — zoom d'ouverture des cartes

- Zoom relevé sur l'app Chauffeur (émulateur, carte Leaflet, par les tuiles chargées) : **17**,
  réglé à la main. Défauts précédents : Leaflet 15, Google JS 16, Google natif une étendue de
  0,01° (≈ 15,75).
- Demande du maître d'ouvrage : 17 par défaut dans les deux apps. Une seule constante,
  `packages/maps/src/defaultZoom.ts`, utilisée par les trois fournisseurs ; le natif passe de
  `initialRegion` (degrés) à `initialCamera` (zoom). Tests rouges d'abord dans les trois suites,
  puis verts ; apps Client et Chauffeur relancées sur les émulateurs, zoom 17 relu en direct.
- Non vu : le fournisseur Google natif sur un appareil (les émulateurs de dev servent Leaflet).
  À regarder sur le prochain bundle Play, qui en a besoin pour la carte Google.
- Les bundles version 1 déjà envoyés ouvrent encore à l'ancien zoom ; ce changement part avec la
  version 2.
