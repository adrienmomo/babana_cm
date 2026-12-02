# Annulation par le chauffeur : des points de priorité en moins — 2 décembre 2026

Demande du maître d'ouvrage : « quand le chauffeur annule une course en cours, sa priorité baisse
d'un nombre réglable dans l'administration, 5 par défaut ». « Rider » a été lu comme le chauffeur
(celui qui a une priorité) ; le client n'en a pas.

## Ce qui a été fait

- **Serveur.** Nouveau réglage `babana.priority_driver_cancel_penalty` (5 par défaut),
  Paramètres > Babana > Priorité des chauffeurs > Points de course : « − 5 par course acceptée
  puis annulée par le chauffeur », à côté du −1 et du +1 existants ; refusé s'il est négatif.
  `action_cancel` retire ces points de course quand le chauffeur annule une course `assigned` ou
  `in_progress` — dans l'écriture de l'annulation, comme le −1 du refus (invariant 1). Ligne de
  journal `cancelled` (« Course annulée par le chauffeur »). Borné à 0, comme le reste.
- **Pas de pénalité** : annulation par le client ou un superviseur ; « client absent » (le client
  est en faute, et le chauffeur a attendu le délai) ; course directe (il l'a saisie lui-même — un
  client de la rue qui change d'avis n'est pas un client laissé en plan) ; réglage à 0 (aucune
  ligne écrite).
- **Contrat.** `RidePointsLogEntry.kind` accepte `cancelled`. Une app plus ancienne, qui valide la
  réponse, refuserait une page du journal qui en contient une — sans conséquence tant que l'app
  n'est pas publiée, à garder en tête sinon.
- **App Chauffeur.** « Course annulée » dans le journal des points ; textes de « Ma priorité » et du
  journal complétés. **Défaut trouvé à l'émulateur** : la tuile « Priorité » de l'accueil ne se
  relisait qu'au retour sur l'écran ; une course annulée (ou une proposition manquée) se déroule
  sur l'accueil même, la tuile restait donc à l'ancien chiffre. Elle est maintenant relue à chaque
  retour au repos (test rouge d'abord, puis vert).

## Vu sur les émulateurs

Deux courses commandées par le client (5554), acceptées puis annulées « Panne de moto » par le
chauffeur (5556) : 119 → 114 (avant le correctif de la tuile, lu après relance), puis 114 → 109
sans relance. Journal : deux lignes « Course annulée −5 » (soldes 94, 89). Réglage vu dans
l'administration Odoo avec 5.

## Tests

Odoo `test_driver_priority.py` : 9 cas d'annulation (accepted, started, réglage, zéro, borne 0,
client/superviseur, client absent, course directe, défaut) et le réglage (écriture, refus d'un
négatif, 5 affiché par défaut). App : journal `cancelled` (`PriorityScreens.test.tsx`), priorité
relue au retour au repos (`HomeScreen.test.tsx`).

## `make test` : la suite d'intégration est instable, sans lien avec ce lot

Lint, Odoo (1 278), contrats, api-client, temps réel, apps Client (243) et Chauffeur (510) : verts.
La suite d'intégration (`test/`) a échoué deux fois, et s'est bloquée deux fois :

- **Cause des échecs.** `concurrency/ride-transitions` et `concurrency/dispatch-replay` posent
  leurs chauffeurs aux mêmes coordonnées (≈ 4,05 ; 9,70), et `node --test` lance les fichiers de
  `test/` en parallèle (le service temps réel, lui, force `--test-concurrency=1`). Un chauffeur
  d'un fichier — ou d'un passage précédent, encore « disponible » pendant les 45 s de grâce de
  déconnexion — reçoit la course de l'autre : « chauffeur inattendu », ou le chauffeur attendu
  « jamais apparu dans nearby.drivers ». Même symptôme le 1er décembre, avant ce lot.
- **Preuve que ce lot n'y est pour rien.** Scénario 1 seul, pool vide : vert avec la pénalité à 0
  (le code n'écrit alors rien, comme avant) et vert avec 5. Le nettoyage entre itérations de ce
  fichier annule pourtant en tant que chauffeur, donc perd des points : la priorité ne fait
  qu'ordonner les chauffeurs, elle n'en retire aucun.
- **Cause du blocage.** Un test qui dépasse son délai (180 s) n'est pas arrêté : sa boucle
  continue, ouvre des WebSockets après le `after()` qui les ferme, et le processus ne se termine
  jamais (vu : deux connexions au port 3000 ouvertes depuis 56 min, aucune requête en cours).
- **Je propose** une tâche à part : des coordonnées propres à chaque fichier (ou
  `--test-concurrency=1` dans `test/`), et des sockets fermées par chaque test plutôt que par un
  `after()` global. Hors de ce lot.
- `config/app-names.test.ts` reste rouge, comme le 1er décembre (nom iOS).
- **Suite d'intégration relancée seule, pool vide** : 107 verts, seuls les deux tests de noms
  ci-dessus rouges, en 5 min.

Réglage vérifié de bout en bout dans l'administration : passé à 6, enregistré, relu par l'API
(6, rayon de recherche intact), remis à 5.

## À arbitrer

- **Je propose D-suivant** : « Le chauffeur qui annule une course acceptée perd
  `babana.priority_driver_cancel_penalty` points de course (5 par défaut), sauf client absent et
  course directe. »
- Les annulations antérieures au 2 décembre ne sont pas rattrapées : la reconstitution des points
  (`_babana_rebuild_ride_points_once`) a déjà tourné sur les bases existantes et ne compte que
  refus et fins de course.
- La fenêtre d'annulation du chauffeur ne dit pas encore qu'elle coûte des points. L'afficher
  demanderait que le serveur envoie le barème (invariant 3) — à décider.
