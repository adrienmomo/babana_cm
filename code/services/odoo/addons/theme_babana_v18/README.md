# Babana pour Odoo 18

Module `theme_babana_v18`, version `18.0.1.0.0`. Le thème conserve les dix pages, la charte Babana, les logos, le favicon, Plus Jakarta Sans et les visuels du thème Odoo 19. Les sources anglaises et le catalogue `i18n/fr.po` fournissent les deux langues.

## Installation sur l’instance locale Odoo 18

1. Identifier le conteneur Odoo qui publie le port 8070. Décompresser l’archive dans son répertoire d’addons personnalisés. Le manifeste doit se trouver sous `theme_babana_v18/__manifest__.py`.
2. Vérifier que ce répertoire conteneur figure dans `addons_path`. Adapter le chemin ci-dessous si le montage utilise un autre emplacement.
3. Ouvrir [Odoo 18 local](http://localhost:8070/web). En mode développeur, actualiser la liste des applications. Website et Website CRM sont les dépendances déclarées. Sélectionner le site Babana et appliquer **Babana (Odoo 18)** dans l’éditeur de thèmes Website.
4. Ouvrir [l’accueil local](http://localhost:8070/?debug=assets) en navigation privée. Le thème configure le français par défaut et propose l’anglais dans le sélecteur natif. L’accueil public `/` sert la page Website `/babana`.

```sh
docker ps --filter publish=8070 --format '{{.Names}} {{.Image}} {{.Ports}}'
ODOO18=nom_du_conteneur_odoo18
ADDON18=/mnt/extra-addons/theme_babana_v18
docker exec "$ODOO18" odoo --version
docker exec "$ODOO18" test -f "$ADDON18/__manifest__.py"
docker exec "$ODOO18" python3 -c "from odoo.tools.translate import PoFileReader; rows=list(PoFileReader('$ADDON18/i18n/fr.po')); assert len(rows)==510 and all(row['module']=='theme_babana_v18' for row in rows); print(len(rows), 'references OK')"
docker exec "$ODOO18" python3 -c "import sass; sass.compile(filename='$ADDON18/static/src/scss/theme.scss'); print('SCSS OK')"
```

Pour mettre à jour une installation existante de cette variante, remplacer `nom_de_la_base_odoo18` par la base locale cible. Ces commandes supposent l’image officielle et son point d’entrée standard.

```sh
docker exec "$ODOO18" /entrypoint.sh odoo -d nom_de_la_base_odoo18 -u theme_babana_v18 --stop-after-init --no-http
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

- Vérifier les pages publiques en navigation privée en français et en anglais à 390, 768 et 1 440 px. Contrôler les liens, les CTA, le CSS, les deux logos, le favicon et les sélecteurs de langue.
- Tester la recherche accentuée et non accentuée, les filtres et le message sans résultat dans la FAQ. Insérer les sept snippets dans une page de test depuis Website Builder.
- Envoyer des données fictives via les deux formulaires en recette. Vérifier la confirmation, la fiche CRM et la conservation des champs. Configurer l’équipe CRM selon les paramètres du site.
- Vérifier les deux pages juridiques en tant qu’éditeur. Elles sont livrées en brouillon et non indexées. Les boutons des stores attendent leurs liens officiels.
- En multisite, comparer un second site avant et après l’application du thème au site Babana. Odoo copie les vues, menus, pages et assets sur le site sélectionné.

## Portage technique

La FAQ utilise `publicWidget` sur Odoo 18. Le sélecteur de langue passe les paramètres à QWeb via des `t-set` dans le bloc d’appel. Le CSS conserve les variables `--btn-*` utilisées par le bundle Odoo 18. Les identifiants et chemins du module, y compris les références du catalogue français et le hook d’activation du thème, utilisent le nom `theme_babana_v18`.

[Provenance des visuels](VISUELS.md)
