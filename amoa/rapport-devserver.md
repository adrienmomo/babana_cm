# Serveur de développement 75.119.155.162 — rapport de mise en place

Session menée avec vous, à partir du 5 novembre 2026. Décisions et écarts :
`amoa/questions/DEVSERVER-2026-11-05.md`. Rien ici ne touche l'environnement local.

---

## L0-07 — `bootstrap.sh` sur Ubuntu 24.04 (branche `L0-07-bootstrap-ubuntu-2404`)

**Le défaut.** Sur Ubuntu 24.04, SSH démarre par activation de socket ; `bootstrap.sh` changeait
le port dans `sshd_config`, rechargeait `ssh` (sans effet sur le socket), puis n'autorisait au
pare-feu que le nouveau port. Enfermé dehors. Trois défauts voisins, corrigés ensemble :

- la prison fail2ban surveillait 22, plus rien après un changement de port ;
- le garde-fou « aucune clé publique » venait **après** l'écriture de la configuration sshd : il
  arrêtait le script mais laissait le fichier, appliqué au prochain redémarrage ;
- `systemctl enable --now fail2ban || true` : un fail2ban qui ne démarre pas passait en silence.

**Le test d'abord.** `test/config/bootstrap.test.sh` exécute le vrai script dans un conteneur
`ubuntu:24.04` (dash), avec des doublures de `systemctl`/`ss`/`ufw` qui reproduisent ce que
`systemctl cat ssh.socket ssh.service` montre sur le serveur. Il demande, après chaque passage,
si une nouvelle session SSH peut encore s'ouvrir. Contre l'ancien script : **13 vérifications sur
22 en échec**, dont « une nouvelle session SSH peut encore s'ouvrir ». Contre le nouveau : 22/22.
Ajouté à `make test`.

**La correction.** Changement de port en deux passages (22 et le nouveau port ensemble, puis 22
retiré avec `SSH_PORT_CONFIRMED=1`) ; `daemon-reload` + `restart ssh.socket` en mode socket ;
vérification que chaque port écoute réellement **avant** de toucher au pare-feu ; prison
fail2ban réglée sur les ports ouverts, et échec si fail2ban ne démarre pas ; garde-fou des clés
avant toute écriture. Exceptions à §9 en options explicites : `SSH_ADMIN_IPS=any`,
`SSH_KEEP_PASSWORD_LOGIN=1`. Comportement par défaut inchangé.

Ce que j'avais annoncé et que je n'ai **pas** mis dans `bootstrap.sh` : la liaison par défaut de
Docker à `127.0.0.1`. En production, Caddy publie `80:80` et `443:443` ; ce défaut les aurait
liés à la boucle locale. Il ira dans l'installation propre au serveur de développement.

**Exécuté comme script sur le serveur, d'un bout à l'autre (D62).**

| Passage | Commande | Résultat |
|---|---|---|
| 1 | `SSH_ADMIN_IPS=any SSH_PORT=44646 SSH_KEEP_PASSWORD_LOGIN=1` | Code 0. `ss` : sshd sur 22 et 44646, IPv4 et IPv6. Nouvelle session sur 44646 ouverte depuis ce poste. |
| 2 | même chose + `SSH_PORT_CONFIRMED=1` | Code 0. ufw : 80, 443, 44646 (limité) seulement. 22 fermé vu de l'extérieur. Nouvelle session sur 44646 : ouverte. |

Configuration effective (`sshd -T`) : `port 44646`, `passwordauthentication yes` et
`permitrootlogin yes` conservés comme vous l'avez demandé, `maxauthtries 3`,
`x11forwarding no`. fail2ban actif : trois adresses de robots bannies dans les minutes qui ont
suivi.

**Ce qui m'a surpris.**

- `sshd -T` contredisait le fichier qu'on lit en premier : `60-cloudimg-settings.conf` dit
  `PasswordAuthentication no`, mais `50-cloud-init.conf` (`yes`) passe avant — premier fichier
  lu, premier gagnant. La connexion `root` par mot de passe était ouverte à Internet sans
  pare-feu avant cette session.
- Une première nouvelle session sur 44646, juste après le second passage, a expiré. Le serveur
  n'a rien reçu (ni journal ufw, ni entrée dans la table de limitation, ni bannissement
  fail2ban) ; la tentative suivante, capturée par `tcpdump`, a abouti normalement. Cause non
  établie — réseau entre ce poste et le serveur, vraisemblablement. Je le note plutôt que de
  l'expliquer.
