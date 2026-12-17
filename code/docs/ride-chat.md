# Messagerie de course

## Pourquoi l’ancien envoi pouvait échouer

Les deux applications appelaient `chat.send` avec un code. Le Client ne recevait aucun accusé et n’affichait pas de résultat d’envoi. Le relais contrôlait la session Redis et le rôle, puis envoyait une seule fois aux sockets ouvertes du destinataire. Une session absente, un destinataire déconnecté ou un code refusé produisaient le même résultat pour l’utilisateur. Aucune copie n’était conservée. La simulation confirme le symptôme côté Client, mais les traces de cette tentative ne permettent pas de distinguer ces cas.

## Fonctionnement

L’acceptation crée le contexte de conversation en inscrivant `assigned_at` dans la course. Cette course est l’identifiant de la conversation. Les courses directes et celles annulées avant acceptation n’ont pas de conversation. Les participants relisent uniquement leur propre historique, y compris après la fin ou l’annulation.

- `GET /api/v1/rides/{rideId}/chat` renvoie les derniers messages, le nom affiché de l’interlocuteur, le droit d’envoi et un curseur `before` pour les messages précédents.
- `POST /api/v1/rides/{rideId}/chat` accepte un texte de 1 à 1 000 caractères ou un code prédéfini du rôle de l’émetteur. Odoo verrouille la course avant de vérifier son état, persiste le message dans PostgreSQL et renvoie le message enregistré. Les tentatives avec la même clé d’idempotence ne dupliquent pas le message.
- `chat.updated` signale la mise à jour aux deux participants après le commit. L’écran recharge les données à la réception, à la reconnexion et au retour au premier plan. Une lecture périodique couvre la perte d’un événement pendant que le chat est ouvert.
- `chat.typing` et `chat.peer.typing` transmettent uniquement un booléen. L’application limite la cadence, arrête le signal à l’envoi ou après inactivité, et efface l’indicateur reçu après trois secondes de silence.
- Le badge compte en base les messages reçus dont `read_at` est vide. L’écran confirme la lecture via `POST /api/v1/rides/{rideId}/chat/read` avec l’identifiant du dernier message reçu chargé à l’écran au premier plan. Un nouveau message arrivé pendant cette lecture reste non lu. `GET .../chat?unreadOnly=1` recharge le compteur à la réception d’un événement, à la réouverture de l’app ou à la reconnexion.
- Au premier plan, un bandeau peut ouvrir la conversation, sauf si elle est déjà à l’écran. En arrière-plan, FCM affiche une notification envoyée après le commit avec le nom de l’expéditeur, l’application destinataire et un aperçu de 120 caractères au maximum, sous réserve des réglages d’affichage d’Android. Elle route vers la conversation grâce à `ride-chat`. Le simulateur `console` masque l’aperçu et le nom dans ses traces. Tester la livraison Android avec une configuration FCM de test.
- Babana Pro autorise la saisie lorsque l’application dispose d’un relevé GPS récent, suffisamment précis et indiquant une vitesse inférieure à 0,5 m/s. À défaut, le chauffeur peut lire. Les trois seuils se règlent par `BABANA_CHAT_STOP_MAX_SPEED_MPS`, `BABANA_CHAT_STOP_MAX_ACCURACY_METERS` et `BABANA_CHAT_STOP_FIX_MAX_AGE_MS` (`apps/driver/config.ts`). La position simulée doit fournir un relevé de vitesse exploitable : sur émulateur, `adb emu geo fix <lon> <lat> 10 8 <nœuds>` chaque seconde, les fournisseurs de test d’`adb` n’en donnant pas.
- Droits (D54, L8-02) : la course et les messages se lisent au nom de l’appelant. Le portail lit les messages de ses courses (`babana_ride_message_rule_mobile`), l’administrateur les lit tous ; personne n’écrit par l’ORM, l’envoi et l’accusé de lecture passent par le contrôleur.
- `chat.send` et `chat.message` restent disponibles pour les anciennes versions. Les messages envoyés par cet ancien flux ne sont pas écrits dans le nouvel historique. Tester le nouveau chat avec les deux applications à jour.

## Fichiers

