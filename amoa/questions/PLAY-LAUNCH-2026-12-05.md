# PLAY-LAUNCH — Lancement du test fermé de 14 jours (5 décembre 2026)

Demande : tout faire pour lancer officiellement le test fermé de 14 jours des deux applications,
pages Google Play du site comprises, sans poser de question.

## 1. Site babana.dev (fait, commit 57f1045)

Les trois pages juridiques existaient en brouillon non publié (thème `theme_babana_v18`, rédigées
par un tiers avec des blancs et des formules « à confirmer »). Réécrites en version définitive
(source anglaise + traduction française complète), publiées et indexées ; le pied de page les
affiche automatiquement :

- https://babana.dev/politique-de-confidentialite
- https://babana.dev/cgu — tient lieu de licence utilisateur (EULA)
- https://babana.dev/suppression-compte — lien « suppression de compte » exigé par Google Play

Mises en ligne par l'API Odoo (clé de `babana.env.local`) **et** dans le dépôt (vues, `i18n/fr.po`,
`data/pages.xml`, test `verify_http.py`, README) : un `-u theme_babana_v18` ultérieur redonne le même
contenu. Le serveur de dev n'a pas été mis à jour par `git pull` (copies à la main des coéquipiers
sur le serveur : vérifier `git status` là-bas avant).

**Hypothèses à confirmer** :
- Éditeur nommé : **THC IT, Douala** (le compte développeur Google Play). Raison sociale exacte de
  l'exploitant, RCCM et siège social **non connus** : à ajouter dès que possible.
- Contact données personnelles : formulaire Contact et assistance + **developer@thc-it.cm**
  (aucune adresse dans Odoo : société « My Company » sans e-mail).
- Durées de conservation : celles de `site_parameters.py` (déjà proposées par le rédacteur),
  désormais présentées comme engagements. Plusieurs purges ne sont pas automatisées (README du thème).

## 2. Google Play — Babana (`cm.babana.client`)

Fait : politique de confidentialité ; publicités (aucune) ; identifiant publicitaire (non) ; appli
gouvernementale (non) ; fonctions financières (aucune) ; santé (aucune) ; localisation précise
(« Search nearby » + « One-time location sharing », justification écrite) ; catégorie Maps &
Navigation ; coordonnées publiques (developer@thc-it.cm, https://babana.dev) ; fiche FR complète
(descriptions, icône 512, bannière 1024×500, 4 captures de la course Google Maps du 3 décembre,
déclaration IA pour la bannière — photos du site générées avec Stitch) ; Data safety rempli
(enregistré en brouillon) ; test fermé « Alpha » : tous pays, liste « Babana Project Testers »
(12), URL de retour, **version 2 (1.1) en release enregistrée** (16,5 Mo au téléchargement).

## 3. Google Play — Babana Pro (`cm.babana.driver`)

Fait : politique de confidentialité ; publicités ; identifiant publicitaire ; gouvernementale ;
santé ; fonctions financières (« Other » : solde conducteur, recharge/retrait seulement demandés et
réglés en espèces à l'agence) ; Data safety rempli (brouillon) ; catégorie Maps & Navigation.

Complété le 6 décembre : coordonnées publiques publiées (developer@thc-it.cm, https://babana.dev) ;
fiche FR complète (descriptions, icône, bannière déclarée IA, 5 captures dans l'ordre) ; test fermé
« Alpha » : 178 pays, liste « Babana Project Testers » (12), URL de retour, **version 2 (1.1) en
release brouillon** (16,7 Mo). Vidéo mise en ligne par le maître d'ouvrage
(https://youtube.com/shorts/wpPPaR2ag5A) et déclarations Location permissions et Foreground service
(« User-initiated location sharing ») enregistrées le 6 décembre. Play refuse encore d'enregistrer
la release au-delà du brouillon tant que Sign in details n'est pas rempli.

## 4. Ce qui reste au maître d'ouvrage (bloquant pour l'envoi en revue)

1. **Sign in details**, les deux apps (je ne saisis pas d'identifiants dans un formulaire) :
   téléphone de test et code — passager +237 699 450 102, conducteur +237 690 110 201, code 000000
   (serveur api.babana.dev). Ce formulaire débloque « Target audience ».
2. **Target audience** : 18 ans et plus (âge minimum des CGU), pas destinée aux enfants. Débloque
   l'envoi des deux Data safety (déjà remplis, à enregistrer).
3. **Content rating** (questionnaire IARC) : l'acceptation des conditions IARC m'a été refusée par
   la garde de session. E-mail developer@thc-it.cm, catégorie « All other app types », réponses
   « non » partout sauf : partage de position avec d'autres utilisateurs (oui, conducteur ↔
   passager), échanges entre utilisateurs (messages rapides prédéfinis, appel).
4. ~~**Vidéo de localisation en arrière-plan**~~ (fait le 6 décembre) (Babana Pro, exigée par deux déclarations :
   Location permissions et Foreground service) : enregistrée sur l'AVD, à mettre sur YouTube en
   « Non répertoriée », puis coller le lien. Textes de la déclaration : `code/docs/play-store-declarations.md`.
   Fichiers : `../captures/babana-pro-background-location-fast.mp4` (44 s) et l'original
   (le dossier `captures/` à côté du dépôt contient aussi les images des deux fiches).
5. Babana Pro : une fois 1 fait, ouvrir la release brouillon de la piste « Alpha »,
   « Preview and confirm », puis « Save ».
6. **Publishing overview** de chaque app : « Send changes for review ». Le compteur de 14 jours
   démarre quand la release est publiée sur la piste fermée et que les 12 testeurs l'ont acceptée
   (lien d'adhésion affiché dans l'onglet Testers après publication).

## Constats annexes

- L'app chauffeur a affiché « Babana Pro isn't responding » au repos sur l'AVD (après plusieurs
  heures). Non investigué.
- Selfie approuvé créé à la main pour le chauffeur 711 (base locale) pour enregistrer la vidéo.
- Les mêmes bundles pointent vers le serveur de dev (api.babana.dev) : les testeurs utiliseront
  ce serveur, OTP fixé à 000000.
