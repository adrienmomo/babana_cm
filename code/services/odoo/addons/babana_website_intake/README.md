# Candidatures et assistance Babana pour Odoo 18

`babana_website_intake` dépend de `babana` et de `website`. Le thème dépend de cette passerelle. Le cœur Babana conserve ses dépendances et ses mécanismes d’authentification. Les points d’intégration avec le cœur sont le menu racine Babana, les groupes existants et le modèle `babana.driver`.

## Exploitation

- **Candidatures chauffeurs** — Gestionnaires et administrateurs. Une demande web passe par Nouvelle, En cours d’étude, Retenue ou Refusée. Une candidature retenue reste une demande. Après vérification de l’identité, le gestionnaire peut rattacher un dossier chauffeur existant. L’ouverture du compte et l’approbation opérationnelle suivent les processus existants.
- **Contact et assistance** — Gestionnaires et administrateurs en traitement, superviseurs en lecture. Le formulaire Babana et le formulaire Odoo standard alimentent la même file. Le formulaire standard garde son objet, son entreprise, son téléphone et son écran de confirmation. Comme ce formulaire ne demande pas l’accord de suivi, celui-ci n’est pas enregistré comme donné.
- Le modèle est privé. Les visiteurs et les comptes portail n’ont aucun droit CRUD. Les routes POST dédiées exigent le jeton CSRF de la session, valident une liste fermée de champs et utilisent la vérification reCAPTCHA native si elle est configurée.
- Les deux formulaires et le contact standard partagent un maximum de cinq tentatives dans une fenêtre fixe de quinze minutes par site et adresse IP. Un réseau partagé peut atteindre le plafond. Le compteur stocke un condensat associé à la fenêtre et Odoo purge les lignes expirées par son autovacuum. Vérifier que le proxy transmet à Odoo l’adresse cliente effective.
- Le texte déposé est stocké comme texte. Les formulaires livrés ne proposent aucun téléversement. Les pièces historiques importées sont privées.

## Mise à jour et vérification des formulaires

1. Vérifier la version d’Odoo et la révision du cœur réellement utilisées. La base locale de référence de livraison correspond à `13685f6`. Comparer le menu `babana.babana_menu_root`, les groupes `babana.group_babana_manager` et `babana.group_babana_supervisor`, et le modèle `babana.driver` sur une copie du déploiement cible. En cas d’écart incompatible, arrêter la bascule et adapter la passerelle après revue.
2. Sauvegarder ensemble la base PostgreSQL, le filestore et les versions chargées des addons. Rejouer la procédure sur une copie isolée avec les tâches planifiées et les sorties SMTP désactivées.
3. Mettre les dossiers `babana_website_intake` et `theme_babana_v18` dans les chemins d’addons de cette instance. Installer la passerelle avant de mettre à jour le thème. Les exemples utilisent l’image officielle et les paramètres de connexion habituels du conteneur. Adapter Odoo, la base et le fichier de configuration à l’instance cible autorisée.

   ```sh
   docker exec "$ODOO18" /entrypoint.sh odoo -c /etc/odoo/odoo.conf \
       -d "$BABANA_DB" -i babana_website_intake --no-http --stop-after-init
   docker exec "$ODOO18" /entrypoint.sh odoo -c /etc/odoo/odoo.conf \
       -d "$BABANA_DB" -u theme_babana_v18 --i18n-overwrite --no-http --stop-after-init
   ```

   Pour une installation neuve, installer et appliquer le thème à la manière habituelle. Les dépendances résolvent la passerelle automatiquement. Sur une instance existante, la mise à jour du thème réimporte les traductions du catalogue. Comparer les traductions locales personnalisées sur la copie avant validation.

4. Dans `odoo shell`, identifier l’ID Odoo du site Babana et exécuter l’inventaire des vues enregistrées. Vérifier les lignes `review_required` avant la mise en service. Ce statut couvre les variantes non reconnues, les actions dynamiques et les vues partagées entre sites. Pour une vue globale personnalisée, créer ou adapter une variante propre à Babana et contrôler son rendu. L’entrée `standard_inheritance` désigne le formulaire standard pris en charge par l’héritage du thème.

   ```python
   from odoo.addons.babana_website_intake.scripts.rewrite_saved_forms import rewrite_saved_forms

   print(rewrite_saved_forms(env, website_id))
   report = rewrite_saved_forms(env, website_id, apply=True)
   print(report)
   # Après vérification du rapport
   env.cr.commit()
   ```

   Le script reconnaît les anciennes copies du formulaire chauffeur, du composant Babana de contact et du formulaire Odoo standard par leur structure. Il modifie leur destination dans les vues propres au site et laisse les champs et libellés en place, à l’exception des champs techniques CRM ou de routage e-mail devenus inutiles. Relancer l’inventaire après correction. Vérifier aussi les actions rendues sur les pages et après un enregistrement par l’éditeur Website. Aucune vue tierce inconnue n’est convertie automatiquement.
