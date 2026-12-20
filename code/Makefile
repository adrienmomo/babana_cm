COMPOSE = docker compose -f infra/compose.yaml -f infra/compose.dev.yaml --env-file infra/env/.env

.PHONY: up down logs reset seed seed-drivers client client-app client-web driver test lint typecheck verify secrets-scan firebase-config android-bundles

up:              ## Démarre tous les services et attend qu'ils soient sains
	@test -f infra/env/.env || cp infra/env/.env.example infra/env/.env
	$(COMPOSE) up -d --build --wait --wait-timeout 180
	$(COMPOSE) exec -T minio sh /bootstrap.sh
	@echo "Odoo         http://localhost:8069"
	@echo "API          https://api.localhost"
	@echo "Back-office  https://admin.localhost"
	@echo "Partage      https://localhost/s/<token>"
	@echo "Stockage     https://storage.localhost (API S3 signée uniquement, D64)"
	@echo "MinIO        http://localhost:9001"
	@echo "Mailpit      http://localhost:8025"

down:            ## Arrête tout
	$(COMPOSE) down

reset:           ## Arrête et efface les données
	$(COMPOSE) down -v

logs:            ## Journaux agrégés
	$(COMPOSE) logs -f

seed:            ## Jeu de données de démonstration -- idempotent (D21, amoa/07-demonstration.md)
	# `make up` seul n'installe jamais le module babana (compose.dev.yaml : `odoo --dev=reload`,
	# sans `-i`) : sur une base fraîche il faut donc l'installer avant de semer. `-i` sur un
	# module déjà installé ne fait que recharger le registre -- l'étape reste idempotente. Même
	# `sh -c '... --db_host=...'` que `make test` : `docker compose exec` ne passe pas par
	# l'entrypoint de l'image qui traduit HOST/USER/PASSWORD d'ordinaire.
	$(COMPOSE) exec -T odoo sh -c 'odoo -d babana --stop-after-init --no-http -i babana --db_host="$$HOST" --db_user="$$USER" --db_password="$$PASSWORD"'
	$(COMPOSE) exec -T odoo sh -c 'odoo shell -d babana --no-http --db_host="$$HOST" --db_user="$$USER" --db_password="$$PASSWORD"' < services/odoo/scripts/seed.py

seed-drivers:    ## Tient les chauffeurs semés en ligne, à des positions dispersées (Ctrl-C pour arrêter)
	# Le pool géo-indexé du service temps réel n'a qu'un seul écrivain (D26) : ce compagnon de
	# `make seed` ouvre une connexion WebSocket par chauffeur semé (vrai /auth/google -> WS ->
	# availability.set + position.update), il n'écrit jamais Redis directement.
	node services/realtime/scripts/demo-drivers.mjs