- `ufw limit` refuse une adresse au-delà de 6 connexions en 30 s. Mes outils ouvrent une
  connexion par commande : j'ai mis le multiplexage SSH (`ControlMaster`) dans l'alias
  `babana-dev` de `~/.ssh/config` sur ce poste avant d'activer le pare-feu.

**Accès** : `ssh babana-dev` (port 44646). Le script de premier passage est resté dans
`/home/ubuntu/bootstrap.sh` sur le serveur ; il disparaîtra quand le dépôt y sera cloné.

**Définition de fini.** `make test` vert en entier : suite Odoo 997 tests, 0 échec ; suites npm ;
`bootstrap.test.sh` ; résilience L3-14. `make lint` vert. **`make typecheck` rouge, mais pas de
mon fait** : deux erreurs `TS2345` dans `services/realtime/test/internal.test.ts:794` et
`outbox.test.ts:448` (`redis.zrange(..., 0, -1)` — un `number` là où le typage attend une
chaîne), présentes à l'identique sur `master` sans mes changements. Dernière modification de ces
fichiers : `1b0dbcd` (L4-12, 31 octobre). Hors du périmètre de cette tâche : signalé, non corrigé
ici.

---

## DEVSERVER — installation hors conteneur (branche `devserver-setup`)

Fichiers : `code/infra/devserver/` (README = procédure). Données dans Docker sur `127.0.0.1`,
Odoo sous systemd, temps réel et simulateur de routage sous pm2 (votre demande), nginx.

**Posé et vérifié, le 5 novembre.**