5. Recharger le processus Odoo concerné. Tester les formulaires candidat, contact Babana, contact standard et les copies répertoriées dans les deux langues. Vérifier les menus du back-office, la confirmation publique, la réception des fiches, l’administration et les pages juridiques en accès anonyme. Conserver `crm` et `website_crm` installés sur la base existante durant la transition.

## Reprendre les demandes CRM

Exécuter la reprise en superutilisateur Odoo, après installation de la passerelle et sur une copie avec le filestore. Le script traite les fiches actives et archivées. Il exige à la fois une signature du formulaire Babana et un lien de provenance vers le site, via le visiteur Website ou une relation de site lorsqu’elle existe. Une candidature est identifiée par le titre historique, la ville, l’expérience et le consentement. Un contact Babana est identifié par le profil et le consentement. Les fiches standard sans marqueur, les visiteurs supprimés et les dossiers incomplets demandent une vérification individuelle.

```python
import json
from odoo.addons.babana_website_intake.scripts.migrate_crm import DRIVER, SUPPORT, migrate_crm

# Ajouter uniquement des IDs justifiés par les archives du site ou le rapprochement manuel.
reviewed = {}
print(json.dumps(migrate_crm(env, website_id, reviewed=reviewed), indent=2))
```

Les résultats de simulation indiquent les fiches prêtes, les cas à revoir et les conflits. Une fiche associée à un autre site ou dont le type contredit une signature reconnue reste exclue. Après revue, renseigner au besoin `reviewed` avec `{id_crm: DRIVER}` ou `{id_crm: SUPPORT}`. Conserver la justification de chaque ID avec le rapport de recette.

```python
result = migrate_crm(env, website_id, reviewed=reviewed, apply=True)
print(json.dumps(result, indent=2))
# Après contrôle des totaux, des archives et d’un échantillon, enregistrer la transaction.
env.cr.commit()
print(json.dumps(migrate_crm(env, website_id, reviewed=reviewed), indent=2))
```

La référence CRM unique rend la reprise rejouable. Une erreur de lecture d’une pièce binaire interrompt la reprise. Corriger le filestore ou les références sur la copie, annuler la transaction et recommencer. Les dossiers reprennent la date de soumission, les coordonnées, le texte et la description CRM, les valeurs reconnues et l’état archivé. Les échanges sont copiés comme notes privées avec dates, auteurs et pièces jointes. Les abonnements et notifications CRM restent sur les fiches sources. Les anciens stades commerciaux n’étant pas équivalents aux statuts Babana, les demandes reprises commencent à Nouvelle. Les pièces et fiches sources sont conservées. Comparer les totaux et vérifier que la seconde exécution ne prévoit aucune nouvelle création.

## Retour arrière

- Avant ouverture des formulaires, restaurer si nécessaire la sauvegarde cohérente base et filestore et remettre les addons précédents.
- Une fois des demandes reçues, identifier et exporter les nouveaux dossiers avec leurs échanges et pièces avant toute restauration. Pour rétablir le circuit CRM, préférer remettre le thème précédent et les versions précédentes des seules vues modifiées, après vérification en recette. Garder la passerelle installée et ses dossiers consultables. Vérifier que le CRM est resté installé et que les formulaires pointent de nouveau vers la destination attendue.
- Conserver les rapports et les références historiques. Entre l’inventaire initial et la bascule, relancer la reprise pour intégrer les envois arrivés entre-temps.

## Scripts de recette

Les scripts de `tests/` visent une base jetable. `verify_http.py` s’exécute dans le conteneur contre une URL Odoo en boucle locale et reçoit l’URL et le nom de la base. Il lit le mot de passe administrateur local depuis `ADMIN_PASSWORD`. Un troisième argument facultatif désigne la route d’une page de test contenant une copie convertie du formulaire. `verify_access.py` et `verify_migration.py` s’exécutent dans `odoo shell` sur la copie. Ils annulent leur transaction après les assertions. Le scénario CRM exige `website_crm` sur la copie et crée ses propres données de contrôle.