# BABANA_MAPS_SEARCH_URL est lu de process.env au build (transform-inline-environment-variables),
# pas d'un conteneur -- il n'a donc pas de valeur dans infra/env/.env.example (D43 retournée,
# amoa/questions/REPONSES-2026-09-06.md §2) et c'est ici, la configuration de développement, qui
# le pose vers mock-maps (port exposé à l'hôte). Un build de production pose l'adresse Google
# (https://places.googleapis.com/v1/places:searchText, Places API (New)) et sa clé,
# BABANA_GOOGLE_MAPS_API_KEY -- vide en développement, mock-maps n'en consomme aucune.
BABANA_MAPS_SEARCH_URL ?= http://localhost:4001/v1/places:searchText
# Géocodage inverse, même mécanisme (production : https://maps.googleapis.com/maps/api/geocode/json).
BABANA_MAPS_GEOCODE_URL ?= http://localhost:4001/maps/api/geocode/json
BABANA_GOOGLE_MAPS_API_KEY ?=
# Même mécanisme, étendu le 14 septembre à l'adresse de l'API et du service temps réel pour les
# apps natives (D61, amoa/questions/REPONSES-2026-09-14.md §3) : apps/*/config.ts ne retombe plus
# sur le domaine de production en leur absence (un repli plausible se croit, une absence se voit)
# -- c'est donc ici, comme pour BABANA_MAPS_SEARCH_URL, que le développement pose la valeur
# locale, vers l'origine dédiée aux apps natives (infra/caddy/Caddyfile, api.$BABANA_DOMAIN).
BABANA_API_URL ?= https://api.localhost
# Carte des apps natives : Google Maps par défaut -- tout développement et toute vérification se font
# sur Google (demande du 4 décembre). Les tuiles OpenStreetMap (carte Leaflet) ne s'activent que
# posées explicitement : BABANA_MAP_TILE_URL=https://tile.openstreetmap.org/{z}/{x}/{y}.png
# BABANA_MAP_TILE_ATTRIBUTION="© OSM" make driver (crédit requis avec l'adresse, D43).
BABANA_MAP_TILE_URL ?=
BABANA_MAP_TILE_ATTRIBUTION ?=
# Recherche de lieu et géocodage inverse OpenStreetMap (service au format Photon) : vide par défaut,
# la recherche reste celle de BABANA_MAPS_SEARCH_URL / BABANA_MAPS_GEOCODE_URL. Posée
# (BABANA_OSM_PLACES_URL=https://photon.komoot.io), elle les remplace dans les deux apps.
BABANA_OSM_PLACES_URL ?=
# Itinéraires de l'app Chauffeur, et accroche des motos à la route dans les deux apps (format OSRM). Serveur de démonstration public : développement
# seulement, usage léger -- la production pose le service de routage retenu.
BABANA_ROUTING_URL ?= https://router.project-osrm.org
# Distance (m) sous laquelle une moto affichée est posée sur la route (vide : 30 m, apps/*/config.ts).
BABANA_ROAD_SNAP_METERS ?=
# Réglages facultatifs du déroulé de course de l'app Chauffeur (apps/driver/config.ts) : vides par
# défaut, l'app applique alors ses valeurs par défaut documentées (150 m, 15 s, 80 m, 2 min).
BABANA_ARRIVAL_RADIUS_METERS ?=
BABANA_ROUTE_RETRY_COOLDOWN_MS ?=
BABANA_ROUTE_DEVIATION_METERS ?=
BABANA_ROUTE_REFRESH_MS ?=
# Centre de sécurité (28 novembre) : vides par défaut -- 117 et dix minutes d'enregistrement.
BABANA_POLICE_PHONE_NUMBER ?=
BABANA_AUDIO_RECORDING_MAX_MS ?=
# Paramètres des deux apps (SETTINGS, 20 décembre) : pages publiques du site, ouvertes dans l'app.
# Les pages réelles de babana.dev en développement aussi -- vides, les lignes disparaissent.
BABANA_PRIVACY_URL ?= https://babana.dev/politique-de-confidentialite
BABANA_TERMS_URL ?= https://babana.dev/cgu
# Version affichée en bas des Paramètres : celle que Gradle donne au binaire (infra/scripts/
# android-bundles.sh). Vides en développement : l'app affiche « développement ».
BABANA_VERSION_NAME ?=
BABANA_VERSION_CODE ?=
APP_SETTINGS_ENV = BABANA_PRIVACY_URL="$(BABANA_PRIVACY_URL)" BABANA_TERMS_URL="$(BABANA_TERMS_URL)" BABANA_VERSION_NAME="$(BABANA_VERSION_NAME)" BABANA_VERSION_CODE="$(BABANA_VERSION_CODE)"
DRIVER_RIDE_FLOW_ENV = BABANA_ARRIVAL_RADIUS_METERS="$(BABANA_ARRIVAL_RADIUS_METERS)" BABANA_ROUTE_RETRY_COOLDOWN_MS="$(BABANA_ROUTE_RETRY_COOLDOWN_MS)" BABANA_ROUTE_DEVIATION_METERS="$(BABANA_ROUTE_DEVIATION_METERS)" BABANA_ROUTE_REFRESH_MS="$(BABANA_ROUTE_REFRESH_MS)" BABANA_POLICE_PHONE_NUMBER="$(BABANA_POLICE_PHONE_NUMBER)" BABANA_AUDIO_RECORDING_MAX_MS="$(BABANA_AUDIO_RECORDING_MAX_MS)"
BABANA_REALTIME_WS_URL ?= wss://api.localhost/rt/ws

client:          ## Démarre l'app Client (bundler React Native)
	$(APP_SETTINGS_ENV) BABANA_GOOGLE_MAPS_API_KEY="$(BABANA_GOOGLE_MAPS_API_KEY)" BABANA_MAP_TILE_URL="$(BABANA_MAP_TILE_URL)" BABANA_MAP_TILE_ATTRIBUTION="$(BABANA_MAP_TILE_ATTRIBUTION)" BABANA_OSM_PLACES_URL="$(BABANA_OSM_PLACES_URL)" BABANA_MAPS_SEARCH_URL="$(BABANA_MAPS_SEARCH_URL)" BABANA_MAPS_GEOCODE_URL="$(BABANA_MAPS_GEOCODE_URL)" BABANA_ROUTING_URL="$(BABANA_ROUTING_URL)" BABANA_ROAD_SNAP_METERS="$(BABANA_ROAD_SNAP_METERS)" BABANA_API_URL="$(BABANA_API_URL)" BABANA_REALTIME_WS_URL="$(BABANA_REALTIME_WS_URL)" npm run start -w @babana/client  -- --port 8081 --reset-cache

