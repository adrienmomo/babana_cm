# Course pour un tiers — validation locale

Spécification : `amoa/specs/THIRD-PARTY-course-pour-un-tiers.md` (27 décembre).

Le client choisit le passager sur l'écran de commande, dans le panneau « Qui monte sur la moto ? » ouvert depuis la barre du bas (`PassengerSheet`). Le sélecteur Android lit seulement le numéro choisi. Les proches sont enregistrés volontairement sur cet appareil dans le stockage sécurisé du compte. La saisie manuelle fonctionne sans permission. Le départ ne change pas avec le passager : c'est celui de la course, la position GPS ou, sans GPS, l'adresse Maison.

La commande reste rattachée au titulaire. La messagerie reste entre le titulaire et le chauffeur. Le passager règle en espèces. Aucun nouveau compte, SMS ou OTP. Voir les contrats HTTP et temps réel pour les contrôles d’accès. Avant production, fixer la durée de conservation des coordonnées en base.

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
3. Sur l'écran de commande, ouvrir « Qui monte sur la moto ? » depuis la barre du bas. Choisir le second numéro d’un contact de test, puis essayer le refus et la saisie manuelle. Vérifier le rejet d’un numéro incomplet. Vérifier que Commander ne bouge pas.
4. Enregistrer un proche, refuser le doublon, modifier, rouvrir, sélectionner (le panneau se referme) et supprimer. Vérifier l’isolation entre comptes.
5. Localisation coupée, avec une adresse Maison : le départ est Maison. Changer le départ, vérifier le tarif. Couper le réseau et réessayer sans créer de doublon.
6. Vérifier la mention tiers sans identité avant acceptation, puis les coordonnées et le numéro du composeur après acceptation. Le chat joint le titulaire.
7. Vérifier la reprise après coupure, l’arrivée, le démarrage, le suivi, la fin, les espèces et la mention dans l’historique.
8. Refaire une course avec annulation et vérifier que les coordonnées deviennent inaccessibles après clôture.

## Fichiers de la fonctionnalité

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
