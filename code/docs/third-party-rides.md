# Course pour un tiers — validation locale

## Sélecteur sur l’accueil — 28 décembre 2026

Évolution locale de [THIRD-PARTY](../../amoa/specs/THIRD-PARTY-course-pour-un-tiers.md). Le sélecteur est à droite de « Où allez-vous ? ». Le menu initial propose les adresses, les contacts du téléphone et la saisie manuelle. « Moi-même » revient dans le menu si un tiers est sélectionné. Le devis garde la commande et un rappel du bénéficiaire. Le choix est transmis au trajet, aux destinations récentes et aux favoris. Le GPS personnel reste distinct du départ du tiers. Sans adresse du tiers, le trajet demande son départ. Revenir à « Moi-même » rétablit le départ personnel.

- « Moi-même » est le défaut. Aucune fiche passager dans la commande classique. Fermer le menu, le tirer vers le bas ou utiliser Retour ne change pas le trajet.
- « Contacts du téléphone » ouvre le sélecteur Android ACTION_PICK sur une ligne de téléphone. Le système permet de choisir le numéro. Seuls le nom et le numéro sélectionnés sont lus. Aucun accès global au carnet. La sélection préremplit le formulaire manuel. Le nom et le numéro restent modifiables. Seul « Confirmer » applique le choix. Fermer sans confirmer conserve le bénéficiaire précédent. Refus, annulation, module absent ou numéro invalide permettent de continuer manuellement.
- « Quelqu’un d’autre » ouvre la saisie dans le même panneau. Modifier le passager courant, choisir un autre contact ou saisir le numéro. Sans nom, le sélecteur affiche « Passager ». Le téléphone ne figure ni dans le bouton ni dans son libellé accessible. Le contrat de création exige encore un nom, donc un libellé générique localisé est transmis si le nom manque. Aucune vérification SMS.
- « Enregistrer dans mon répertoire » est désactivé à chaque ouverture. Seule la confirmation avec cette option ou l’ajout explicite dans le répertoire écrit une fiche. Dans le formulaire passager, activer l’option puis confirmer enregistre uniquement le nom et le téléphone normalisé dans le trousseau du compte. Aucun champ de lieu ni libellé supplémentaire ne s’affiche. Même si un départ existe, il n’est pas copié. L’ajout ou la modification d’une adresse reste possible séparément dans le répertoire. Les fiches existantes sont conservées. Pas de sauvegarde sur le web sans stockage sécurisé.
- « Adresses enregistrées » permet recherche, ajout, modification et suppression confirmée. Lors de l’ajout, conserver le départ affiché ou en rechercher un autre. Une fiche sans adresse conserve le trajet. Après confirmation de Déborah, vérifier son nom sur l’accueil, puis ouvrir « Où allez-vous ? », choisir son départ et son arrivée et contrôler son nom sur « Votre course ». La commande reprend son nom et son numéro sans nouvelle sélection. Pour « Moi-même », aucune donnée passager n’est transmise. Si les coordonnées diffèrent, choisir explicitement le départ à garder. Seul le remplacement modifie l’origine et invalide le devis. Les arrêts et la destination restent modifiables.

### Modèle et communication

Le trousseau local par compte conserve une liste de `SavedPassenger` avec nom, téléphone normalisé et champs facultatifs `label` et `pickup` (libellé et latitude/longitude). Un numéro par fiche, pas de migration destructive. Les fiches ne sont jamais transmises comme telles. La recherche cartographique existante traite la requête de lieu. La réservation transmet uniquement le passager et les points retenus selon les contrats habituels. La lecture du numéro du commanditaire par Pro est une extension facultative de [la route protégée](contracts/http-api.md). Le fil, le badge et les notifications restent entre titulaire et chauffeur. Voir [l’inventaire et les arbitrages](../../amoa/questions/TIERS-SELECTEUR.md).

La commande reste rattachée au titulaire. La messagerie reste entre le titulaire et le chauffeur. Le passager règle en espèces. Aucun nouveau compte, SMS ou OTP. Voir les contrats HTTP et temps réel pour les contrôles d’accès. Avant production, fixer la durée de conservation des coordonnées en base.