client-app:          ## Démarre l'app Client (bundler React Native et emulateur)
	$(APP_SETTINGS_ENV) BABANA_GOOGLE_MAPS_API_KEY="$(BABANA_GOOGLE_MAPS_API_KEY)" BABANA_MAP_TILE_URL="$(BABANA_MAP_TILE_URL)" BABANA_MAP_TILE_ATTRIBUTION="$(BABANA_MAP_TILE_ATTRIBUTION)" BABANA_OSM_PLACES_URL="$(BABANA_OSM_PLACES_URL)" BABANA_MAPS_SEARCH_URL="$(BABANA_MAPS_SEARCH_URL)" BABANA_MAPS_GEOCODE_URL="$(BABANA_MAPS_GEOCODE_URL)" BABANA_ROUTING_URL="$(BABANA_ROUTING_URL)" BABANA_ROAD_SNAP_METERS="$(BABANA_ROAD_SNAP_METERS)" BABANA_API_URL="$(BABANA_API_URL)" BABANA_REALTIME_WS_URL="$(BABANA_REALTIME_WS_URL)" npm run android -w @babana/client -- --port 8081

client-web:      ## Construit le bundle web du Client dans apps/client/dist-web (servi par Caddy, D46)
	$(APP_SETTINGS_ENV) BABANA_GOOGLE_MAPS_API_KEY="$(BABANA_GOOGLE_MAPS_API_KEY)" BABANA_MAPS_SEARCH_URL="$(BABANA_MAPS_SEARCH_URL)" BABANA_MAPS_GEOCODE_URL="$(BABANA_MAPS_GEOCODE_URL)" BABANA_ROUTING_URL="$(BABANA_ROUTING_URL)" BABANA_ROAD_SNAP_METERS="$(BABANA_ROAD_SNAP_METERS)" BABANA_API_URL="$(BABANA_API_URL)" BABANA_REALTIME_WS_URL="$(BABANA_REALTIME_WS_URL)" npm run build:web -w @babana/client

driver:          ## Démarre l'app Chauffeur
	$(APP_SETTINGS_ENV) $(DRIVER_RIDE_FLOW_ENV) BABANA_MAP_TILE_URL="$(BABANA_MAP_TILE_URL)" BABANA_MAP_TILE_ATTRIBUTION="$(BABANA_MAP_TILE_ATTRIBUTION)" BABANA_OSM_PLACES_URL="$(BABANA_OSM_PLACES_URL)" BABANA_ROUTING_URL="$(BABANA_ROUTING_URL)" BABANA_ROAD_SNAP_METERS="$(BABANA_ROAD_SNAP_METERS)" BABANA_API_URL="$(BABANA_API_URL)" BABANA_REALTIME_WS_URL="$(BABANA_REALTIME_WS_URL)" npm run start -w @babana/driver  -- --port 8083 --reset-cache

driver-app:          ## Démarre l'app Chauffeur (bundler React Native et emulateur)
	$(APP_SETTINGS_ENV) $(DRIVER_RIDE_FLOW_ENV) BABANA_MAP_TILE_URL="$(BABANA_MAP_TILE_URL)" BABANA_MAP_TILE_ATTRIBUTION="$(BABANA_MAP_TILE_ATTRIBUTION)" BABANA_OSM_PLACES_URL="$(BABANA_OSM_PLACES_URL)" BABANA_ROUTING_URL="$(BABANA_ROUTING_URL)" BABANA_ROAD_SNAP_METERS="$(BABANA_ROAD_SNAP_METERS)" BABANA_API_URL="$(BABANA_API_URL)" BABANA_REALTIME_WS_URL="$(BABANA_REALTIME_WS_URL)" npm run android -w @babana/driver -- --port 8083