| Zone | Fichiers principaux |
| --- | --- |
| Odoo | `models/babana_ride_message.py`, `controllers/ride_chat.py`, `controllers/history.py`, registres `__init__.py` et `services/realtime_client.py` dans `services/odoo/addons/babana` |
| Contrats et client réseau | `packages/contracts/src/http/{chat,history,index}.ts`, contrats temps réel, `packages/api-client/src/realtime/connection.ts`, `docs/contracts/realtime-message-map.json` |
| Service temps réel | `services/realtime/src/{http/internal,ws/dispatch,tracking/route}.ts` |
| Interface commune | `packages/ui/src/RideConversation.tsx`, `UnreadMessageBadge.tsx`, variante conversation de `QuickMessages.tsx` |
| Client et Pro | `src/components/RideChat.tsx` dans chaque application, suivi, écrans d’historique, navigation et intégration Firebase |
| Vérification | `packages/contracts/test/ride-chat.test.ts`, tests des écrans de suivi, `test/http-contract/endpoint-coverage.test.ts` |

## Préparation et validation locale

1. Sauvegarder la base de développement et mettre à jour le module Odoo `babana` pour créer la table des messages. Redémarrer Odoo et lancer le service temps réel avec le code et les contrats à jour. Construire les paquets partagés et relancer les deux bundles Metro.
2. Babana Client sur OPPO et Babana Pro sur Pixel_8. Prendre un départ proche du chauffeur disponible, lancer une course et l’accepter. Ouvrir **Messages** sur les deux écrans.
3. Envoyer un texte puis un message rapide dans chaque sens. Vérifier les deux bulles, les heures, l’indicateur de saisie et sa disparition. Fermer et rouvrir le chat, puis couper et rétablir brièvement la connexion d’un appareil.
4. Tester le bandeau hors conversation. Vérifier dans les logs la demande de push local. Avec FCM de test, vérifier aussi l’ouverture depuis une notification Android en arrière-plan et au démarrage.
5. Pour le badge, envoyer deux messages sans ouvrir la conversation destinataire. Vérifier `2`, fermer et relancer l’app, vérifier de nouveau `2`, puis ouvrir le chat et vérifier la disparition du badge. Refaire dans l’autre sens. Pour le push, vérifier un seul aperçu en arrière-plan et l’absence de notification système quand la conversation est déjà à l’écran.
6. Démarrer la course, simuler un déplacement et un arrêt côté Pro, puis terminer le trajet. Ouvrir **Conversation** dans les historiques et vérifier la lecture seule. Refaire le contrôle sur une course annulée après acceptation.

## Vérifications effectuées

- Les 3 tests du contrat chat et les suites Jest ciblées passent, avec 49 tests côté Client et 74 côté Pro, dont les tests de la conversation commune.
- Compilation des paquets partagés, vérification TypeScript des deux applications, des contrats d’intégration et du service temps réel (hors tests), syntaxe Python, cartographie WebSocket et `git diff --check` réussis.
- La vérification TypeScript complète du service temps réel, tests inclus, signale deux appels `zrange` préexistants avec des arguments numériques dans `internal.test.ts` et `outbox.test.ts`.
- Les trois tests HTTP `rideChat`, `markRideChatRead` et `sendRideChat` passent sur la base migrée de `babana-chat-dev`. Ils couvrent les deux rôles, l’accès d’un tiers, l’idempotence, le compteur après reconnexion, la lecture partielle et la lecture après annulation.
- La migration locale ajoute la colonne `read_at` à la table `babana_ride_message`. Odoo, Redis et le service temps réel répondent. Les bundles Android des deux serveurs Metro contiennent le badge, le marquage de lecture et la nouvelle interface.
- Les fichiers compilés du service temps réel et des contrats ont été copiés dans le conteneur local existant, puis le service a été redémarré. Cette mise à jour de développement devra être reproduite par un build d’image si le conteneur est recréé.
- Simulation sur émulateurs faite le 17 décembre (`amoa/questions/RIDE-CHAT-2026-12-17.md`). Le fournisseur push local est `console` : la demande d’envoi est vérifiable dans les logs, mais la livraison d’une notification Android en arrière-plan nécessite FCM de test.
