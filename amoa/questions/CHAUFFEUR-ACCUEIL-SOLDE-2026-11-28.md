# App Chauffeur : accueil, solde, centre de sécurité — 28 novembre 2026

Demande du maître d'ouvrage (après-midi du 28), avec trois captures d'une application de référence :

- ne plus parler de « solde prépayé » : « Solde » ;
- sur la tuile de l'accueil : « N commande » du jour, puis l'encaissé du jour en gras (« 800 FCFA »), sans « Aujourd'hui » ;
- carte sans rotation, bouton « recentrer » en bas à droite, juste au-dessus du bouton de sécurité ;
- le bouton de sécurité ouvre une feuille du bas : appeler le 117, enregistrer l'audio ;
- un bouton « Solde » au-dessus du bouton de course directe, vers deux écrans (« Argent », puis « Solde » au toucher de la carte du solde) d'où le chauffeur suit son solde et demande recharges et retraits.

## Arbitrages du 28 novembre (questions posées avant le code)

| Question | Réponse |
|---|---|
| Où va un enregistrement audio | **Téléversé au back-office** (file locale hors connexion), rattaché au chauffeur et à la course s'il y en a une ; la supervision l'écoute |
| Recharger / retirer depuis l'app | **Le chauffeur demande, l'agence valide** quand l'argent change de mains (numéro du reçu), ou refuse avec un motif |

## Choix d'implémentation, à confirmer s'ils ne sont pas l'intention

1. **La tuile ouvre toujours « Ma caisse »** (L5-07 : accès permanent depuis l'accueil), puisqu'elle porte l'encaissé du jour. « Mes courses » reste dans le profil et sous « Dernières commandes » de l'écran « Argent ».
2. **« 0 commande », « 1 commande », « 2 commandes »** : singulier jusqu'à 1, règle du français. Le compte est celui du serveur (dernière barre de `GET /drivers/me/activity`).
3. **L'alerte Babana (L8-04) vit maintenant dans la feuille de sécurité**, pendant une course seulement, toujours à appui maintenu. Le bouton « Urgence » en bas à gauche du panneau de course a disparu : le bouton SOS prend sa place, à droite.
4. **Le bouton de sécurité affiche « SOS »** (pas d'icône bouclier dans l'app ; dessin à fournir si souhaité). Pendant un enregistrement : fond rouge, « REC ».
5. **Le 117 est un réglage de build** (`BABANA_POLICE_PHONE_NUMBER`, défaut 117), composé par le composeur du téléphone.
6. **Fonds disponibles au retrait** = solde − retraits déjà demandés − solde minimum (jamais sous zéro ; un minimum négatif est un découvert, il ne se retire pas). Revérifiés à la validation.
7. **Une demande en attente par type** (une recharge, un retrait) : un double envoi ne crée rien.
8. **« Plus »** explique la commission (taux du serveur) et mène à « Ma caisse ». La ligne « Partenaire du service » de la maquette n'a pas d'équivalent chez Babana : non reprise.
9. **Audio : Android seulement**, par un module natif de l'app (MediaRecorder, AAC mono 32 kbit/s ≈ 240 ko/min) — aucune dépendance ajoutée. Durée maximale : 10 min (`BABANA_AUDIO_RECORDING_MAX_MS`). Taille maximale côté serveur : `babana.audio_recording_max_bytes` (10 Mo). Sur iOS, l'option n'apparaît pas.
10. **Limite connue de l'audio** : Android coupe le micro d'une app passée en arrière-plan (service de premier plan « microphone » requis). L'enregistrement est fiable app ouverte ; s'il faut enregistrer écran éteint ou app cachée, c'est une évolution du service de premier plan existant — à décider.

## Invariants

- **Invariant 1** : une écriture par demande, par validation, par refus, par enregistrement terminé. Rien pendant l'enregistrement.
- **Invariant 3** : fonds disponibles, marge avant blocage et blocage sont calculés par le serveur (`availableForWithdrawal`, `marginBeforeBlock`, `blocked`) ; l'app affiche.
- **Invariant 5** : numéro de police, durée et taille maximales d'enregistrement sont des réglages.

## Revue humaine requise

Les demandes de solde créent des mouvements du solde (recharge, nouveau type « Retrait ») : logique financière, lot L5 — pas de fusion sans revue.

## Ce qui est construit

- **Carte** (`@babana/maps`) : rotation désactivée sur tous les fournisseurs ; prop `recenterSignal`.
- **Odoo** : `babana.driver.wallet.request` (menu « Demandes de solde », valider avec le reçu ou refuser avec motif, notification sans montant) ; mouvement `withdrawal` ; `babana.driver.audio.recording` (menu « Enregistrements audio », bouton « Écouter » par URL signée, lecture seule) ; `POST /drivers/me/wallet/requests`, `POST /drivers/me/audio-recordings` ; `GET /drivers/me/wallet` enrichi. Libellés « Solde prépayé » → « Solde ».
- **App Chauffeur** : tuile, bouton « Solde », écrans « Argent » et « Solde », recentrage, centre de sécurité (117, conflit/audio, alerte Babana en course).
- **Jeu de démonstration** : une recharge effectuée, un retrait refusé, une recharge en attente, un enregistrement audio réel (voix de synthèse).

## Vu à l'écran (émulateur, chauffeur de démonstration)

Accueil (tuile, Solde, recentrer, SOS), feuille de sécurité, « Argent », « Solde », demande de recharge envoyée et visible « en attente de l'agence ». **Le back-office (menus « Demandes de solde » et « Enregistrements audio ») n'a pas été ouvert visuellement** : vues validées par la suite de tests seulement — à ouvrir.

## Tests

`make test` complet vert (suite Odoo : 1 376 tests, 0 échec ; paquets, contrats contre le vrai Odoo, bout en bout, scripts, résilience). Il a d'abord trouvé un vrai oubli : les deux nouvelles variables de build n'étaient déclarées ni dans `.env.example` ni dans le Makefile — corrigé. La suite Odoo a aussi attrapé un défaut de la revérification d'un retrait à la validation (fonds disponibles plancher à zéro, puis montant rajouté) : test rouge d'abord, corrigé.

**Pas de passage sur base fraîche cette fois** : le lancement de 11 h 46 sur une base jetable est resté bloqué trois heures sur `test_report_renders_an_actual_pdf` (wkhtmltopdf qui attend une réponse HTTP) et a été arrêté. À relancer après `make reset` ; si le blocage revient, c'est un défaut d'environnement à documenter dans `odoo-pitfalls.md`.

L'enregistrement audio a été essayé sur l'émulateur : permission demandée, bouton « REC », arrêt, fichier de 17 s (82 Ko) reçu par Odoo.

## Points ouverts

- L'émulateur chauffeur a perdu sa résolution DNS (piège connu) : la carte est restée grise pendant la vérification, sans lien avec ce travail. Redémarrage à froid à faire.
- Une demande de recharge de 5 000 FCFA, faite pendant la vérification, attend sur la base de développement (Emmanuel Ndoumbè) : bonne occasion d'essayer la validation au back-office.