## Validation de l’enregistrement sans adresse

Le formulaire partagé de PassengerSheet distingue la sauvegarde d’un contact de l’édition d’une adresse. Les tests de [sélection](../apps/client/src/screens/__tests__/QuoteScreen.test.tsx) contrôlent les données écrites avec et sans départ connu. Les tests de [trajet](../apps/client/src/screens/__tests__/TripScreen.test.tsx) vérifient le passage des deux points et du passager au devis. Aucun changement du stockage, de la rétention, du contrat API ni de l’écran récapitulatif.

Résultats locaux sur Babana Client, 466 tests réussis sur 466 dans 51 suites. Typage, lint et contrôle Git réussis. Bundle Metro vérifié. Deux simulations locales validées sur OPPO (Client) et Pixel 8 (Pro), depuis un contact téléphonique puis depuis une fiche enregistrée sans adresse. Contrôles effectués sur les numéros présentés dans le composeur sans appel réel, la messagerie, le suivi, le règlement en espèces et l’historique. Pour la deuxième course, le bouton « Sur place » est apparu après déplacement du GPS simulé au départ, initialement distant de 2,87 km. Aucune modification du seuil de proximité.

## Validation du déplacement sur l’accueil

Modifications dans [HomeScreen](../apps/client/src/screens/HomeScreen.tsx), [PassengerSheet](../apps/client/src/components/PassengerSheet.tsx), [QuoteScreen](../apps/client/src/screens/QuoteScreen.tsx) et leurs tests [Accueil](../apps/client/src/screens/__tests__/HomeScreen.test.tsx) et [Devis](../apps/client/src/screens/__tests__/QuoteScreen.test.tsx). Aucun changement de contrat, de stockage ni de service.

Jest Client sous Windows avec délai de 30 secondes par test, 464 tests réussis dans 51 suites. Typage, lint Client et contrôle Git réussis. Le test de reprise du devis avance l’horloge simulée après échéance puis vérifie le bouton au prochain tick. À vérifier sur téléphone avec un contact réel, un nom long et une saisie sans nom. Contrôler aussi la fermeture sans confirmation, la recherche d’adresse, le changement de bénéficiaire et le retour au départ personnel.

## Bilan local antérieur au déplacement, 28 décembre 2026

Base `9320229`, branche `feat/tiers-selecteur-compact`. Tests réussis sur Client (463 tests, 51 suites), Pro (668 tests, 77 suites) et HTTP Odoo (55 tests sur la base isolée `babana_tiers_2812`). Typage, contrats, correspondance des événements et transitions de course validés. Lint sans erreur, neuf avertissements. La recette complète du dépôt reste à exécuter.

Sous Windows, compilation native dans une copie courte de la même révision, sans changement natif. JDK 21, versionCode 12, Gradle `:app:assembleDebug --offline --max-workers=2` avec `-PreactNativeArchitectures` et `-PreactNativeDevServerPort` réglés sur arm64-v8a et 8081 pour Client, x86_64 et 8083 pour Pro. Pour les chemins Windows longs, un script Gradle temporaire chargé avec `-I` a placé le répertoire de construction CMake sur un lecteur court par application et fixé CMAKE_OBJECT_PATH_MAX à 238. Copie et alias temporaires retirés après installation.

Lancement vérifié sur OPPO et Pixel 8 avec les bundles Metro de la branche et les adresses locales Odoo et WebSocket. À valider manuellement sur cette version, notamment le choix entre plusieurs numéros, les deux appels sans lancer de communication réelle, les notifications appareil verrouillé et les parcours complets classique et tiers.

### Fichiers de cette évolution

