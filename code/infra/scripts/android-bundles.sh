#!/bin/sh
# Construit les deux .aab Google Play (Babana et Babana Pro), signés avec la clé d'envoi
# (2 décembre, code/docs/play-store.md), dans dist/android/.
#
# Prérequis, tous dans l'environnement (rien n'est codé ici, invariant 5) :
#   BABANA_ANDROID_SIGNING_DIR  dossier hors dépôt : client.properties, driver.properties, .jks
#   BABANA_API_URL              https:// obligatoire -- un bundle Play ne parle jamais en clair
#   BABANA_REALTIME_WS_URL      wss:// obligatoire
#   BABANA_VERSION_CODE         entier strictement croissant à chaque envoi sur Play
#   BABANA_VERSION_NAME         version lisible (1.9), affichée en bas des Paramètres
#   BABANA_PRIVACY_URL          politique de confidentialité (Paramètres ; exigée par Play)
#   BABANA_TERMS_URL            conditions d'utilisation (Paramètres)
#   et les variables de carte de chaque app (tableau de infra/devserver/README.md).
set -eu

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="$ROOT/dist/android"

fail() { echo "android-bundles: $*" >&2; exit 1; }

[ -n "${BABANA_ANDROID_SIGNING_DIR:-}" ] || fail "BABANA_ANDROID_SIGNING_DIR absent"
case "${BABANA_API_URL:-}" in https://*) ;; *) fail "BABANA_API_URL doit être en https:// (reçu : '${BABANA_API_URL:-}')" ;; esac
case "${BABANA_REALTIME_WS_URL:-}" in wss://*) ;; *) fail "BABANA_REALTIME_WS_URL doit être en wss:// (reçu : '${BABANA_REALTIME_WS_URL:-}')" ;; esac
[ -n "${BABANA_VERSION_CODE:-}" ] || fail "BABANA_VERSION_CODE absent (Play refuse un versionCode déjà envoyé)"
[ -n "${BABANA_VERSION_NAME:-}" ] || fail "BABANA_VERSION_NAME absent (affichée dans les Paramètres)"
case "${BABANA_PRIVACY_URL:-}" in https://*) ;; *) fail "BABANA_PRIVACY_URL doit être en https:// (reçu : '${BABANA_PRIVACY_URL:-}')" ;; esac
case "${BABANA_TERMS_URL:-}" in https://*) ;; *) fail "BABANA_TERMS_URL doit être en https:// (reçu : '${BABANA_TERMS_URL:-}')" ;; esac
export BABANA_VERSION_NAME BABANA_VERSION_CODE BABANA_PRIVACY_URL BABANA_TERMS_URL
api_host="$(printf '%s' "$BABANA_API_URL" | sed 's#^https://##; s#/.*##')"

# JDK 17.0.6 d'Android Studio sur arm64 : plantage de la JVM pendant le Lint de release
# (infra/devserver/README.md). Sans effet ailleurs.
jvm_args='-Xmx2048m -XX:MaxMetaspaceSize=512m -XX:CompileCommand=exclude,org.jetbrains.uast.kotlin.FirKotlinUastResolveProviderService::resolveSyntheticJavaPropertyAccessorCall'

(cd "$ROOT" && npm run build)
mkdir -p "$OUT"

for app in client driver; do
  props="$BABANA_ANDROID_SIGNING_DIR/$app.properties"
  [ -f "$props" ] || fail "$props introuvable"
  prop() { sed -n "s/^$1=//p" "$props"; }

  # Le cache Metro ignore l'environnement : un config.ts transformé avec d'autres adresses
  # finirait dans le bundle. Un TMPDIR neuf par app isole aussi des Metro de développement
  # en cours, qui écrivent dans le cache partagé.
  build_tmp="$(mktemp -d)"
  touch "$build_tmp/started"
  # `--rerun` (option de tâche Gradle) : le bundle JS est toujours refait, ni « à jour » ni repris
  # du cache de build -- voir la vérification qui suit.
  (cd "$ROOT/apps/$app/android" && TMPDIR="$build_tmp" ./gradlew --no-daemon "-Dorg.gradle.jvmargs=$jvm_args" \
    createBundleReleaseJsAndAssets --rerun bundleRelease)

  # 7 décembre : la version 4 de Babana Pro est sortie avec le JS de la version 3 -- Gradle a jugé
  # la tâche du bundle JS « UP-TO-DATE », ses entrées ne couvrant pas packages/* (le correctif était
  # dans @babana/maps, rien n'avait changé sous apps/driver). Un bundle non régénéré est refusé.
  js="$ROOT/apps/$app/android/app/build/generated/assets/react/release/index.android.bundle"
  [ -n "$(find "$js" -newer "$build_tmp/started" 2>/dev/null)" ] \
    || fail "$app : bundle JS non régénéré par ce build (tâche Gradle jugée à jour) -- il serait celui d'un build précédent"
  rm -rf "$build_tmp"

  aab="$ROOT/apps/$app/android/app/build/outputs/bundle/release/app-release.aab"
  [ -f "$aab" ] || fail "$aab non produit"

  unzip -p "$aab" base/assets/index.android.bundle | grep -a -q "$api_host" \
    || fail "$app : le bundle JS ne contient pas $api_host"

  expected="$(keytool -list -v -keystore "$BABANA_ANDROID_SIGNING_DIR/$(prop storeFile)" \
    -storepass "$(prop storePassword)" -alias "$(prop keyAlias)" | sed -n 's/^[[:space:]]*SHA256: //p')"
  actual="$(keytool -printcert -jarfile "$aab" | sed -n 's/^[[:space:]]*SHA256: //p' | head -1)"
  [ -n "$expected" ] && [ "$expected" = "$actual" ] \
    || fail "$app : signature inattendue (attendu $expected, trouvé ${actual:-aucune})"

  cp "$aab" "$OUT/babana-$app-$BABANA_VERSION_CODE.aab"
  echo "android-bundles: $OUT/babana-$app-$BABANA_VERSION_CODE.aab (clé d'envoi $(prop keyAlias), $api_host)"
done