| Élément | Vérification |
|---|---|
| Swap 4 Go, utilisateur `babana` (`/var/lib/babana`) | `free`, `id babana` |
| Docker 29.1 (paquets Ubuntu), `daemon.json` `"ip": "127.0.0.1"` | publication volontairement négligente `-p 18999:6379` : liée à `127.0.0.1`, injoignable depuis ce poste |
| Node 22.23 (NodeSource, clé vérifiée), pm2 7.1 | `pm2-babana` activé au démarrage |
| wkhtmltopdf 0.12.6.1 *patched qt* | empreinte identique par deux chemins réseau (pas de somme publiée) ; PDF rendu ; factures reçues avec PDF |
| Odoo 18 source, épinglé à `db1315502` (8 sept., = nightly 20260908 de l'image locale), venv Python 3.12 | `pip check` propre ; module installé, 50 modules, `rc=0` |
| PostgreSQL 16.15, Redis 7.4, MinIO, Mailpit | tous `healthy`, ports sur `127.0.0.1` seulement ; compartiment privé (GET anonyme : 403) |
| MinIO + `mc` compilés depuis les sources | identifiants de commit identiques à l'image locale (`07c3a429…`, `7394ce0d…`) |
| Odoo sous systemd, 2 workers + gevent | `/web/health` pass ; 8069 et 8072 sur `127.0.0.1` |
| Temps réel sous pm2 | `/health` : `redis ok, odoo ok` ; `ws` 8.21.3 (le piège du Dockerfile évité) |
| Données de démonstration | `seed rc=0` : 6 zones, 5 chauffeurs, 21 courses réglées ; 23 factures dans Mailpit |
| Connexion OTP par l'API réelle | demande → code lu dans `journalctl` → échange : session « Emmanuel Ndoumbè », chauffeur approuvé |
| nginx, étape HTTP | IP nue : connexion fermée (444) ; `api.babana.dev` forcé vers ce serveur : 301 vers HTTPS |

**Ce qui m'a surpris.**

- **MinIO ne distribue plus rien** (quay.io 401, Docker Hub absent, `dl.min.io` 410). Concerne tout
  le dépôt : `amoa/questions/DEVSERVER-2026-11-05.md` §6.
- **Le garde de D19 a fonctionné** : `mock-maps` refuse `NODE_ENV=production`, et je le lui avais
  donné. Corrigé dans la configuration pm2 (`development`, comme `compose.dev.yaml`), pas dans le
  garde.
- **Mon propre `gen-env.sh`** créait `/etc/babana` en 700 root : `babana` n'atteignait jamais son
  fichier 640. Ma vérification locale avait regardé le fichier, pas sa lecture par `babana`.
  Revérifié depuis en lisant réellement en tant que `babana` (et refusé à `nobody`).
- **Les factures partent de `odoobot@example.com`** (« No mail server matches the from_filter »).
  Pas propre au serveur : 266 occurrences dans le journal Odoo local. Défaut existant, non traité
  ici.
- **GitHub refuse les poussées sur `devserver-setup`** (`fatal error in commit_refs_rules`, trois
  fois, statut GitHub nominal). Les commits ont rejoint le serveur par `git bundle` : sa copie est
  identique à cette branche.

**Reste à faire, et pourquoi.**

- Certificat et étape HTTPS : les quatre noms ne pointent pas encore vers ce serveur
  (`api.`, `admin.`, `storage.` → 5.189.160.12 ; `share.` absent).
- Clés Google A et B, puis les APK.
- Redémarrage complet du serveur pour prouver que tout revient seul (systemd, pm2, Docker) — pas
  encore fait.

---

## DEVSERVER — clés Google des applications mobiles (6 novembre)

Projet `babana-cm` (n° 936609739982), compte propriétaire. `gcloud` 592.0.0 installé sur ce poste
depuis l'archive officielle de Google (`~/google-cloud-sdk`) : l'installation par Homebrew a échoué
sur une dépendance. Les valeurs des clés ne sont dans aucun fichier suivi : elles vivent dans
`~/.config/babana/devserver-google-keys.env` (600) sur ce poste, lues au build des APK.

**État trouvé** : seule l'API Maps JavaScript était activée. La clé existante « babana web maps »
(sites `babana.dev`, localhost) est restée telle quelle.

**Posé** :

```sh
gcloud services enable places.googleapis.com geocoding-backend.googleapis.com \
  maps-android-backend.googleapis.com apikeys.googleapis.com cloudquotas.googleapis.com --project babana-cm

# A -- SDK natif de carte (GOOGLE_MAPS_API_KEY), les deux applications, empreinte de la clé debug
gcloud services api-keys create --project babana-cm --display-name="babana devserver A - android map sdk" \
  --allowed-application=sha1_fingerprint=5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25,package_name=cm.babana.client \
  --allowed-application=sha1_fingerprint=5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25,package_name=cm.babana.driver \
  --api-target=service=maps-android-backend.googleapis.com

# B -- appels REST de l'app Client (BABANA_GOOGLE_MAPS_API_KEY) : sans restriction d'application
# (questions/DEVSERVER-2026-11-05.md §5), restreinte par API, protégée par le plafond ci-dessous
gcloud services api-keys create --project babana-cm --display-name="babana devserver B - mobile REST places+geocoding" \
  --api-target=service=places.googleapis.com --api-target=service=geocoding-backend.googleapis.com

# Plafonds journaliers -- par PROJET, donc la clé web aussi
gcloud beta quotas preferences create --project babana-cm --service=places.googleapis.com \
  --quota-id=SearchTextRequestPerDayPerProject --preferred-value=200 --allow-high-percentage-quota-decrease
gcloud beta quotas preferences create --project babana-cm --service=geocoding-backend.googleapis.com \
  --quota-id=BillableDefaultPerDayPerProject --preferred-value=200 --allow-high-percentage-quota-decrease
```

**Vérifié** : Places (New) avec B → « Akwa I, Douala, Cameroon » (403 avec l'ancienne clé) ;
Geocoding avec B → `OK` (`REQUEST_DENIED` avant) ; Geocoding avec A → refusé, comme voulu.
Plafonds accordés : 200/jour chacun (étaient 75 000 et illimité), soit au plus ≈ 7 USD/jour au
tarif public si B est extraite de l'APK.

**À refaire pour le pilote** : les deux clés portent l'empreinte de la clé **debug**. Une vraie clé
de signature changera l'empreinte de A ; B ne bouge pas.

## DEVSERVER — certificat et HTTPS (9 novembre, branche `devserver-nginx-1-24`)

DNS vérifié avant tout appel à Let's Encrypt : les quatre noms rendent `75.119.155.162`, et un
fichier témoin déposé sous `/var/www/letsencrypt/.well-known/acme-challenge/` répond 200 depuis
l'extérieur sur chacun. **Certificat émis** (`--cert-name babana-devserver`, quatre noms, échéance
2027-02-07, renouvellement automatique par le minuteur certbot, `--deploy-hook` recharge nginx).

**Défaut trouvé à l'étape 8** : `nginx -t` refuse `10-babana-https.conf` — `unknown directive
"http2"`. Le serveur exécute nginx **1.24** (paquet Ubuntu 24.04) ; `http2 on;` n'existe que depuis
1.25.1. La configuration n'avait jamais été lue par un nginx. `nginx -t` ayant échoué, rien n'a été
rechargé ; le lien a été retiré aussitôt pour qu'un redémarrage ne tombe pas dessus.

- Test d'abord : `code/test/config/devserver-nginx.test.sh` installe le nginx d'Ubuntu 24.04 dans
  un conteneur, lie les deux sites comme le README, pose un certificat auto-signé au chemin de
  certbot, et lance `nginx -t`. Rouge avec la même erreur que le serveur, vert après correction.
  Ajouté à `make test`.
- Correction : en 1.24, `http2` est une option de `listen`, portée par l'adresse et non par le
  bloc `server`. Posée une fois, sur le `listen … default_server` ; la répéter dans chaque bloc
  donne « protocol options redefined ». Le test échoue aussi sur un avertissement (rouge sur ce
  point avant la seconde correction).

## DEVSERVER — APK Babana et Babana Pro vers le serveur (9 novembre, branche `devserver-apks`)

**Serveur mis à jour d'abord** : il tournait encore le code de PR #1 ; les APK sont construites
depuis `master` (`0f785ab`, L3-11 et L4-07 compris). Procédure « Mise à jour du code » du README :
Odoo `-u babana` sans erreur, temps réel reconstruit et rechargé, santé vérifiée.

**Construction** : release, signées avec la clé debug du dépôt, variables du tableau du README.
Le chauffeur ne reçoit pas la clé B (sans restriction d'application, et inutile : il n'appelle ni
Places ni Geocoding). Tracé d'itinéraire chauffeur : le serveur OSRM public, comme `make driver` —
choix par défaut pour le serveur de développement, à remplacer quand le service de routage retenu
existera.

**Vérifié dans les APK** : paquet, nom (« Babana », « Babana Pro »), empreinte de signature égale à
celle de la clé A, clé A dans le manifeste, adresses `https://api.babana.dev` et
`wss://api.babana.dev/rt/ws` dans le bundle, aucune adresse locale (`10.0.2.2`, `api.localhost`,
`localhost:4001`), clé B dans le seul client.

**Vérifié sur émulateur, contre le serveur** : client — OTP, accueil, carte Google, libellé de
départ par Geocoding, connexion temps réel ouverte ; chauffeur — OTP, « Connexion au service
établie », carte Google et marqueur moto, passage en ligne (`POST /drivers/me/availability` 200).
Pas de course complète : un seul émulateur.

Trouvé en chemin :

- **README faux sur les OTP** : `grep -i otp` ne trouve rien, la ligne dit `[sms:console] … votre
  code est …`. Corrigé.
- **JVM d'Android Studio (17.0.6) qui plante** pendant le Lint de release, sur une méthode
  précise ; contournement documenté dans le README. Une JDK 17 plus récente réglerait la cause.
- **Émulateur lancé le 6 novembre** : horloge en retard de deux jours (certificat « pas encore
  valide ») et relais DNS figé sur la configuration réseau de son démarrage (`unknown host`).
  Démarrage à froid : les deux disparaissent. Un téléphone réel n'est pas concerné.

## DEVSERVER — code OTP fixe 000000 (9 novembre, à ta demande)

Aucun fournisseur SMS branché : tout code OTP vaut désormais `000000` sur ce serveur. Rien à
coder — le module le permettait déjà (`OTP_DEV_FIXED_CODE`, `services/sms.py`), honoré seulement
avec le simulateur (`SMS_PROVIDER=console`) et ignoré dès qu'une vraie passerelle est configurée ;
comportement déjà couvert par `tests/test_otp_login.py`.

- Serveur : `/etc/babana/babana.env` modifié à la main (copie `babana.env.bak-20261109`, droits
  640 root:babana inchangés), Odoo redémarré. Vérifié par l'API publique : demande de code puis
  `000000` → session chauffeur (Aristide Mbarga, approuvé).
- Dépôt : `gen-env.sh` écrit `OTP_DEV_FIXED_CODE=000000` pour une installation neuve (il ne
  réécrit jamais un fichier existant). Exécuté en entier dans un conteneur `ubuntu:24.04` :
  valeur écrite, droits 640 root:babana, second passage refusé.
- **Conséquence à garder en tête** : le serveur est ouvert sur Internet, et quiconque connaît un
  numéro semé se connecte avec ce code. Acceptable pour des données de démonstration ; à retirer
  (vider la variable, redémarrer Odoo) le jour où le serveur porte de vraies données ou un vrai
  fournisseur SMS.

## DEVSERVER — site public sur l'apex babana.dev (30 novembre, à ta demande)

L'apex pointe désormais sur le serveur. Il sert le site web de la **même instance Odoo** que
`admin.babana.dev`, avec la séparation demandée : l'admin sur `admin.`, le seul contenu du site sur
l'apex.

- **Odoo** : module standard `website` installé dans la base `babana` (Odoo arrêté une minute
  pendant l'installation). Il n'est **pas** ajouté au manifeste `babana` : ni la pile locale ni les
  suites ne changent. `website.domain` reste vide, pour que l'édition se fasse depuis `admin.`
  (application Site Web) sans connexion sur l'apex.
- **nginx** : bloc `babana.dev` dans `10-babana-https.conf`, `www.` redirigé vers l'apex. Passent
  les pages et ce qu'elles chargent sous `/web` (`assets`, `image`, `content`, `static`). Répondent
  404 : `/odoo`, `/web` et tout le reste dessous (connexion, inscription, gestionnaire de bases,
  `call_kw`), `/xmlrpc`, `/jsonrpc`, `/json`, `/api`, `/my`, `/websocket`, `/mail`, `/report`,
  `/website/force`. Certificat `babana-devserver` étendu à six noms.
- **Test** : `test/config/devserver-nginx.test.sh` exerce maintenant le routage avec un faux Odoo
  derrière le nginx d'Ubuntu 24.04 (33 routes). Vu rouge avant la configuration (30 échecs), vert
  après.
- **Vérifié** : depuis l'extérieur, mêmes réponses que le test ; `admin.`, `api.` et thc-it.cm
  inchangés. Ouvert dans Chrome : accueil et `/contactus` rendus, 12 requêtes en 200, console
  sans erreur.
- **Serveur** : les trois fichiers nginx y sont copiés sans commit (contenu identique à ce
  commit). Avant le prochain `git pull` : `git checkout -- infra/devserver/nginx/`.

À savoir :

- Le site est le gabarit vide d'Odoo (« My Website », logo « Your Logo », coordonnées fictives) :
  le contenu reste à écrire depuis `admin.`.
- Le bouton « Sign in » de l'en-tête mène à `/web/login`, donc à une 404 sur l'apex : le masquer
  dans l'éditeur (en-tête → bouton de connexion).
- `admin.babana.dev/` affiche lui aussi la page d'accueil du site — c'est par elle que passe
  l'aperçu de l'éditeur ; le back-office reste `admin.babana.dev/odoo`.
- La doctrine (04, §6) réservait l'apex au partage de trajet et à `assetlinks.json`, avec un
  « site vitrine ultérieur ». Sur ce serveur, le partage reste sur `share.` ; aucun
  `/.well-known/assetlinks.json` n'est servi aujourd'hui (il ne l'était pas avant non plus).

## DEVSERVER — mise à jour vers 5d2cd9b (4 décembre, préparation de la release des apps)

Serveur passé de `0f785ab` à `5d2cd9b` (123 commits), selon « Mise à jour du code » du README.

- **Sauvegarde d'abord** : `/var/lib/babana/backups/20261204-1949-before-update/` (root, 700) —
  `babana.dump` (pg_dump -Fc, 6,3 Mo) et `filestore.tgz` (910 entrées, 5 Mo).
- **Arbre du serveur** : les fichiers nginx modifiés sans commit le 30 novembre étaient identiques
  à `origin/master` ; `babana_website_intake` et `theme_babana_v18`, copiés à la main le 3 décembre
  hors git et déjà installés, aussi (comparés fichier à fichier). Retirés puis repris par le
  `git pull`, rien de perdu. L'arbre est propre.
- **Odoo** : `-u babana,babana_website_intake,theme_babana_v18`, Odoo arrêté pendant la mise à
  jour. Migration `18.0.1.1.0` jouée (encaisse à remettre retirée : tables de caisse, remises,
  écarts). Aucune erreur. Versions : babana 18.0.1.1.0, babana_website_intake 18.0.1.1.0,
  theme_babana_v18 18.0.1.2.0.
- **Temps réel** : `npm ci`, construction de contracts et realtime, `pm2 reload` (simulateur de
  routage rechargé aussi).
- **Vérifié depuis l'extérieur** : santé temps réel, connexion admin, site public (et `/web/login`
  toujours 404 sur l'apex), page de partage, thc-it.cm ; connexion chauffeur réelle par l'API
  (demande de code puis `000000` → jetons).
- **Configuration** : les trois nouvelles variables (`BABANA_ROAD_SNAP_METERS`,
  `BABANA_POLICE_PHONE_NUMBER`, `BABANA_AUDIO_RECORDING_MAX_MS`) sont lues au build des apps, avec
  défaut ; rien à ajouter dans `/etc/babana/babana.env`.

Non fait : aucune course complète jouée contre le serveur depuis la mise à jour, et les APK n'ont
pas été reconstruits — ceux de novembre parlent à une API qui a perdu les routes de caisse.