- [apps/client/src/components/PassengerSheet.tsx](../apps/client/src/components/PassengerSheet.tsx)
- [apps/client/src/i18n/en.ts](../apps/client/src/i18n/en.ts)
- [apps/client/src/passengers.ts](../apps/client/src/passengers.ts)
- [apps/client/src/relativeStore.ts](../apps/client/src/relativeStore.ts)
- [apps/client/src/screens/QuoteScreen.tsx](../apps/client/src/screens/QuoteScreen.tsx)
- [apps/client/src/screens/__tests__/QuoteScreen.test.tsx](../apps/client/src/screens/__tests__/QuoteScreen.test.tsx)
- [apps/driver/src/components/CallButton.tsx](../apps/driver/src/components/CallButton.tsx)
- [apps/driver/src/i18n/en.ts](../apps/driver/src/i18n/en.ts)
- [apps/driver/src/rideFlow/ActiveRidePanel.tsx](../apps/driver/src/rideFlow/ActiveRidePanel.tsx)
- [apps/driver/src/rideFlow/__tests__/ActiveRidePanel.test.tsx](../apps/driver/src/rideFlow/__tests__/ActiveRidePanel.test.tsx)
- [docs/contracts/http-api.md](../docs/contracts/http-api.md)
- [docs/play-store.md](../docs/play-store.md)
- [docs/third-party-rides.md](../docs/third-party-rides.md)
- [packages/contracts/src/http/index.ts](../packages/contracts/src/http/index.ts)
- [packages/contracts/src/http/ride.ts](../packages/contracts/src/http/ride.ts)
- [services/odoo/addons/babana/controllers/ride.py](../services/odoo/addons/babana/controllers/ride.py)
- [services/odoo/addons/babana/tests/test_ride_client_photo.py](../services/odoo/addons/babana/tests/test_ride_client_photo.py)
- [../amoa/questions/TIERS-SELECTEUR.md](../../amoa/questions/TIERS-SELECTEUR.md)

## Contrôles locaux du 22 décembre 2026

| Périmètre | Résultat |
| --- | --- |
| Client | 405 tests réussis, dont le sélecteur simulé, le refus et la saisie |
| Pro | 648 tests réussis, dont le numéro remis au composeur. Jest signale une fermeture tardive |
| Contrats | 214 tests réussis |
| Temps réel | 81 tests réussis sur Redis isolé, propositions, reprise et API interne |
| HTTP Odoo | 54 tests réussis sur une base neuve. Les deux tests ciblés de commande et d’autorisation passent aussi sur base migrée |
| TypeScript et lint | Typage valide, 20 avertissements de lint, aucune erreur |
| Android | Compilation Kotlin Client ARM64 réussie, avertissements de dépréciation |

Les essais sur appareils restent à réaliser. Les données du passager ne doivent pas être utilisées pour contacter une personne réelle pendant ces essais.

## Recette sur OPPO et Pixel 8

1. Actualiser Odoo et le temps réel locaux. Installer le nouveau client Android pour le sélecteur natif.
2. Vérifier une course classique et sa messagerie.
3. Sur l'écran de commande, ouvrir « Commander pour » depuis la barre du bas. Choisir le second numéro d’un contact de test, puis essayer le refus et la saisie manuelle. Vérifier le rejet d’un numéro incomplet. Vérifier que Commander ne bouge pas.
4. Enregistrer un proche, refuser le doublon, modifier, rouvrir, sélectionner (le panneau se referme) et supprimer. Vérifier l’isolation entre comptes.
5. Localisation coupée, avec une adresse Maison : le départ est Maison. Changer le départ, vérifier le tarif. Couper le réseau et réessayer sans créer de doublon.
6. Vérifier la mention tiers sans identité avant acceptation, puis les deux numéros dans le composeur après acceptation, sans appeler. Le chat joint le titulaire.
7. Vérifier la reprise après coupure, l’arrivée, le démarrage, le suivi, la fin, les espèces et la mention dans l’historique.
8. Refaire une course avec annulation et vérifier que les coordonnées deviennent inaccessibles après clôture.

## Fichiers historiques de la fonctionnalité

La traduction anglaise Client contient également des modifications locales antérieures. Les autres fichiers de reprise de session sont exclus de cette liste.

