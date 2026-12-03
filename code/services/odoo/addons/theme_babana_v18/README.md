# Babana pour Odoo 18

Module `theme_babana_v18`, version `18.0.1.2.0`. Le thème comprend huit pages publiques et trois brouillons. Il conserve la charte Babana, les logos, le favicon, Plus Jakarta Sans et les visuels du thème Odoo 19. Les sources anglaises et le catalogue `i18n/fr.po` fournissent les deux langues.

## Installation sur l’instance locale Odoo 18

1. Identifier le conteneur Odoo qui publie le port 8070. Décompresser les deux modules dans son répertoire d’addons personnalisés. Vérifier la présence des manifestes `theme_babana_v18/__manifest__.py` et `babana_website_intake/__manifest__.py`.
2. Vérifier que ce répertoire conteneur figure dans `addons_path`. Adapter le chemin ci-dessous si le montage utilise un autre emplacement.
3. Ouvrir [Odoo 18 local](http://localhost:8070/web). En mode développeur, actualiser la liste des applications. Website et la passerelle `babana_website_intake` sont les dépendances déclarées. Sélectionner le site Babana et appliquer **Babana (Odoo 18)** dans l’éditeur de thèmes Website.
4. Ouvrir [l’accueil local](http://localhost:8070/?debug=assets) en navigation privée. Le thème configure le français par défaut et propose l’anglais dans le sélecteur natif. L’accueil public `/` sert la page Website `/babana`.

```sh
docker ps --filter publish=8070 --format '{{.Names}} {{.Image}} {{.Ports}}'
ODOO18=nom_du_conteneur_odoo18
ADDON18=/mnt/extra-addons/theme_babana_v18
docker exec "$ODOO18" odoo --version
docker exec "$ODOO18" test -f "$ADDON18/__manifest__.py"
docker exec "$ODOO18" python3 -c "from odoo.tools.translate import PoFileReader; rows=list(PoFileReader('$ADDON18/i18n/fr.po')); assert rows and all(row['module']=='theme_babana_v18' for row in rows); print(len(rows), 'references OK')"
docker exec "$ODOO18" python3 -c "import sass; sass.compile(filename='$ADDON18/static/src/scss/theme.scss'); print('SCSS OK')"
```

Pour mettre à jour une installation existante de cette variante, installer d’abord la passerelle selon la [procédure de mise à jour et de reprise](../babana_website_intake/README.md), puis remplacer `nom_de_la_base_odoo18` par la base locale cible. Ces commandes supposent l’image officielle et son point d’entrée standard. L’option `--i18n-overwrite` applique le catalogue du thème aux termes existants. Vérifier les éventuelles traductions personnalisées sur une copie de la base avant la mise à jour.

```sh
docker exec "$ODOO18" /entrypoint.sh odoo -d nom_de_la_base_odoo18 -u theme_babana_v18 --i18n-overwrite --stop-after-init --no-http
docker restart "$ODOO18"
docker logs --since 5m "$ODOO18"
```

## Recette fonctionnelle

| Page | Route |
|---|---|
| Accueil | `/` |
| Nos services | `/nos-services` |
| Passagers | `/passagers` |
| Devenir conducteur partenaire | `/devenir-conducteur` |
| Sécurité | `/securite` |
| À propos | `/a-propos` |
| Contact et assistance | `/contact-assistance` |
| FAQ | `/faq` |
| Politique de confidentialité | `/politique-de-confidentialite` |
| Conditions générales d’utilisation | `/cgu` |
| Suppression de compte | `/suppression-compte` |

- Vérifier les pages publiques en navigation privée en français et en anglais à 390, 768 et 1 440 px. Contrôler les liens, les CTA, le CSS, les deux logos, le favicon et les sélecteurs de langue.
- Tester la recherche accentuée et non accentuée, les filtres et le message sans résultat dans la FAQ. Insérer les sept snippets dans une page de test depuis Website Builder.
- Envoyer des données fictives via les deux formulaires en recette. Vérifier la confirmation, le dossier dans le menu Babana correspondant et la conservation des champs. Tester également le formulaire standard `/contactus` et les copies enregistrées dans les pages.
- Vérifier les trois brouillons en tant qu’éditeur et confirmer leur absence du sitemap et de la navigation publique. Les liens Google Play indiquent la restriction aux testeurs autorisés.
- En multisite, comparer un second site avant et après l’application du thème au site Babana. Odoo copie les vues, menus, pages et assets sur le site sélectionné.

## Portage technique

La FAQ utilise `publicWidget` sur Odoo 18. Le sélecteur de langue passe les paramètres à QWeb via des `t-set` dans le bloc d’appel. Le CSS conserve les variables `--btn-*` utilisées par le bundle Odoo 18. Les identifiants et chemins du module, y compris les références du catalogue français et le hook d’activation du thème, utilisent le nom `theme_babana_v18`.

[Provenance des visuels](VISUELS.md)

## Préparation des pages juridiques et des téléchargements

Les URL de Google Play et les paramètres à valider sont dans `models/site_parameters.py`. Les deux URL actuelles correspondent à des tests internes et les invitations sont gérées dans Google Play. Au lancement, remplacer les URL et adapter l’avis de test interne dans `views/downloads.xml` et `i18n/fr.po`. Aucun lien iOS n’est fourni.

Les CGU, la politique de confidentialité et la demande de suppression restent non publiées et non indexées. Le pied de page ne présente leurs liens que pour les pages publiées sur le site concerné. La publication nécessite la validation de l’exploitant et de ses coordonnées, du droit applicable avec les procédures en vigueur, des paramètres commerciaux, des versions effectivement distribuées et de l’exploitation des demandes. Le formulaire Contact et assistance est le canal provisoire. Les adresses e-mail proposées restent à confirmer.

### Conservation à valider

Les valeurs proposées affichées dans la politique ne configurent aucune purge. Le code métier dispose d’une purge OTP par autovacuum (deux jours par défaut), d’une purge du journal d’audit (730 jours par défaut) et d’une purge des traces GPS détaillées sur les versions qui possèdent le modèle (365 jours par défaut, avec protection des incidents ouverts). La purge des traces n’efface pas le champ de polyline écrit séparément sur la course. La rotation de 30 jours est un objectif : le script de sauvegarde versionné prévoit une rotation distante de 14 jours et la configuration réelle reste à confirmer.

Avant publication, confirmer la configuration effective et mettre en place ou vérifier les traitements manquants pour les candidatures, comptes inactifs, anciens selfies, audios, champs GPS résiduels, historique, demandes d’assistance et de suppression, fichiers externes et sauvegardes. Déterminer le régime des pièces comptables, les exceptions et un calendrier vérifiable, y compris après restauration. Instruire les demandes de suppression selon la [procédure opérationnelle](../babana_website_intake/README.md#suppression-de-compte-et-validation-avant-publication).

Mettre à jour les deux modules avec `-u babana_website_intake,theme_babana_v18 --i18n-overwrite` sur une copie locale lorsque la passerelle est déjà installée. Vérifier aussi les copies de pages éditées et leurs traductions avant toute publication.