## Livraison ciblée sur le serveur de recette historique

Cette procédure vise le déploiement documenté de `0f785ab5349680c984f6114c28d6c7d642a58a34`. PostgreSQL tourne dans Compose, et Odoo tourne sur l’hôte via `babana-odoo.service`. Ces commandes sont destinées à une intervention autorisée. La vérification locale utilise l’image Odoo 18 et reproduit la séquence des modules, sans exécuter systemd sur le serveur de recette.

La recette locale est partie du backend `0f785ab` en version `18.0.1.0.0` et du thème historique `9a7c062`. Par rapport à `13685f6` (backend `18.0.1.1.0`), le cœur comprend des évolutions sur les courses, les caisses et le parcours chauffeur. Les identifiants du menu racine, des trois groupes et de `babana.driver` sont présents dans les deux versions. Les empreintes des fichiers du backend historique et sa version installée sont restées identiques à l’issue de la recette.

La sauvegarde PostgreSQL a été restaurée dans une seconde base locale et l’archive du filestore a été extraite pour contrôle. La mise à jour du thème, l’installation de la passerelle, les soumissions, les accès et la reprise de fiches fictives ont été vérifiés sur le backend historique. Le retour arrière applicatif a restauré le routage CRM et la traduction d’un composant personnalisé, tout en conservant les quatre dossiers soumis pendant l’essai.

### Préparer l’archive depuis le poste local

À la racine de l’espace de travail, créer l’archive à remettre à l’opérateur. Elle contient le thème corrigé et la passerelle, avec le backend métier exclu.

```bash
package_dir=$(mktemp -d /tmp/babana-delivery.XXXXXX)
tar --exclude=__pycache__ --exclude='*.pyc' -czf "$package_dir/babana-website.tar.gz" \
    -C code/services/odoo/addons babana_website_intake theme_babana_v18
(cd "$package_dir" && sha256sum babana-website.tar.gz > babana-website.sha256)
tar -tzf "$package_dir/babana-website.tar.gz" | cut -d/ -f1 | sort -u
printf '%s\n' "$package_dir"
```

### Sauvegarder avant l’installation

Sur la cible autorisée, exécuter les blocs suivants dans la même session Bash root. Déposer d’abord l’archive et son empreinte dans `/root/babana-website-delivery`. Vérifier que les chemins correspondent à l’unité Odoo active et que la base s’appelle bien `babana`. L’arrêt d’Odoo ouvre une fenêtre de maintenance commune au site, au back-office et à l’API Odoo mobile. Redis, MinIO, PostgreSQL et le service temps réel restent en fonctionnement.

```bash
set -euo pipefail
umask 077
root=/var/www/babana_cm
stage=/root/babana-website-delivery
addons="$root/code/services/odoo/addons"
data_dir=/var/lib/babana/odoo
backup="/var/backups/babana/website-$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p -m 0700 "$backup"
odoo() { sh "$root/code/infra/devserver/odoo.sh" "$@"; }
dc() { docker compose -f "$root/code/infra/devserver/compose.yaml" --env-file /etc/babana/babana.env "$@"; }
pg() { dc exec -T postgres sh -ec 'cmd=$1; shift; exec "$cmd" -U "$POSTGRES_USER" "$@"' sh "$@"; }

systemctl cat babana-odoo
git -C "$root" rev-parse --short HEAD
(cd "$stage" && sha256sum -c babana-website.sha256)
test -d "$addons/theme_babana_v18"
test ! -e "$addons/babana_website_intake"
test "$(tar -tzf "$stage/babana-website.tar.gz" | cut -d/ -f1 | sort -u)" = \
    "$(printf '%s\n' babana_website_intake theme_babana_v18)"
pg psql -X -v ON_ERROR_STOP=1 -d babana -c \
  "SELECT name, state, latest_version FROM ir_module_module
   WHERE name IN ('babana','website','theme_babana_v18','crm','website_crm','babana_website_intake');"
find "$addons/babana" -type f ! -name '*.pyc' ! -path '*/__pycache__/*' -print0 \
    | sort -z | xargs -0 sha256sum > "$backup/backend.sha256"

systemctl stop babana-odoo
pg pg_dump --format=custom --dbname=babana > "$backup/babana.dump"
pg pg_restore --list < "$backup/babana.dump" > "$backup/babana.toc"
test -s "$backup/babana.toc"
tar -czf "$backup/filestore.tar.gz" -C "$data_dir/filestore" babana
tar -tzf "$backup/filestore.tar.gz" > "$backup/filestore.list"
test -s "$backup/filestore.list"
tar -czf "$backup/theme-before.tar.gz" -C "$addons" theme_babana_v18
printf '%s\n' "$backup"
```

