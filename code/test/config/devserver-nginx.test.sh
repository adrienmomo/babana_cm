#!/bin/sh
# Serveur de développement -- les configurations nginx de infra/devserver/nginx/ acceptées par le
# nginx que le serveur exécute vraiment : le paquet d'Ubuntu 24.04 (nginx 1.24).
#
# Constaté le 9 novembre, au premier `nginx -t` après l'émission du certificat :
# `unknown directive "http2"` -- la directive `http2 on;` n'existe que depuis nginx 1.25.1. Écrite
# sans jamais avoir été lue par un nginx, la configuration HTTPS n'avait été vérifiée par personne.
#
# Ce test fait ce que fait le serveur (README.md, étapes 6 à 8) : les deux sites liés dans
# sites-enabled, le dépôt à son chemin réel (/var/www/babana_cm, les `include` sont absolus), un
# certificat auto-signé à l'emplacement de celui de certbot, puis `nginx -t`.
#
# Usage : sh test/config/devserver-nginx.test.sh   (exige docker ; ne touche ni à la pile ni à git)
set -eu

if [ "${1:-}" != "--inner" ]; then
  SCRIPT_DIR="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
  CODE_DIR="$(CDPATH= cd -- "$SCRIPT_DIR/../.." && pwd)"
  exec docker run --rm -v "$CODE_DIR:/var/www/babana_cm/code:ro" ubuntu:24.04 \
    sh /var/www/babana_cm/code/test/config/devserver-nginx.test.sh --inner
fi

# ============================ dans le conteneur ===============================================
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq >/dev/null
apt-get install -y -qq --no-install-recommends nginx openssl >/dev/null
echo "nginx du paquet Ubuntu 24.04 : $(nginx -v 2>&1)"

LIVE=/etc/letsencrypt/live/babana-devserver
mkdir -p "$LIVE"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj /CN=api.babana.dev \
  -keyout "$LIVE/privkey.pem" -out "$LIVE/fullchain.pem" 2>/dev/null

NGINX_DIR=/var/www/babana_cm/code/infra/devserver/nginx
rm -f /etc/nginx/sites-enabled/*
ln -s "$NGINX_DIR/00-babana-http.conf" /etc/nginx/sites-enabled/
ln -s "$NGINX_DIR/10-babana-https.conf" /etc/nginx/sites-enabled/

if ! nginx -t 2>/tmp/nginx-t.log; then
  cat /tmp/nginx-t.log
  echo "not ok -- nginx -t refuse la configuration du serveur de développement" >&2
  exit 1
fi
# Un avertissement aussi est un échec : « protocol options redefined » (http2 répété sur chaque
# `listen` d'une même adresse en 1.24) est la forme que prend une option mal placée -- celle-ci
# s'appliquait quand même, la suivante pourrait ne pas s'appliquer du tout.
if grep -q '\[warn\]' /tmp/nginx-t.log; then
  cat /tmp/nginx-t.log
  echo "not ok -- nginx -t accepte la configuration, avec des avertissements" >&2
  exit 1
fi
echo "ok -- nginx -t accepte 00-babana-http.conf et 10-babana-https.conf, sans avertissement"

# ---------------------------------------------------------------------------------------------
# Routage de l'apex (site public, 30 novembre). babana.dev et admin.babana.dev servent la même base
# Odoo : seul nginx empêche l'apex d'ouvrir le back-office. Un faux Odoo sur 127.0.0.1:8069 répond
# 200 à tout ; ce qui revient 404 a donc été arrêté par nginx.
apt-get install -y -qq --no-install-recommends curl >/dev/null
cat > /etc/nginx/conf.d/fake-odoo.conf <<'EOF'
server { listen 127.0.0.1:8069; location / { return 200 "odoo\n"; } }
EOF
nginx

FAILS=0
expect() {  # expect <code> <host> <path>
  got=$(curl -sk -o /dev/null -w '%{http_code}' --resolve "$2:443:127.0.0.1" "https://$2$3" || true)
  if [ "$got" = "$1" ]; then echo "ok -- $2$3 -> $got"
  else echo "not ok -- $2$3 -> $got, attendu $1" >&2; FAILS=$((FAILS + 1)); fi
}

# Le site et ce dont ses pages ont besoin.
expect 200 babana.dev /
expect 200 babana.dev /contactus
expect 200 babana.dev /web/assets/1/web.assets_frontend.min.css
expect 200 babana.dev /web/image/website/1/logo
expect 200 babana.dev /web/content/42
expect 200 babana.dev /web/static/img/placeholder.png
expect 200 babana.dev /website/static/src/img/snippets_demo/s_cover.jpg
expect 200 babana.dev /website/translations
expect 200 babana.dev /website/form/mail.mail
# Le back-office, la connexion, le gestionnaire de bases et les API : jamais depuis l'apex.
for p in /odoo /odoo/action-website.website_preview /web /web/login /web/signup \
         /web/reset_password /web/database/selector /web/database/manager \
         /web/dataset/call_kw /web/session/authenticate /xmlrpc/2/common /jsonrpc \
         /json/2/res.partner /api/v1/auth/otp/request /my /my/home /websocket /mail/view \
         /report/pdf/x /website/force/1; do
  expect 404 babana.dev "$p"
done
expect 301 www.babana.dev /
# Le back-office reste entier sur admin.
expect 200 admin.babana.dev /odoo
expect 200 admin.babana.dev /web/login

nginx -s stop
[ "$FAILS" -eq 0 ] || { echo "not ok -- $FAILS route(s) de l'apex mal servie(s)" >&2; exit 1; }
echo "ok -- l'apex sert le site public et rien du back-office"
