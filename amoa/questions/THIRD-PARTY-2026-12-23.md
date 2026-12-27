# THIRD-PARTY — course pour un tiers, relecture du commit c1db239 (23 décembre 2026)

Commit tiré du dépôt le 23 décembre : `c1db239` « Réserver une course pour un tiers depuis Babana
Client et contacter le passager depuis Babana Pro », auteur « Codex (local) », 22 décembre 20:42,
38 fichiers, +768 / −23. Relu et vérifié ici ; aucun code modifié par cette relecture.

## Ce que fait le commit

- **Client** : sur « Votre trajet » et sur le devis, choix d'un passager — contact du téléphone
  (module natif `PassengerContacts`, sélecteur Android, aucune permission de lecture des contacts)
  ou saisie d'un nom et d'un numéro. Des proches peuvent être enregistrés sur le téléphone, dans le
  trousseau sécurisé (`react-native-keychain`), jamais dans le navigateur. Changer de passager
  redemande le départ. Le devis affiche « Le passager paie le chauffeur en espèces ». L'historique
  marque ces courses.
- **Chauffeur** : avant acceptation, seulement « Course commandée pour un tiers » ; après, nom et
  numéro du passager, et « Appeler le passager » compose son numéro. La photo du client n'est plus
  montrée pour ces courses.
- **Serveur** : `babana.ride.passenger_name` / `passenger_phone` (groupe `base.group_system`,
  invisibles du back-office courant) ; `POST /api/v1/rides` accepte `passenger` (numéro normalisé
  en `+237…`) ; nouveau `GET /api/v1/rides/{id}/passenger`, réservé au chauffeur affecté et aux
  états où chauffeur et client sont ensemble, `Cache-Control: no-store`. Le service temps réel ne
  transporte qu'un indicateur `thirdParty`, jamais le numéro du passager ; il remplace aussi le
  numéro du client par `null` pour ces courses.
- La course reste rattachée au titulaire ; la messagerie reste entre titulaire et chauffeur.

## Vérifié

| Contrôle | Résultat |
| --- | --- |
| `tsc --noEmit` client, chauffeur, temps réel | vert |
| `make lint` | vert, 9 avertissements (inchangé) |
| Client / Chauffeur (Jest) | 417/417, 666/666 |
| Contrats | 214/0 |
| Temps réel | 325/0 |
| Odoo, `TestRideController`, `TestRideClientPhoto`, `TestRideHistory` (avec `-u babana`) | 54 tests, 0 échec, 0 erreur |

Point suivi et levé : une course reprise après coupure garde l'indicateur tiers — l'instantané de
reprise passe par `controllers/internal.py::_active_ride`, qui reprend
`_babana_driver_ride_details()`.

Sans le module natif (APK antérieure), le lien « Choisir dans les contacts » est masqué ; la saisie
manuelle reste possible.

## Écarts au protocole

1. **Aucune spécification ni décision.** Rien dans `amoa/specs` ni dans `01-architecture.md` ne
   couvre la course pour un tiers. Le commit tranche pourtant des questions de produit (§ suivant).
2. **Aucune entrée de rapport, aucun identifiant de tâche.** Rien dans `amoa/questions/`, message
   de commit sans préfixe. Le compte rendu est dans `code/docs/third-party-rides.md`, documentation
   technique, pas état de session.
3. **Écran jamais ouvert** (définition de fini, point 9) : la recette sur OPPO et Pixel 8 est
   « à réaliser » selon le document du commit. Tant qu'elle ne l'est pas, la fonctionnalité n'est
   pas finie.
4. **Conservation des données ouverte** : le numéro d'une personne qui n'a pas de compte reste en
   base sans limite. Le document du commit le reconnaît (« avant production, fixer la durée de
   conservation »).
5. Mineur : dans `TripScreen.tsx`, un import est placé avant celui de `React`.

## Décisions à arbitrer

Aucune n'est numérotée ici ; c'est au débrief de le faire, ou non.

- **Je propose D-suivant (principe)** : un client peut commander une course pour un tiers sans
  compte. Nom et numéro du passager, saisis ou choisis dans les contacts ; aucun SMS, compte ni
  OTP pour le passager.