Confirmer que `babana`, `theme_babana_v18`, `crm` et `website_crm` sont déjà installés et que la version du backend correspond à celle validée. Revoir tout écart avant de continuer.

### Installer la passerelle et mettre à jour le thème

```bash
mkdir "$backup/staged"
tar -xzf "$stage/babana-website.tar.gz" -C "$backup/staged" --no-same-owner
mv "$addons/theme_babana_v18" "$backup/theme-before"
mv "$backup/staged/theme_babana_v18" "$backup/staged/babana_website_intake" "$addons/"
sha256sum -c --quiet "$backup/backend.sha256"

odoo -d babana -i babana_website_intake --no-http --stop-after-init --max-cron-threads=0
odoo -d babana -u theme_babana_v18 --i18n-overwrite --no-http --stop-after-init --max-cron-threads=0
pg psql -X -v ON_ERROR_STOP=1 -d babana -c \
  "SELECT name, state, latest_version FROM ir_module_module
   WHERE name IN ('babana','theme_babana_v18','babana_website_intake','crm','website_crm');"
```

La version du module métier doit rester identique à la valeur relevée avant l’intervention. La mise à jour du thème sélectionne les vues du thème actif et réimporte le catalogue français. Comparer au préalable les traductions personnalisées sur la copie.

### Inventorier les formulaires et simuler la reprise

```bash
odoo shell -d babana --no-http > "$backup/simulation.log" <<'PY'
import json
from odoo.addons.babana_website_intake.scripts.migrate_crm import migrate_crm
from odoo.addons.babana_website_intake.scripts.rewrite_saved_forms import rewrite_saved_forms

site = env["website"].search([("theme_id.name", "=", "theme_babana_v18")])
site.ensure_one()
print(json.dumps(rewrite_saved_forms(env, site.id), ensure_ascii=False, indent=2))
print(json.dumps(migrate_crm(env, site.id), ensure_ascii=False, indent=2))
PY
cat "$backup/simulation.log"
```

En présence de plusieurs sites Babana, sélectionner explicitement le site voulu par son ID après vérification. Examiner chaque vue `review_required` avant ouverture. Examiner séparément les fiches CRM ambiguës et approuver individuellement les ID dont l’origine est documentée.

### Convertir les copies reconnues et reprendre les fiches approuvées

Ce premier bloc conserve l’architecture et les traductions des seules vues qu’il convertit. Le fichier sert au retour arrière des copies d’éditeur.

```bash
odoo shell -d babana --no-http > "$backup/forms-apply.log" <<'PY'
import base64
import json
from odoo.addons.babana_website_intake.scripts.rewrite_saved_forms import rewrite_saved_forms

site = env["website"].search([("theme_id.name", "=", "theme_babana_v18")])
site.ensure_one()
plan = rewrite_saved_forms(env, site.id)
assert not plan["totals"].get("review_required"), plan
langs = ["en_US"] + [code for code, _ in env["res.lang"].get_installed() if code != "en_US"]
views = env["ir.ui.view"].with_context(active_test=False).browse(
    [row["id"] for row in plan["rows"] if row["status"] == "ready"]
)
snapshot = [{
    "id": view.id, "key": view.key, "website": view.website_id.id,
    "arch_updated": view.arch_updated,
    "before": {lang: view.with_context(lang=lang).arch_db for lang in langs},
} for view in views]
result = rewrite_saved_forms(env, site.id, apply=True)
assert result["totals"].get("rewritten", 0) == len(snapshot), result
assert not rewrite_saved_forms(env, site.id)["totals"].get("ready")
for row in snapshot:
    view = views.browse(row["id"])
    row["after"] = {lang: view.with_context(lang=lang).arch_db for lang in langs}
print("BABANA_FORMS_BACKUP=" + base64.b64encode(json.dumps(snapshot).encode()).decode(), flush=True)
print(result, flush=True)
env.cr.commit()
PY
sed -n 's/^BABANA_FORMS_BACKUP=//p' "$backup/forms-apply.log" > "$backup/forms-before.b64"
test -s "$backup/forms-before.b64"
```

