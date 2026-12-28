# Google Play — signature et bundles

Avant diffusion de la branche du 28 décembre, contrôler [la notice tiers proposée, les flux Data Safety et les demandes sans compte](../../amoa/questions/TIERS-SELECTEUR.md). La déclaration Play Console n’a pas été modifiée.

Console : compte développeur personnel « THC IT ». Deux fiches : **Babana** (`cm.babana.client`)
et **Babana Pro** (`cm.babana.driver`).

## Clés d'envoi

Une clé d'envoi par app, créée le 2 décembre 2026, **hors dépôt** (invariant 5) :

```
../babana-secrets/android-signing/      (700, à côté du dépôt babana_cm)
├── client-upload.jks   client.properties    (600)
└── driver-upload.jks   driver.properties    (600)
```

Chaque `.properties` porte `storeFile` (relatif au dossier), `storePassword`, `keyAlias`,
`keyPassword`. Keystores PKCS12, RSA 4096, valides jusqu'en 2054.

Ce sont des clés **d'envoi**, pas de signature finale : Play App Signing re-signe avec sa propre
clé. Une clé d'envoi perdue se remplace par une demande au support Play, avec délai — le dossier
se sauvegarde quand même, hors de ce poste (gestionnaire de mots de passe ou coffre chiffré).

| App | Alias | SHA-1 du certificat d'envoi |
|---|---|---|
| Babana | `client-upload` | `FD:2B:45:30:57:E6:58:05:41:E9:B9:CD:8D:ED:4B:05:67:CD:F7:A3` |
| Babana Pro | `driver-upload` | `8C:D1:08:6E:8A:E2:92:E7:1C:9F:24:9B:21:45:BA:2B:EC:99:11:B7` |

Les empreintes ne sont pas des secrets. À reporter, avec celles de la clé de signature Play
(Console → Test et publication → Intégrité de l'app), dans les restrictions de la clé Google Maps
Android (clé A) — sinon la carte reste blanche dans les builds installés depuis Play.

## Construire

`build.gradle` des deux apps : sans `BABANA_ANDROID_SIGNING_DIR`, la release reste signée en debug
(APK du serveur de dev, `infra/devserver/README.md`) et `bundleRelease` échoue ; avec, la release
est signée par la clé d'envoi. `versionCode` / `versionName` viennent de `BABANA_VERSION_CODE` /
`BABANA_VERSION_NAME` (1 / 1.0 par défaut) — Play refuse un `versionCode` déjà envoyé.

Pour le serveur de dev (variables de carte : tableau de `infra/devserver/README.md`) :

```bash
set -a; . ~/.config/babana/devserver-google-keys.env; set +a
BABANA_ANDROID_SIGNING_DIR="$PWD/../../babana-secrets/android-signing" BABANA_VERSION_CODE=1 \
BABANA_API_URL=https://api.babana.dev BABANA_REALTIME_WS_URL=wss://api.babana.dev/rt/ws \
BABANA_MAPS_SEARCH_URL=https://places.googleapis.com/v1/places:searchText \
BABANA_MAPS_GEOCODE_URL=https://maps.googleapis.com/maps/api/geocode/json \
BABANA_MAP_TILE_URL= BABANA_ROUTING_URL=https://router.project-osrm.org \
BABANA_PRIVACY_URL=https://babana.dev/politique-de-confidentialite BABANA_TERMS_URL=https://babana.dev/cgu \
make android-bundles
```

**Depuis la version 3 (6 décembre) : OpenStreetMap seul**, ni carte ni recherche Google. Même
commande sans clé Google ni adresses Google, avec les tuiles et la recherche OpenStreetMap :

```bash
BABANA_ANDROID_SIGNING_DIR="$PWD/../../babana-secrets/android-signing" \
BABANA_VERSION_CODE=3 BABANA_VERSION_NAME=1.2 \
BABANA_API_URL=https://api.babana.dev BABANA_REALTIME_WS_URL=wss://api.babana.dev/rt/ws \
BABANA_PRIVACY_URL=https://babana.dev/politique-de-confidentialite BABANA_TERMS_URL=https://babana.dev/cgu \
BABANA_MAP_TILE_URL='https://tile.openstreetmap.org/{z}/{x}/{y}.png' \
BABANA_MAP_TILE_ATTRIBUTION='© OpenStreetMap' \
BABANA_OSM_PLACES_URL=https://photon.komoot.io \
BABANA_ROUTING_URL=https://router.project-osrm.org \
make android-bundles
```

Les trois services sont publics, sans garantie de service ni engagement de volume : acceptables
pour le test fermé (12 testeurs), à remplacer par des services choisis (ou hébergés) avant la
production. La navigation reste un lien vers l'app de guidage du téléphone.

Depuis SETTINGS (20 décembre), le script refuse un build sans `BABANA_PRIVACY_URL` et
`BABANA_TERMS_URL` en https (pages légales ouvertes depuis les Paramètres des deux apps).

Résultat : `dist/android/babana-{client,driver}-<versionCode>.aab`. Le script refuse une adresse
non chiffrée, vérifie que le bundle JS contient l'hôte d'API demandé et que le `.aab` est signé
par la clé d'envoi attendue. Chaque app est construite avec un `TMPDIR` neuf : le cache Metro ne
tient pas compte de l'environnement, et des Metro de développement peuvent tourner en même temps.
Le bundle JS est toujours refait (`createBundleReleaseJsAndAssets --rerun`) et le script refuse
un bundle qui ne l'aurait pas été : Gradle ne suit pas `packages/*`, et a repris le 7 décembre
le JS de la version 3 dans la version 4 de Babana Pro (correctif dans `@babana/maps` seul).
