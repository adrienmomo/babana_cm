# SITE-VITRINE — Site Babana pour Odoo 18

## Périmètre

Le module `theme_babana_v18` ajoute huit pages publiques au site Babana, en français et en anglais. Le français est la langue par défaut et l'accueil Odoo est associé à `/babana`. Les formulaires de contact et de candidature utilisent le CRM Odoo. La politique de confidentialité et les CGU sont enregistrées comme pages non publiées et exclues de l'indexation.

## Validation

Base de livraison `13685f62f39ec406581a381de2a84131cad34f1c`. La validation minimale Ubuntu a vérifié les 584 références PostgreSQL vers le filestore. Les étapes `priorite-odoo`, `pages-crm-api` et `registre-crm` ont toutes rendu le code 0. Les tests couvraient `TestRidePoints`, `TestPrioritySettings`, `TestPriorityEndpoints`, la navigation anonyme FR/EN, les deux soumissions jusqu'aux fiches CRM, le refus anonyme de l'API et la non-publication des pages juridiques.

La recette initiale sur `de8c2f7` a validé la compilation des bibliothèques internes, les deux tests npm ciblés, les contrôles Website et CRM, la santé Realtime et la restauration des limites de débit.

## Anomalies préexistantes

- Suite Odoo sur la base initiale : 2 échecs et 5 erreurs sur 2 861 tests, reproduits sans le thème en français. Deux assertions de `payment` attendent `/web/login` et reçoivent `/en/web/login`. Le rapprochement comptable lève un `IndexError` et quatre tests d'export Factur-X lèvent `KeyError: deferred_start_date`.
- Typecheck sur la base initiale : code 2 pour deux appels `zrange` dans les tests Realtime `internal.test.ts` et `outbox.test.ts`. La borne finale numérique est incompatible avec les déclarations TypeScript d'ioredis 6.0.0. Les fichiers concernés sont inchangés dans la base de livraison.
- Une requête anonyme sans préférence de langue peut suivre le repli anglais du contexte HTTP Odoo 18. La recette vérifie le français pour une préférence française ou une langue indisponible, ainsi que l'accès explicite en anglais.

## Mise en service

Confirmer le reverse proxy actif et le site Odoo cible avant l'activation. Sauvegarder ensemble PostgreSQL, le filestore Odoo et les objets MinIO concernés. Vérifier les routes vitrine, Passager, API, Realtime et administration après activation. En cas d'échec, rétablir le routage et la configuration Website précédents avant tout retrait du code du thème.