Pour la reprise CRM, conserver `reviewed = {}` si aucune fiche supplémentaire n’a été validée. Sinon, saisir les seuls ID approuvés avec `DRIVER` ou `SUPPORT` et rejouer la simulation avec la même liste avant d’appliquer.

```bash
odoo shell -d babana --no-http > "$backup/crm-apply.log" <<'PY'
import json
from odoo.addons.babana_website_intake.scripts.migrate_crm import DRIVER, SUPPORT, migrate_crm

site = env["website"].search([("theme_id.name", "=", "theme_babana_v18")])
site.ensure_one()
reviewed = {}
plan = migrate_crm(env, site.id, reviewed=reviewed)
assert not plan["totals"].get("conflict"), plan
result = migrate_crm(env, site.id, reviewed=reviewed, apply=True)
assert result["totals"].get("imported", 0) == plan["totals"].get("ready", 0), result
print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)
env.cr.commit()
repeat = migrate_crm(env, site.id, reviewed=reviewed)
assert not repeat["totals"].get("ready"), repeat
print(json.dumps(repeat, ensure_ascii=False, indent=2))
PY
cat "$backup/crm-apply.log"
sha256sum -c --quiet "$backup/backend.sha256"
systemctl start babana-odoo
journalctl -u babana-odoo -n 60 --no-pager
```

Relire les totaux de reprise, les cas à revoir et un échantillon des dossiers traités. Vérifier ensuite les formulaires publics et leurs destinations, les menus Candidatures chauffeurs, Contact et assistance et Suppressions de compte, ainsi que la connexion administrateur. Confirmer que les CGU, la politique de confidentialité et la page de suppression restent en brouillon et non indexées. Le CRM reste installé et les fiches sources restent consultables.

### Retour arrière applicatif avec conservation des nouvelles demandes

Le retour arrière remet le thème précédent et restaure les copies d’éditeur à partir de leur instantané. Il conserve les tables de la passerelle, les candidatures et demandes reçues, les fiches CRM et leurs pièces. Exécuter dans la même session Bash, ou redéfinir les variables et fonctions des blocs précédents avec le répertoire de sauvegarde concerné.

```bash
systemctl stop babana-odoo
mv "$addons/theme_babana_v18" "$backup/theme-phase-2"
tar -xzf "$backup/theme-before.tar.gz" -C "$addons"
odoo -d babana -u theme_babana_v18 --i18n-overwrite --no-http --stop-after-init --max-cron-threads=0

if test -s "$backup/forms-before.b64"; then
    {
        printf 'snapshot_b64 = "'
        tr -d '\n' < "$backup/forms-before.b64"
        printf '"\n'
        cat <<'PY'
import base64
import json

rows = json.loads(base64.b64decode(snapshot_b64))
views = env["ir.ui.view"].with_context(active_test=False, lang="en_US")
for row in rows:
    view = views.browse(row["id"]).exists()
    assert view and view.key == row["key"] and view.website_id.id == row["website"], row["id"]
    current = {lang: view.with_context(lang=lang).arch_db for lang in row["after"]}
    assert current == row["after"] or current == row["before"], row["id"]
    if current == row["after"]:
        view.write({"arch_db": row["before"]["en_US"], "arch_updated": row["arch_updated"]})
        for lang, arch in row["before"].items():
            if lang != "en_US":
                view.with_context(lang=lang).write({"arch_db": arch})
env.cr.commit()
PY
    } | odoo shell -d babana --no-http
fi

sha256sum -c --quiet "$backup/backend.sha256"
systemctl start babana-odoo
journalctl -u babana-odoo -n 60 --no-pager
```

Une copie modifiée après la bascule exige un rapprochement manuel si son architecture diffère de l’instantané. Garder le service en maintenance pendant ce contrôle. Pour un incident nécessitant une restauration PostgreSQL, restaurer et valider d’abord dans une base auxiliaire `babana_restore_check` avec le filestore correspondant. La base courante reste en place.