- **Je propose D-suivant (visibilité)** : avant acceptation, le chauffeur sait seulement que la
  course est pour un tiers ; après, il reçoit nom et numéro du passager, tant que la course est en
  cours. À relire face à D80, qui protège l'identité du *client* : le passager n'est pas client,
  mais c'est la première fois qu'un nom saisi par un client atteint un chauffeur.
- **Je propose D-suivant (conservation)** — à décider avant production : effacer
  `passenger_name` / `passenger_phone` à la clôture de la course (`settled`, `cancelled`), ou après
  un délai fixé en paramètre (invariant 5). Le commit les garde indéfiniment.
- **À confirmer** : le passager paie en espèces, la messagerie reste avec le titulaire, la photo du
  titulaire n'est pas montrée au chauffeur, et l'historique du titulaire marque ces courses.
- **À confirmer** : les proches enregistrés restent sur le téléphone seulement (pas de synchronisation
  entre appareils, rien sur le web).

## Suite donnée le 23 décembre

À la demande du maître d'ouvrage : Odoo redémarré (module déjà mis à jour par les tests), service
temps réel reconstruit, APK Client reconstruite pour le sélecteur natif, en vue de la recette sur
appareil.

## Recette sur les deux émulateurs (23 décembre, après redémarrage à froid)

Course `db78a214-…` : client démo pour « Awa Test · +237690000001 » (numéro fictif), départ GPS
(Akwa), arrivée Deïdo, 1 175 FCFA, jusqu'à `settled`.

**Conforme**
- Saisie manuelle : numéro incomplet refusé (« Indiquez un nom et un numéro camerounais valide de
  9 chiffres. ») ; numéro complet accepté ; le départ est vidé et redemandé.
- Devis : « Pour quelqu'un d'autre », « Awa Test · +237690000001 », « Le passager paie le chauffeur
  en espèces ».
- Proposition chauffeur : « Course commandée pour un tiers », ni nom ni numéro.
- Après acceptation : « Awa Test · +237690000001 », « Appeler le passager » ouvre le composeur sur
  +237 6 90 00 00 01 (pas le numéro du client), photo du client absente.
- Sur place, démarrage, fin, encaissement : le déroulé habituel, mention tiers gardée jusqu'au bout.

**Écarts vus à l'écran** (à trancher avec les décisions ci-dessus)
- Écran d'attente du client : « Paiement en espèces au chauffeur » — pas la mention du passager
  affichée sur le devis.
- Suivi du client : « Rejoignez-le pour commencer la course », « Il vous attend depuis … » — écrit
  pour un client qui monte lui-même.
- Encaissement chauffeur : « Confirmez le montant reçu du client » et « Notez votre client » — c'est
  le passager qui paie, et la note porte sur un titulaire absent.
- Titre chauffeur « En route vers le client ».
- Base, après `settled` : `passenger_name` / `passenger_phone` toujours présents (conservation).