test:            ## Tests de tous les paquets et services, plus la suite Odoo
	# La suite Odoo (module babana, jamais installé par `make up` seul) vient AVANT `npm test` :
	# test/concurrency et test/auth (L4-11, C-01 critère 5) parlent au vrai `/api/v1` par HTTP,
	# qui n'existe que si le module est déjà installé. Sur une base fraîche (`make reset && make
	# up`), l'ordre inverse fait échouer npm test avec un 404 sur /auth/google avant même que ce
	# module n'ait existé -- masqué jusqu'ici par une base jamais vraiment vierge au moment de
	# `make test` (CLAUDE.md, "la base de développement est jetable"). sh -c '... --db_host=...'
	# : `docker compose exec` ne passe pas par l'entrypoint de l'image, qui est ce qui traduit
	# HOST/USER/PASSWORD en --db_host/--db_user/--db_password d'habitude -- sans ça, odoo tente
	# une connexion locale et échoue (trouvé en vérifiant L0-02). --http-port=8070 : le process
	# principal du conteneur écoute déjà 8069, et --test-enable démarre un serveur HTTP même avec
	# --stop-after-init.
	$(COMPOSE) exec -T odoo sh -c 'odoo -d babana --test-enable --stop-after-init -i babana --http-port=8070 --db_host="$$HOST" --db_user="$$USER" --db_password="$$PASSWORD"'
	# La limitation de débit sur la création de candidature (L1-01 critère 10, babana_driver.py)
	# vise un abus réel -- 5 candidatures/heure par IP en production, déjà couvert bout en bout
	# par test_driver_candidacy_creation_is_rate_limited (suite Odoo ci-dessus, avec sa propre
	# valeur temporaire). npm test, juste après, crée légitimement plus de cinq identités
	# chauffeur distinctes (une par scénario isolé de test/concurrency et test/http-contract),
	# toutes vues depuis la même adresse par ce serveur (réseau Docker partagé) : sans ce
	# relâchement elle se bloquerait elle-même dès le sixième chauffeur -- constaté le 2
	# septembre en faisant tourner la suite complète pour la première fois d'une traite.
	# Uniquement sur cette base de développement/test ; aucun mécanisme ne pose cette valeur en
	# production (infra/production/deploy.sh n'appelle jamais cette cible).
	printf '%s\n' \
		'env["ir.config_parameter"].sudo().set_param("babana.driver_candidacy_rate_limit_max", "1000")' \
		'env["ir.config_parameter"].sudo().set_param("babana.otp_requests_per_ip_hour", "100000")' \
		'env.cr.commit()' \
		| $(COMPOSE) exec -T odoo sh -c 'odoo shell -d babana --no-http --db_host="$$HOST" --db_user="$$USER" --db_password="$$PASSWORD"'
	npm test
	# Preuve du défaut du 13 septembre et de sa correction (L0-10, critère d'acceptation 7) --
	# ne parle ni à docker ni à git, indépendant du reste de cette cible.
	sh test/config/build-web-bundle.test.sh
	# bootstrap.sh exécuté pour de vrai dans un conteneur ubuntu:24.04 (amoa/questions/
	# DEVSERVER-2026-11-05.md §2) -- ne touche ni à la pile ni à git.
	sh test/config/bootstrap.test.sh
	# Configurations nginx du serveur de développement lues par le nginx d'Ubuntu 24.04 (1.24),
	# celui du serveur -- `nginx -t` dans un conteneur, sans la pile.
	sh test/config/devserver-nginx.test.sh
	# L3-14 (test de résilience, seule vérification de l'invariant 1) -- APRÈS npm test, jamais
	# dans son glob principal : ce fichier tue pour de vrai le conteneur `realtime` (et `redis`)
	# par SIGKILL avant de le redémarrer. Le faire tourner concurremment avec le reste de la
	# suite casserait des tests qui supposent ces services continûment sains -- même précédent
	# que build-web-bundle.test.sh ci-dessus, isolé pour une autre raison.
	npm run test:resilience -w @babana/concurrency-tests

lint:            ## Lint de tous les espaces de travail
	npm run lint --workspaces --if-present

typecheck:       ## tsc --noEmit sur tout l'arbre (définition de fini, CLAUDE.md #4)
	npm run typecheck --workspaces --if-present

verify:          ## Vérifications d'infrastructure après `make up` (L0-01, critères 2/5/6)
	sh infra/smoke-test.sh

firebase-config: ## Génère les google-services.json des deux apps depuis le projet Firebase (code/docs/firebase.md)
	sh infra/scripts/firebase-config.sh

android-bundles: ## Les deux .aab Google Play signés, dans dist/android (environnement : code/docs/play-store.md)
	sh infra/scripts/android-bundles.sh

secrets-scan:    ## Recherche automatisée de secrets (L0-01, critère 4 ; invariant 5)
	sh tools/secret-scan/scan.sh