```bash
pg createdb babana_restore_check
pg pg_restore --exit-on-error --dbname=babana_restore_check < "$backup/babana.dump"
mkdir "$backup/restore-filestore"
tar -xzf "$backup/filestore.tar.gz" -C "$backup/restore-filestore"
pg psql -X -v ON_ERROR_STOP=1 -d babana_restore_check -c \
    "SELECT name, state, latest_version FROM ir_module_module WHERE name IN ('babana','theme_babana_v18');"
```

Un basculement vers une base restaurée demande de rapprocher et de préserver les écritures reçues depuis le point de sauvegarde, pour le site et les autres usages Babana.

## Suppression de compte et validation avant publication

La route `/suppression-compte` est livrée en brouillon, non indexée. La route POST dédiée répond également 404 tant que la page du même site reste non publiée. Une fois publiée, la page permet de déposer une demande pour Babana ou Babana Pro sans connexion. La confirmation à l’écran constate la réception. Le formulaire crée uniquement un dossier `babana.account.deletion`. Il ne recherche ni ne révèle l’existence d’un compte.

Le menu **Suppressions de compte** est réservé aux gestionnaires et administrateurs Babana. Les superviseurs, utilisateurs internes ordinaires, comptes portail et visiteurs n’ont aucun accès au modèle. Le responsable affecté suit le dossier de **Nouvelle** à **Vérification d’identité**, puis **En traitement**, **Traitée** ou **Refus motivé**. L’identité doit être confirmée avant le traitement. La clôture et le refus exigent un compte rendu ou un motif. Aucun changement de statut ne déclenche une action sur le compte ou ses données.

### Procédure opérationnelle à approuver

1. Accuser réception sans révéler si le numéro correspond à un compte. Utiliser un canal sûr et un contrôle proportionné de possession du numéro et de liaison au compte. Prévoir une solution pour la perte du numéro et le cas d’un demandeur représenté. Ne jamais demander un code de connexion, un mot de passe ou une pièce via le formulaire public. Vérifier le rôle, les identifiants internes et les données liées, car un numéro déclaré ne prouve pas l’identité.
2. Après vérification, inventorier le compte, le contact, les sessions, appareils et notifications, liens de partage, caches et données hors ligne, courses et traces, pièces chauffeur et objets MinIO, selfies et audios, données financières, incidents, échanges, CRM historique et éventuels prestataires. Identifier les données également liées à une autre personne et les demandes en cours.
3. Décider et documenter les obligations de conservation, litiges et exceptions, avec motif, accès restreint et échéance de réexamen. Valider les relations Odoo et le traitement des pièces comptables avant toute écriture. Prévoir l’anonymisation irréversible lorsque la donnée doit rester exploitable sans identifier la personne.
4. Exécuter la procédure autorisée d’effacement et d’anonymisation sur chaque système concerné. Révoquer sessions et jetons, retirer les caches et révoquer les liens. Traiter les objets MinIO indépendamment des métadonnées Odoo et les données conservées par les prestataires. Prévoir une preuve minimale, des contrôles avant/après et un registre de réapplication après restauration de sauvegarde. La désactivation seule ne constitue pas l’effacement. Aucun automatisme d’effacement ni outillage de traitement par lots n’est livré dans ce module.
5. Informer le demandeur des opérations réalisées, des exceptions, motifs, durées et recours applicables. Traiter sans retard injustifié. L’objectif de **15 jours** est une proposition, sous réserve des obligations et délais applicables. Valider aussi la rétention du dossier de demande lui-même et les permissions effectives du personnel.

Google Play exige, pour les apps concernées qui créent des comptes, un parcours facilement accessible depuis l’application et un lien web fonctionnel dans la rubrique Data safety. Après validation et publication, ajouter **Supprimer mon compte** dans l’écran Compte de chaque app, vers `https://babana.dev/suppression-compte`. Vérifier les deux langues, l’accès extérieur sans connexion et les flux avec un compte fictif. Déclarer le même lien pour Babana et Babana Pro, puis rapprocher la politique, les fiches Data safety, les permissions des binaires et le traitement effectivement réalisé. Les apps ne sont pas modifiées dans ce lot.

Références officielles. [Loi camerounaise n° 2024/017](https://prc.cm/files/2b/9f/21/1055fa3c2251b4c4248fd301f584daaf.pdf), [Données utilisateur Google Play](https://support.google.com/googleplay/android-developer/answer/10144311), [Suppression de compte Google Play](https://support.google.com/googleplay/android-developer/answer/13327111).