**Non vu** : sélecteur de contacts sur un vrai contact (aucun contact sur l'émulateur), proches
enregistrés, annulation, mention dans l'historique, reprise après coupure réseau.

Effet de bord : le chauffeur démo est passé de 78 à 75 de priorité (deux propositions expirées
pendant la mise au point de l'automatisation, et un passage hors ligne involontaire).

## Reprise du flux sur le modèle Yango (27 décembre)

À la demande du maître d'ouvrage, d'après la vidéo `WhatsApp Video 2026-12-27 at 08.54.51.mp4`
(Yango, « Commande à une autre personne ») : Commander fixe, passage fluide d'une vue à l'autre.
Spécification écrite à sa demande : `amoa/specs/THIRD-PARTY-course-pour-un-tiers.md`. Elle ne
tranche aucune des décisions ci-dessus.

**Arbitrages du maître d'ouvrage (27 décembre)**
- Le départ du passager n'est plus redemandé : c'est le départ de la course, la position GPS ou,
  sans GPS, l'adresse Maison.
- Le nom reste un champ visible, à côté du numéro.
- Laissé sans réponse : l'interrupteur « Enregistrer ce passager » est gardé tel quel.

**Construit**
- Écran de commande : barre fixe en bas (espèces, Commander, « Pour quelqu'un d'autre »), hors de
  la zone qui défile ; pastille « Course pour {nom} ✕ » au-dessus. Choisir ou retirer le passager
  ne redemande pas d'estimation.
- `PassengerSheet` (remplace `PassengerPicker`) : panneau sur fond assombri (fondu natif du
  `Modal` et `Appear kind="sheet"`, rien ne part d'un état caché), remonté au-dessus du clavier.
  Un proche enregistré touché est choisi et le panneau se referme.
- « Votre trajet » ne porte plus le choix du passager ; il le transmet.
- Accueil : GPS en erreur, départ sur Maison si elle existe, carte recentrée dessus ; une position
  fraîche la remplace. La carte « Nous ne savons pas où vous êtes » reste.

**Test modifié, par changement de spécification et non pour suivre le code** : « le montant
au-dessus de « Commander », le détail décomposé en dessous » (10 décembre) devient « le montant
au-dessus du détail, Commander dans la barre fixe sous les deux ». Le but du 10 décembre —
Commander touchable sans défiler — est gardé, et renforcé.

**Je propose D-suivant (départ par défaut)** : sans GPS, le départ d'une course est l'adresse
Maison du client. Cela vaut pour toutes les courses, pas seulement pour un tiers : l'accueil ne sait
pas encore pour qui sera la course.

**Vu sur l'émulateur (Pixel, emulator-5556)** : barre fixe, Commander à la même place (y ≈ 1985 px)
avant le choix, panneau ouvert et après le choix ; fondu à l'ouverture et à la fermeture ; panneau
au-dessus du clavier texte puis du pavé numérique ; enregistrement d'un proche (« Awa Test ·
+237690000001 », numéro fictif) et choix direct ; pastille et sa croix ; « Votre trajet » sans
choix du passager ; localisation coupée : départ « Bonamoussadi, Douala » (Maison), carte recentrée,
estimation depuis Maison (975 FCFA).

**Non vu** : export web, sélecteur de contacts sur un vrai contact, commande menée jusqu'au
chauffeur avec ce nouveau flux.

**Écart à la vidéo laissé tel quel** : la fermeture du panneau est un fondu (`Modal`), pas la
descente inverse de la montée. Une vraie descente demanderait une animation de sortie, interdite
par `motion.ts` (WHITE-SCREEN).

**Contrôles du 27 décembre** : Odoo 1 472 tests, 0 échec ; Client 431 (417 avant), Chauffeur 666,
contrats 185, et les autres espaces verts ; lint sans erreur ; typecheck vert après correction de
`test/config/no-layout-animations.test.ts` (tuple sans `as const`, rouge sur `master` avant ce
travail, qui empêchait `make typecheck` d'aboutir). **Restent rouges, et l'étaient déjà sur
`master` sans ce travail** (vérifié après mise de côté des changements) :
`test/config/app-names.test.ts` (nom sous l'icône iOS, `LaunchScreen.storyboard`, apps Client et
Chauffeur), `test/http-contract/endpoint-coverage.test.ts`, et le script de test de
`@babana/i18n` (16 tests verts, sortie 1). Non traités ici : hors du périmètre THIRD-PARTY.

## Panneaux glissés du doigt (27 décembre, suite)

À la demande du maître d'ouvrage : la feuille de l'écran de commande monte et redescend au doigt,
le panneau du passager se ferme tiré vers le bas. Même mécanique que `SwipeButton` (app
Chauffeur) : `PanResponder` et Reanimated, aucune bibliothèque de gestes ajoutée. Spécification
complétée (critères 13 et 14). Titre du panneau changé à sa demande : « Qui monte sur la moto ? »
(anglais « Who’s getting on the bike? »).

**Deux défauts trouvés sur l'émulateur, corrigés avant commit**
- La carte mesurée puis redimensionnée (estimation, puis mesure) ne redessinait plus ses tuiles
  (carte web Leaflet, « tile memory limits exceeded ») : sa hauteur vient désormais de la fenêtre
  seule, fixe dès la première image.
- La poignée du panneau du passager, placée dans son `ScrollView`, ne recevait pas le geste : sur
  Android le défilement natif le prend avant le JavaScript. La tête du panneau est sortie de la
  zone qui défile, et prend le geste dès le toucher.

**Vu sur l'émulateur** : feuille montée puis redescendue au doigt, carte entière ; panneau ouvert
avec le nouveau titre, puis fermé tiré vers le bas. **Non vu** : retour sur ressort d'un geste trop
court (couvert par les tests), lecteur d'écran réel, export web.
