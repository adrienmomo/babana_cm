# DRIVER-SIGNUP — un numéro client bloquait l'inscription chauffeur (18 décembre 2026)

Signalement : « New Drivers get stuck at uploading their documents. »

## Constat (serveur de dev, lecture seule)

- Depuis le 17 décembre 18 h 31, **chaque** dépôt de pièce (`POST /api/v1/driver/documents`)
  répond 401, corps de 106 octets : « ce compte n'est pas un compte chauffeur ». Le jeton est
  valide ; c'est le compte qui n'a pas de fiche `babana.driver`.
- Ces 401 viennent de trois comptes **clients** (numéros finissant par 9995, 6312, 3608), créés
  dans Babana les 3, 7 et 11 décembre ; deux ont commandé des courses (11 et 4). Aucun compte n'a
  été créé cette semaine : ce ne sont pas des numéros neufs.
- Cause : `_babana_find_or_create_from_phone` (et le chemin Google) rend le compte existant
  **avec son rôle d'origine** (L1-03R). Babana Pro reçoit donc une session client ; l'app ne
  regarde pas le rôle, route vers l'inscription (`driverStatus` absent), et chaque pièce est
  refusée. Message affiché sous la pièce : « Vous devez être connecté pour continuer. » — alors
  que la personne est connectée.
- Reproduit sur émulateur : Babana Pro 1.7 (versionCode 8) construit vers api.babana.dev, connexion
  avec le client de démonstration (+237 699 450 102, code fixe) : « Nadège Eloundou » à l'étape 1,
  puis le même message sur la pièce d'identité ; le 401 correspondant dans le journal nginx
  (06 h 45). Rien n'a été écrit (refus avant le stockage).

La spécification L1-01 dit « selon `role`, créer ou rattacher le `babana.driver` » ; le code avait
retenu « un compte garde son rôle d'origine » sans arbitrage.

## Décision du 18 décembre (option 1)

Un numéro (ou un compte Google) déjà client est **refusé** à la connexion chauffeur, avec un
message clair. Écartée pour l'instant : un même compte client et chauffeur (le rôle se déduit
par compte, pas par app ; le client deviendrait chauffeur dans Babana aussi, et la connexion à
Babana Pro fermerait sa session Babana — un appareil par chauffeur).

## Fait

- Serveur : `res.users._babana_check_sign_in_role` — `role=driver` sur un compte client lève
  `AccountIsClient`, traduit en **`ACCOUNT_IS_CLIENT` (409)** par `POST /auth/otp/verify` et
  `POST /auth/google`. Ni session, ni candidature. Un compte chauffeur se connecte toujours depuis
  les deux apps (inchangé).
- Contrat : code ajouté au catalogue C-01 (`errors.ts`), aux erreurs des deux routes,
  `docs/contracts/http-api.md`.
- Apps : phrase « Ce numéro est celui d'un compte client Babana. Pour devenir chauffeur,
  inscrivez-vous avec un autre numéro. » (`@babana/api-client`, commune aux deux apps), affichée
  par l'écran de connexion de Babana Pro.
- Babana Pro : une session **déjà ouverte** sur un compte client (les trois testeurs) est fermée
  au démarrage, dès que `GET /me` répond `role: client`, et l'écran de connexion affiche la même
  phrase. Hors ligne, rien n'est décidé (le rôle de la session restaurée est inconnu).

## Tests

Vus rouges avant le code, verts après :
- `test_otp_login.py` : `test_client_number_is_refused_in_the_driver_app` (409, aucune fiche
  chauffeur, aucun jeton émis, le compte reste utilisable comme client) ; le test qui figeait
  l'ancien comportement (`test_existing_account_keeps_its_original_role`) est remplacé par
  `test_existing_driver_keeps_its_role` (le sens chauffeur → Babana reste inchangé).
- `test_auth.py` : `test_client_account_is_refused_as_driver` (même règle par Google).
- App chauffeur : `auth.test.ts` (fermeture et message, une fois), `AppNavigator.test.tsx`
  (compte client restauré → connexion ; hors ligne → pas de déconnexion).

## Points ouverts

1. **Les trois testeurs** : avec la version 8, ils restent sur l'écran des pièces jusqu'à
   « Effacer les données » de l'app ; ils verront alors le refus (message générique en version 8,
   la phrase en version 9). Pour devenir chauffeurs, il leur faut un autre numéro.
2. **Sens inverse** (numéro chauffeur dans Babana) : non traité. Les routes de course ne vérifient
   pas que le compte est client ; ce n'est pas une impasse comme celle-ci, mais ce n'est pas
   prévu non plus.
3. Si un même compte doit un jour être client et chauffeur, je propose D-suivant : le rôle porté
   par la session (l'app qui se connecte), pas par le compte — à arbitrer avant tout code.

## Revue humaine requise

Authentification (L1) : à relire avant fusion.