- [apps/client/android/app/src/main/java/cm/babana/client/MainApplication.kt](../apps/client/android/app/src/main/java/cm/babana/client/MainApplication.kt)
- [apps/client/android/app/src/main/java/cm/babana/client/PassengerContacts.kt](../apps/client/android/app/src/main/java/cm/babana/client/PassengerContacts.kt)
- [apps/client/src/__tests__/passengers.test.ts](../apps/client/src/__tests__/passengers.test.ts)
- [apps/client/src/components/PassengerSheet.tsx](../apps/client/src/components/PassengerSheet.tsx)
- [apps/client/src/i18n/en.ts](../apps/client/src/i18n/en.ts)
- [apps/client/src/navigation/types.ts](../apps/client/src/navigation/types.ts)
- [apps/client/src/passengers.ts](../apps/client/src/passengers.ts)
- [apps/client/src/relativeStore.ts](../apps/client/src/relativeStore.ts)
- [apps/client/src/relativeStore.web.ts](../apps/client/src/relativeStore.web.ts)
- [apps/client/src/screens/HistoryScreen.tsx](../apps/client/src/screens/HistoryScreen.tsx)
- [apps/client/src/screens/HomeScreen.tsx](../apps/client/src/screens/HomeScreen.tsx)
- [apps/client/src/screens/QuoteScreen.tsx](../apps/client/src/screens/QuoteScreen.tsx)
- [apps/client/src/screens/TripScreen.tsx](../apps/client/src/screens/TripScreen.tsx)
- [apps/client/src/screens/__tests__/QuoteScreen.test.tsx](../apps/client/src/screens/__tests__/QuoteScreen.test.tsx)
- [apps/client/src/screens/__tests__/TripScreen.test.tsx](../apps/client/src/screens/__tests__/TripScreen.test.tsx)
- [apps/driver/src/__tests__/i18n.test.tsx](../apps/driver/src/__tests__/i18n.test.tsx)
- [apps/driver/src/components/CallButton.tsx](../apps/driver/src/components/CallButton.tsx)
- [apps/driver/src/i18n/en.ts](../apps/driver/src/i18n/en.ts)
- [apps/driver/src/navigation/types.ts](../apps/driver/src/navigation/types.ts)
- [apps/driver/src/rideFlow/ActiveRidePanel.tsx](../apps/driver/src/rideFlow/ActiveRidePanel.tsx)
- [apps/driver/src/rideFlow/ProposalPanel.tsx](../apps/driver/src/rideFlow/ProposalPanel.tsx)
- [apps/driver/src/rideFlow/__tests__/ActiveRidePanel.test.tsx](../apps/driver/src/rideFlow/__tests__/ActiveRidePanel.test.tsx)
- [apps/driver/src/screens/HomeScreen.tsx](../apps/driver/src/screens/HomeScreen.tsx)
- [docs/contracts/http-api.md](../docs/contracts/http-api.md)
- [docs/contracts/realtime-events.md](../docs/contracts/realtime-events.md)
- [docs/third-party-rides.md](../docs/third-party-rides.md)
- [packages/contracts/src/http/history.ts](../packages/contracts/src/http/history.ts)
- [packages/contracts/src/http/index.ts](../packages/contracts/src/http/index.ts)
- [packages/contracts/src/http/ride.ts](../packages/contracts/src/http/ride.ts)
- [packages/contracts/src/realtime/server-to-client.ts](../packages/contracts/src/realtime/server-to-client.ts)
- [packages/contracts/test/http.test.ts](../packages/contracts/test/http.test.ts)
- [services/odoo/addons/babana/controllers/history.py](../services/odoo/addons/babana/controllers/history.py)
- [services/odoo/addons/babana/controllers/ride.py](../services/odoo/addons/babana/controllers/ride.py)
- [services/odoo/addons/babana/models/babana_ride.py](../services/odoo/addons/babana/models/babana_ride.py)
- [services/odoo/addons/babana/tests/test_ride_client_photo.py](../services/odoo/addons/babana/tests/test_ride_client_photo.py)
- [services/odoo/addons/babana/tests/test_ride_controller.py](../services/odoo/addons/babana/tests/test_ride_controller.py)
- [services/realtime/src/http/internal.ts](../services/realtime/src/http/internal.ts)
- [services/realtime/src/proposal/lifecycle.ts](../services/realtime/src/proposal/lifecycle.ts)
- [services/realtime/test/proposal.test.ts](../services/realtime/test/proposal.test.ts)
