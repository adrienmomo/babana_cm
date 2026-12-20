# Machine à états de babana.ride (L4-02). Les huit méthodes action_* ci-dessous sont les SEULES
# portes d'écriture sur `state` (invariant 2) -- write() ET create() le font respecter
# mécaniquement, pas seulement par convention (le garde-fou sur create(), absent jusqu'au 13
# août, est L4-02R2 -- amoa/questions/REPONSES-2026-08-13.md). Référence :
# docs/contracts/ride-state-machine.md (C-03R).
#
# La table des transitions n'est volontairement pas chargée depuis
# docs/contracts/ride-state-machine.json : ce fichier vit hors de l'arborescence montée dans le
# conteneur Odoo (services/odoo/addons uniquement). Dupliquée ici en connaissance de cause --
# c'est précisément ce que L4-10 (génération des tests depuis la table, hors de ce lot) est
# censé rendre impossible d'oublier de garder synchronisé.
from __future__ import annotations

import json
import logging

import psycopg2
from odoo import api, fields, models
from odoo.exceptions import UserError

from ..services import i18n, priority, push, realtime_client, ride_check
from ..services.pricing import FareBreakdown, round_breakdown_for_wire
from .babana_ride import TOGETHER_STATES

_logger = logging.getLogger(__name__)

# Champs figés après `completed` (L4-01/L4-02) : distance, durée, tracé, montant final ne
# changent plus. `state` lui-même n'est pas dans cet ensemble -- il continue vers `settled` via
# action_settle, seule transition encore valide depuis `completed`.
_FROZEN_AFTER_COMPLETED_FIELDS = {
    "actual_distance_km",
    "actual_duration_minutes",
    "track_polyline",
    "trip_measured",
    "final_amount",
}


class RideInvalidTransition(UserError):
    """Transition refusée -- à traduire en RIDE_INVALID_TRANSITION (catalogue C-01) par le
    contrôleur de L4-03, hors de ce lot."""


class RideNoShowTooEarly(RideInvalidTransition):
    """« Client absent » demandé avant la fin du délai de grâce (ou sans « Sur place » préalable)
    -- traduit en NO_SHOW_TOO_EARLY (C-01)."""


class ClientHasOngoingRide(UserError):
    """Nouvelle commande alors qu'une course du client est acceptée ou commencée -- traduit en
    CLIENT_HAS_ACTIVE_RIDE (C-01)."""


# Motif réservé d'une annulation « client absent » (cancel_reason), et le délai de grâce qui
# l'autorise, compté depuis « Sur place » (`arrived_at`). Paramètre métier : Paramètres > Babana.
NO_SHOW_REASON = "client_no_show"
NO_SHOW_GRACE_PARAM = "babana.no_show_grace_seconds"
NO_SHOW_GRACE_DEFAULT = 300

# Motif (cancel_reason) de la course qu'une nouvelle commande du même client remplace
# (`_babana_cancel_unbooked_rides`). Texte lisible au back-office, pas un code.
SUPERSEDED_BY_NEW_REQUEST_REASON = "Remplacée par une nouvelle commande du client"


class BabanaRideState(models.Model):
    _inherit = "babana.ride"

    # Catégorie d'annulation (L4-07 corrigé le 11 août -- amoa/questions/REPONSES-2026-08-11.md).
    # `abandon_after_rejection` distingue l'abandon après un ou plusieurs refus d'une annulation
    # ordinaire : L9-09 (hors de ce lot) mesure ce taux d'abandon pour décider s'il faut rouvrir
    # D11, un indicateur que reconstituer après coup depuis l'historique des refus fragiliserait.
    cancel_category = fields.Selection(
        [
            ("ordinary", "Annulation ordinaire"),
            ("abandon_after_rejection", "Abandon après refus"),
            ("client_no_show", "Client absent"),
        ],
        default="ordinary",
    )
    cancelled_after_rejection_rank = fields.Integer(
        help="Nombre de refus essuyés par cette course au moment de l'abandon (L4-07, L9-09). "
        "0 hors du cas abandon_after_rejection.",
    )

    # --- Garde d'écriture (invariant 2) -------------------------------------------------------

    # « Sur place » (décision du chauffeur) : une écriture, jamais une transition -- la course
    # reste `assigned`. Point de départ du délai de grâce « client absent ».
    arrived_at = fields.Datetime(string="Arrivé au point de prise en charge", readonly=True, copy=False)

    def write(self, vals):
        # Immuabilité totale après settled, y compris pour un administrateur, y compris pour une
        # transition (aucune n'existe depuis settled de toute façon -- double sécurité).
        for record in self:
            if record.state == "settled" and vals:
                raise UserError(
                    "Course encaissée (settled) : plus aucune modification n'est permise "
                    "(invariant 2)."
                )
            if record.state == "completed" and _FROZEN_AFTER_COMPLETED_FIELDS.intersection(vals):
                raise UserError(
                    "Distance, durée, tracé et montant sont figés après la fin de course "
                    "(invariant 2)."
                )

        if "state" in vals and not self.env.context.get("babana_allow_state_write"):
            raise UserError(
                "Écriture directe de 'state' interdite : passer par une méthode de transition "
                "(action_request, action_create_direct, action_propose, action_accept, "
                "action_reject, action_start, action_complete, action_settle, action_cancel -- "
                "invariant 2)."
            )
        return super().write(vals)

    @api.model_create_multi
    def create(self, vals_list):
        # L4-02R2 (correction du 13 août -- amoa/questions/REPONSES-2026-08-13.md) : write()
        # interdisait déjà l'écriture directe de state, mais create() laissait passer
        # create({'state': 'settled', ...}) -- une course pourrait alors naître déjà encaissée
        # sans avoir traversé une seule transition. Même mécanisme de contexte que write(), donc
        # résistant à sudo() : seul action_request (state='requested' explicite) passe sans le
        # drapeau de contexte, puisque 'requested' est le seul état qu'une création est autorisée
        # à porter hors du chemin de transition.
        if not self.env.context.get("babana_allow_state_write"):
            for vals in vals_list:
                state = vals.get("state")
                if state and state != "requested":
                    raise UserError(
                        "Création directe avec state='%s' interdite : seule "
                        "action_request peut créer une course, à l'état 'requested' "
                        "(invariant 2)." % state
                    )
        return super().create(vals_list)

    def _babana_write_transition(self, vals):
        return self.with_context(babana_allow_state_write=True).write(vals)

    def _lock_for_update(self):
        # Sous REPEATABLE READ (Odoo, toutes connexions), un SELECT ... FOR UPDATE concurrent
        # n'attend pas toujours : PostgreSQL peut le refuser net (SerializationFailure) si la
        # ligne a été modifiée par une transaction validée depuis le début de celle-ci --
        # découvert le 14 août en vérifiant L4-11 contre une pile réelle (TransactionCase ne
        # peut jamais provoquer ce cas : une seule connexion n'entre jamais en conflit avec
        # elle-même). Savepoint pour ne pas invalider le reste de la requête si l'appelant
        # choisissait de rattraper l'exception localement -- ce n'est plus le cas ci-dessous,
        # mais garder le savepoint ne coûte rien et documente l'intention d'origine.
        #
        # SerializationFailure remonte ici telle quelle, jamais traduite en RIDE_INVALID_
        # TRANSITION (D25, 16 août -- amoa/questions/REPONSES-2026-08-16.md) : PostgreSQL dit
        # « ton instantané est périmé, rejoue-moi », pas « ta demande est invalide ».
        #
        # Le rejeu n'est PAS fait à la main ici, et c'est délibéré (amoa/questions/L4-02.md,
        # point 5) : sous REPEATABLE READ, l'instantané d'une transaction est fixé une fois pour
        # toutes à son ouverture. Ré-exécuter ce SELECT dans la MÊME transaction (via un
        # savepoint ou une boucle Python locale) retombe donc sur le même instantané périmé et
        # échoue à nouveau, indéfiniment -- vérifié empiriquement le 16 août, une tentative de
        # rejeu local a épuisé son budget de tentatives et fini en erreur technique brute à
        # chaque fois. Seule une transaction réellement neuve obtient un instantané neuf.
        # Or Odoo rejoue déjà la requête HTTP entière avec un curseur neuf sur exactement cette
        # famille d'erreurs : `odoo.service.model.retrying`, qui enveloppe tout `Dispatcher.
        # dispatch()` (donc cet appel de méthode) et réessaie jusqu'à
        # MAX_TRIES_ON_CONCURRENCY_FAILURE fois (5, avec temporisation aléatoire croissante),
        # en journalisant chaque tentative et l'épuisement final. C'est un rejeu plus complet
        # que ce qu'un rejeu local pourrait offrir : il repart avant même la ré-authentification
        # et la revalidation de la requête, donc avant la précondition, pas seulement avant elle.
        # Notre seule responsabilité est de laisser SerializationFailure remonter sans
        # l'attraper nulle part sur le chemin -- ici, et dans controllers/ride.py::_dispatch.
        self.ensure_one()
        with self.env.cr.savepoint():
            self.env.cr.execute(
                "SELECT id FROM babana_ride WHERE id = %s FOR UPDATE", (self.id,)
            )
        # Le verrou obtenu, une transaction concurrente a pu commiter un changement de state
        # pendant l'attente. Le cache Odoo, rempli par un browse() antérieur au verrou, doit
        # être invalidé pour que la lecture de self.state qui suit reflète la valeur réellement
        # committée -- pas une valeur périmée lue avant la mise en file d'attente sur le verrou.
        self.invalidate_recordset()

    def _babana_journalize(self, event, *, before_state=None, **details):
        # Point d'accroche unique pour L8-09 (amoa/questions/L4-02.md), en place depuis le
        # premier jour : chaque transition passe ici. Journal applicatif conservé en plus de
        # l'entrée immuable (babana.audit.log._babana_record, qui ne lève jamais elle-même,
        # L8-09 critère 3) -- ne doit jamais faire échouer la transition.
        try:
            _logger.info(
                "babana.ride %s : événement métier '%s' %s", self.reference, event, details or ""
            )
        except Exception:  # noqa: BLE001 - la journalisation ne doit jamais casser la transition
            pass
        self.env["babana.audit.log"]._babana_record(
            event=f"ride.{event}",
            model_name="babana.ride",
            res_id=self.id,
            record_reference=self.reference,
            before={"state": before_state} if before_state else None,
            after={"state": self.state},
            **details,
        )

    # --- 1. draft -> requested ------------------------------------------------------------

    def action_request(self, vals):
        """Crée une course à l'état requested (L4-02). `draft` n'est jamais persisté (C-03) :
        il n'y a donc rien à verrouiller ni aucun état source à vérifier ici. L'unicité d'une
        course active par client (`requested` compris) est garantie par l'index partiel
        PostgreSQL de babana.ride (L4-01R, amoa/questions/REPONSES-2026-08-11.md) -- le contrôle
        applicatif équivalent, redondant depuis que cet index couvre `requested`, a disparu
        d'ici."""
        client_id = vals.get("client_id")
        if not client_id:
            raise UserError("client_id est requis pour demander une course.")

        ride = self.create({**vals, "state": "requested", "requested_at": fields.Datetime.now()})
        ride._babana_journalize("request_creation")
        return ride

    # --- 1 bis. draft -> assigned : course directe (27 novembre) ------------------------------

    def action_create_direct(self, vals, *, driver):
        """Course directe (amoa/questions/COURSE-DIRECTE-2026-11-27.md) : le chauffeur enregistre
        un client rencontré dans la rue. Pas de recherche : demande et acceptation sont une seule
        décision humaine, donc une seule écriture (invariant 1) -- la course naît `assigned`, au
        chauffeur qui la saisit, « Sur place » déjà posé (il est avec son client). Tout ce qui suit
        -- démarrer, arrêts, terminer, encaisser, annuler -- est le déroulé ordinaire.

        Le contrôleur a déjà engagé le chauffeur côté temps réel (`realtime_client.engage_direct`,
        invariant 4) ; l'index unique `babana_ride_one_active_per_driver` reste la garantie côté
        base, traduite comme dans `action_propose`."""
        if not vals.get("client_id"):
            raise UserError("client_id est requis pour une course directe.")
        if driver.state != "approved":
            raise UserError("Seul un chauffeur approuvé peut être proposé.")
        now = fields.Datetime.now()
        try:
            with self.env.cr.savepoint():
                ride = self.with_context(babana_allow_state_write=True).create(
                    {
                        **vals,
                        "origin": "direct",
                        "state": "assigned",
                        "driver_id": driver.id,
                        "requested_at": now,
                        "proposed_at": now,
                        "assigned_at": now,
                        "arrived_at": now,
                    }
                )
        except psycopg2.errors.UniqueViolation as exc:
            if "babana_ride_one_active_per_driver" not in str(exc):
                raise
            raise UserError("DRIVER_ALREADY_TAKEN") from exc
        ride._babana_journalize("direct_creation", driver=driver.id)
        return ride

    # --- 2/5. requested|rejected -> proposed ------------------------------------------------

    def action_propose(self, *, by_partner, driver, new_round=False):
        """La course est proposée à un chauffeur (requested -> proposed, ou rejected -> proposed
        -- même action, C-03 ne distingue pas les deux par un nom différent). Le chauffeur est
        choisi par le serveur, le plus proche (services/dispatch.py) ; `by_partner` reste le client
        de la course, au nom de qui la proposition est faite.

        `new_round` : la proposition ouvre un tour de recherche (commande ou « Réessayer » du
        client), par opposition au suivant proposé automatiquement après un refus -- le tour
        compte les refus à partir d'ici (`dispatch_round_rejection_offset`)."""
        self.ensure_one()
        self._lock_for_update()

        if self.state not in ("requested", "rejected"):
            raise RideInvalidTransition(
                f"Impossible de proposer un chauffeur depuis l'état '{self.state}'."
            )
        if by_partner != self.client_id:
            raise RideInvalidTransition("Ce client n'est pas partie à cette course.")
        if driver.state != "approved":
            raise UserError("Seul un chauffeur approuvé peut être proposé.")
        previous_state = self.state

        # Chemin rapide pour le cas courant, PAS une garantie (relecture du 13 août --
        # amoa/questions/REPONSES-2026-08-13.md). Ce contrôle verrouille CETTE course, pas le
        # chauffeur : deux clients qui proposent le même chauffeur sur deux courses différentes
        # verrouillent chacun la sienne et passent tous deux ce SELECT. La garantie réelle est
        # l'index unique partiel babana_ride_one_active_per_driver (L4-01) -- traduite ci-dessous
        # (L4-03R, amoa/questions/L4-03.md) plutôt que laissée remonter en défaut technique brut.
        active = self.search(
            [
                ("driver_id", "=", driver.id),
                ("state", "in", ("proposed", "assigned", "in_progress")),
                ("id", "!=", self.id),
            ],
            limit=1,
        )
        if active:
            raise UserError("DRIVER_ALREADY_TAKEN")

        # Une course concurrente peut avoir gagné la course entre le SELECT ci-dessus et cet
        # UPDATE (la fenêtre que le SELECT seul ne ferme pas -- voir le commentaire ci-dessus) :
        # l'index unique partiel refuse alors l'écriture avec une IntegrityError PostgreSQL
        # brute. Même mécanisme que _lock_for_update() pour SerializationFailure : savepoint
        # pour n'annuler que cette tentative, pas toute la transaction de la requête, et
        # traduction en la même UserError("DRIVER_ALREADY_TAKEN") que le chemin rapide
        # ci-dessus -- le contrôleur (controllers/ride.py:_map_user_error) la connaît déjà.
        try:
            with self.env.cr.savepoint():
                vals = {
                    "state": "proposed",
                    "driver_id": driver.id,
                    "proposed_at": fields.Datetime.now(),
                }
                if new_round:
                    vals["dispatch_round_rejection_offset"] = len(self.rejection_ids)
                self._babana_write_transition(vals)
        except psycopg2.errors.UniqueViolation as exc:
            if "babana_ride_one_active_per_driver" not in str(exc):
                raise
            raise UserError("DRIVER_ALREADY_TAKEN") from exc

        self._babana_journalize("proposal", before_state=previous_state, driver=driver.id)
        return self

    # --- 3. proposed -> assigned -------------------------------------------------------------

    def action_accept(self, *, by_driver):
        self.ensure_one()
        self._lock_for_update()

        if self.state != "proposed":
            raise RideInvalidTransition(f"Impossible d'accepter depuis l'état '{self.state}'.")
        if by_driver != self.driver_id:
            raise RideInvalidTransition(
                "Ce chauffeur n'est pas celui de la proposition active de cette course."
            )

        self._babana_write_transition({"state": "assigned", "assigned_at": fields.Datetime.now()})
        self._babana_journalize("acceptance", before_state="proposed")
        self._babana_push_client(
            "Un chauffeur arrive", "Votre course est acceptée : suivez votre chauffeur dans l'app.", "assigned"
        )
        return self

    # --- 4. proposed -> rejected --------------------------------------------------------------

    def action_reject(self, *, by_driver=None, reason=None, expired=False):
        self.ensure_one()
        self._lock_for_update()

        if self.state != "proposed":
            raise RideInvalidTransition(f"Impossible de refuser depuis l'état '{self.state}'.")
        # Une expiration n'a pas d'auteur humain, mais dès qu'elle nomme un chauffeur, ce doit être
        # celui de la proposition active : depuis que le suivant est sollicité automatiquement, un
        # rapport d'expiration redélivré (file persistante, L3-12) trouverait la course déjà
        # proposée à un autre -- et la lui retirerait.
        if (not expired or by_driver) and by_driver != self.driver_id:
            raise RideInvalidTransition(
                "Ce chauffeur n'est pas celui de la proposition active de cette course."
            )

        rejected_driver = self.driver_id
        self.env["babana.ride.rejection"].create(
            {
                "ride_id": self.id,
                "driver_id": rejected_driver.id,
                "reason": reason or ("expiré" if expired else None),
            }
        )
        self._babana_write_transition({"state": "rejected", "driver_id": False})
        # Priorité (19 novembre) : une course non acceptée coûte des points de course -- dans
        # l'écriture du refus, jamais une de plus (invariant 1).
        rejected_driver._babana_adjust_ride_points(-priority.miss_penalty(self.env), kind="missed", ride=self)
        self._babana_journalize(
            "refusal", before_state="proposed", driver=rejected_driver.id, expired=expired
        )
        return self

    # --- « Sur place » et « client absent » (course `assigned`) ----------------------------------

    def _babana_no_show_grace_seconds(self):
        raw = self.env["ir.config_parameter"].sudo().get_param(NO_SHOW_GRACE_PARAM)
        try:
            value = int(raw)
        except (TypeError, ValueError):
            return NO_SHOW_GRACE_DEFAULT
        return value if value > 0 else NO_SHOW_GRACE_DEFAULT

    def action_mark_arrived(self, *, by_driver):
        """« Sur place » : le chauffeur affecté déclare être au point de prise en charge. Écrit
        `arrived_at` UNE fois (une décision, une écriture -- invariant 1) ; un second appel (rejeu
        réseau) ne déplace pas l'heure, qui fait foi pour le délai « client absent ». Aucune
        transition d'état. Prévient le client au commit (D32), avec le délai de grâce."""
        self.ensure_one()
        self._lock_for_update()
        if self.state != "assigned":
            raise RideInvalidTransition(f"« Sur place » impossible depuis l'état '{self.state}'.")
        if by_driver != self.driver_id:
            raise RideInvalidTransition("Ce chauffeur n'est pas celui affecté à cette course.")
        if self.arrived_at:
            return self

        self.write({"arrived_at": fields.Datetime.now()})
        self._babana_journalize("ride_arrived", before_state="assigned")
        client_public_id = self._babana_client_public_id()
        if client_public_id:
            realtime_client.notify_driver_arrived(
                self.env,
                ride_public_id=self.public_id,
                client_user_public_id=client_public_id,
                driver_public_id=by_driver.public_id,
                arrived_at=self.arrived_at,
                no_show_grace_seconds=self._babana_no_show_grace_seconds(),
            )
        self._babana_push_client("Votre chauffeur est arrivé", "Il vous attend au point de prise en charge.", "arrived")
        return self

    def _babana_push_client(self, title, body, kind):
        """Notification push au client (15 novembre, réponse du maître d'ouvrage : chauffeur
        affecté, arrivé, course terminée). Après le commit, sur un fil de fond (`push.py`) : un envoi
        lent ou en échec ne touche jamais la transition. Contenu minimal, aucune donnée sensible
        (L7-02) ; l'app ouverte au premier plan l'ignore -- son écran le dit déjà."""
        users = self.client_id.user_ids[:1]
        if not users:
            return
        # I18N-EN : dans la langue du client ; `title` et `body` sont les textes sources français.
        language = i18n.language_of_user(users)
        push.notify_users_async(
            self.env,
            users,
            push.PushMessage(
                title=i18n.tr(language, title),
                body=i18n.tr(language, body),
                data={"type": "ride", "rideId": self.public_id, "event": kind},
                collapse_key="babana-ride-%s" % self.public_id,
            ),
        )

    def action_cancel_no_show(self, *, by_driver):
        """« Client absent » : annulation par le chauffeur, permise seulement une fois le délai de
        grâce écoulé depuis « Sur place ». La règle vit ici, jamais dans l'app (invariant 3) :
        l'app n'affiche le bouton qu'après le délai, mais c'est ce contrôle qui fait foi."""
        self.ensure_one()
        self._lock_for_update()
        if self.state != "assigned":
            raise RideInvalidTransition(f"« Client absent » impossible depuis l'état '{self.state}'.")
        if by_driver != self.driver_id:
            raise RideInvalidTransition("Ce chauffeur n'est pas celui affecté à cette course.")
        grace = self._babana_no_show_grace_seconds()
        if not self.arrived_at:
            raise RideNoShowTooEarly("« Client absent » exige d'avoir d'abord déclaré « Sur place ».")
        waited = (fields.Datetime.now() - self.arrived_at).total_seconds()
        if waited < grace:
            raise RideNoShowTooEarly(
                f"Délai d'attente non écoulé : encore {int(grace - waited)} s avant « client absent »."
            )
        return self.action_cancel(
            actor_role="driver", actor_record=by_driver, reason=NO_SHOW_REASON, category="client_no_show"
        )

    # --- 6. assigned -> in_progress -----------------------------------------------------------

    def action_start(self, *, by_driver):
        """Écrit `state = in_progress` -- corrigé pendant l'implémentation de L4-02 : la version
        précédente de ride-state-machine.md (C-03R) prévoyait de ne rien écrire ici, en
        cohérence avec « rien n'est écrit pendant le trajet ». Cette hypothèse s'est révélée
        intenable à l'épreuve du code : action_complete exige `state == in_progress` comme
        précondition (C-03), une exigence que rien ne peut jamais satisfaire si cette méthode
        n'écrit rien. Voir amoa/questions/L4-02.md, point 2, pour le détail et ce qui reste
        ouvert (le chronomètre et la distance, eux, restent bien exclusivement dans Redis --
        seul le changement d'état lui-même est écrit ici, une fois, à la décision du chauffeur)."""
        self.ensure_one()
        self._lock_for_update()

        if self.state != "assigned":
            raise RideInvalidTransition(f"Impossible de démarrer depuis l'état '{self.state}'.")
        if by_driver != self.driver_id:
            raise RideInvalidTransition("Ce chauffeur n'est pas celui affecté à cette course.")

        self._babana_write_transition(
            {"state": "in_progress", "started_at": fields.Datetime.now()}
        )
        self._babana_journalize("ride_start", before_state="assigned")

        # L3-19 (D31, D32) : pousse ride.started au client suivi et au chauffeur -- notifie
        # seulement, ne transitionne rien. Aucun savepoint ici (vérifié : cette méthode n'en
        # porte pas), donc rien à protéger de D33 -- l'appel suit directement l'écriture.
        # Course directe (27 novembre) : pas de compte client, mais le service doit quand même
        # commencer à mesurer le trajet -- le message ne part alors qu'au chauffeur.
        client_public_id = self._babana_client_public_id()
        if client_public_id or self.origin == "direct":
            realtime_client.notify_ride_started(
                self.env,
                ride_public_id=self.public_id,
                client_user_public_id=client_public_id,
                driver_public_id=by_driver.public_id,
                security_notice=self._babana_security_notice(),
                # RIDE-CHECK (20 décembre) : « Tout va bien ? » ne concerne qu'un passager.
                ride_check=ride_check.settings_for(self) if client_public_id else None,
            )
        # L4-16 : pas de push au démarrage -- la décision du 15 novembre limite les push client à
        # « affecté, arrivé, terminé » (test_client_push.py). L'avis passe par ride.started, écran
        # ouvert ; un push « app fermée » est en question (amoa/questions/MULTISTOP-2026-11-17.md §6).
        return self

    # --- 7. in_progress -> completed ----------------------------------------------------------

    def action_complete(self, *, by_driver, final_amount=None, measurement=None):
        """Fin de course (in_progress -> completed). L'app ne porte que la décision (J24,
        amoa/questions/L6-13.md) ; `measurement` est le relevé de trajet fourni par le service
        temps réel qui l'a accumulé pendant la course (L3-10), ou `None` quand aucune accumulation
        n'est disponible.

        `measurement`, quand il est fourni : dict `{"distance_meters": int, "duration_seconds":
        int, "polyline": str}`. Quand il vaut `None` : rien n'est écrit sur `actual_distance_km` /
        `actual_duration_minutes` / `track_polyline` -- pas une ligne droite, pas la distance de
        référence déguisée -- et `trip_measured` reste faux, ce qui désarme l'écart de distance de
        L4-04 (une absence explicite plutôt qu'une valeur plausible et fausse, D30/D43).

        `final_amount` (L4-15) : `None` -- le cas du contrôleur -- et le prix final est calculé
        ICI, une fois, dans la même écriture que la transition : bande de distance, forfaits
        d'arrêt, attente (babana_ride_stop.py::_babana_final_fare). Un montant explicite reste
        accepté pour les courses créées hors du flux /quote (tests, sans grille gelée) ; pour
        une course qui a une grille gelée, il est refusé s'il diffère du calcul -- le serveur
        décide du prix, jamais l'appelant."""
        self.ensure_one()
        self._lock_for_update()

        if self.state != "in_progress":
            raise RideInvalidTransition(f"Impossible de terminer depuis l'état '{self.state}'.")
        if by_driver != self.driver_id:
            raise RideInvalidTransition("Ce chauffeur n'est pas celui affecté à cette course.")

        completed_at = fields.Datetime.now()
        final_vals = self._babana_final_fare_vals(
            measured_distance_m=measurement["distance_meters"] if measurement else None,
            completed_at=completed_at,
        )
        if final_vals:
            computed = final_vals["final_amount"]
            if final_amount is not None and round(final_amount) != round(computed):
                raise UserError("SETTLEMENT_AMOUNT_MISMATCH")
            final_amount = computed
        elif final_amount is None:
            final_amount = self._babana_compute_final_amount()
        vals = {
            "state": "completed",
            "completed_at": completed_at,
            "final_amount": final_amount,
            **(final_vals or {}),
        }
        if measurement is not None:
            vals.update(
                {
                    "actual_distance_km": measurement["distance_meters"] / 1000.0,
                    "actual_duration_minutes": measurement["duration_seconds"] / 60.0,
                    "track_polyline": measurement["polyline"],
                    "trip_measured": True,
                }
            )
        self._babana_write_transition(vals)
        # Priorité (19 novembre) : une course terminée rend des points de course, sans dépasser
        # le maximum -- dans l'écriture de la fin de course (invariant 1).
        # Course directe (27 novembre) : les mêmes points, dans la limite d'un plafond quotidien --
        # un nom saisi ne prouve rien, le plafond borne ce qu'une course inventée peut rapporter.
        reward = priority.completion_reward(self.env)
        if self.origin == "direct":
            reward = min(reward, self.driver_id._babana_direct_points_left_today())
        if reward > 0:
            self.driver_id._babana_adjust_ride_points(reward, kind="completed", ride=self)
        self._babana_journalize(
            "ride_completion", before_state="in_progress", measured=bool(measurement)
        )
        # L4-16 : le trajet horodaté du temps réel, une écriture par course.
        if measurement:
            self._babana_store_realtime_track(measurement)

        # 15 novembre : le client l'apprend aussi app fermée (push), son écran le dit sinon.
        self._babana_push_client("Course terminée", "Merci d'avoir voyagé avec Babana. Le détail est dans l'app.", "completed")

        # 15 novembre : commission de course sur le solde prépayé du chauffeur, dans la même
        # transaction que la fin de course (une écriture de plus, pour la même décision).
        self.env["babana.driver.wallet.movement"]._babana_charge_commission(self, final_amount)

        # L3-19 (D31, D32) : pousse ride.completed au client suivi et au chauffeur, avec le
        # détail décomposé GELÉ à la création (fare_rule_snapshot, D41) -- jamais recalculé, le
        # résumé de fin doit être ce que le serveur a réellement écrit. Aucun savepoint ici
        # (vérifié : cette méthode n'en porte pas, malgré ce que le lot de nuit supposait --
        # amoa/rapport-nuit-J19.md) : rien à protéger de D33, l'appel suit directement l'écriture.
        #
        # `fare_rule_snapshot` absent (courses créées directement par les tests hors du vrai
        # flux /quote -> /rides, ex. test_ride_state_machine.py) : dégrade en silence plutôt que
        # de lever -- même principe que D30 (un défaut de donnée dégrade l'affichage, jamais la
        # disponibilité). Une vraie course, elle, passe toujours par /quote (L2-04/L4-03R) et
        # porte donc toujours ce champ.
        client_public_id = self._babana_client_public_id()
        breakdown = self._babana_billed_breakdown()
        if client_public_id and breakdown:
            realtime_client.notify_ride_completed(
                self.env,
                ride_public_id=self.public_id,
                client_user_public_id=client_public_id,
                driver_public_id=by_driver.public_id,
                # `null` -- jamais 0, jamais la distance de référence -- quand rien n'a été mesuré
                # (J24). Le résumé de fin affiche « non relevé » plutôt qu'un chiffre faux.
                measured=bool(measurement),
                distance_meters=round(measurement["distance_meters"]) if measurement else None,
                duration_seconds=round(measurement["duration_seconds"]) if measurement else None,
                amount=round(final_amount),
                breakdown=round_breakdown_for_wire(breakdown),
            )
        # 15 novembre : un chauffeur qui ne remplit plus une condition (selfie refusé ou dû, solde
        # épuisé par la commission de cette course…) passe hors ligne maintenant qu'elle est finie --
        # jamais avant. Sans effet sur un chauffeur en règle.
        if self.driver_id:
            self.driver_id.sudo()._babana_enforce_compliance()
        return self

    # --- 8. completed -> settled ---------------------------------------------------------------

    def action_settle(self, *, by_driver, amount_collected):
        """Encaissement espèces (L4-05, D9). Effets dans une transaction unique : la transition
        elle-même, la génération de la facture (L4-06) et la prime de parrainage -- L4-06 rejoint ce savepoint,
        comme amoa/questions/L4-05.md le recommandait (option 1) : la facture est composée
        AVANT la transition (voir babana_ride_invoice.py::_babana_generate_invoice pour la
        raison -- `write()` interdit toute écriture, y compris `invoice_id`, une fois `state`
        posé à 'settled'), et `invoice_id` voyage dans le même `_babana_write_transition` que
        `state`/`settled_at`, jamais un second write() après coup.

        **Un effet hors de ce savepoint** : l'envoi automatique de la facture par email (D57),
        enregistré au commit -- ce n'est pas une écriture PostgreSQL, un ROLLBACK ne peut pas le
        défaire (voir babana_ride_invoice.py::_babana_settle_send_invoice_email_async).

        **Plus de compte d'encaisse depuis le 29 novembre** (décision du maître d'ouvrage : le
        solde seul) : l'argent remis par le client reste au chauffeur, Babana prélève sa
        commission sur le solde à la fin de course. Ni mouvement de compte courant, ni plafond
        d'encaisse ici."""
        self.ensure_one()
        self._lock_for_update()

        if self.state != "completed":
            raise RideInvalidTransition(f"Impossible d'encaisser depuis l'état '{self.state}'.")
        if by_driver != self.driver_id:
            raise RideInvalidTransition("Ce chauffeur n'est pas celui affecté à cette course.")

        # Le montant encaissé est le montant dû, jamais une saisie libre (spécification) : le
        # chauffeur CONFIRME, il ne déclare pas. Vérifié avant d'entrer dans le savepoint --
        # aucun effet n'a encore eu lieu, rien à défaire si ce contrôle échoue.
        #
        # Comparaison monétaire d'Odoo (compare_amounts), pas une égalité de flottants
        # (amoa/questions/REPONSES-2026-08-19.md §3) : les montants sont aujourd'hui des Monetary
        # arrondis à l'unité et le franc CFA n'a pas de sous-unité, donc l'égalité stricte
        # fonctionne encore -- mais elle dépend d'un arrondi qui se produit ailleurs, et son mode
        # de défaillance est brutal (une course qui ne se solde jamais, avec un message qui accuse
        # le chauffeur à tort). compare_amounts compare à la précision de la devise, quelle que
        # soit l'origine de l'arrondi.
        expected_amount = self.final_amount or self.estimated_amount or 0
        if self.currency_id.compare_amounts(amount_collected, expected_amount) != 0:
            raise UserError("SETTLEMENT_AMOUNT_MISMATCH")

        # Savepoint : si un effet échoue (compte non configuré pour la facture, par exemple),
        # AUCUN n'est appliqué -- même mécanisme que action_propose ci-dessus (critère d'acceptation 2 de
        # L4-05 : "l'échec d'un effet annule tous les autres").
        with self.env.cr.savepoint():
            # En premier, et AVANT la transition (voir le docstring ci-dessus) : la facture ne
            # dépend d'aucun effet qui suit, et son échec ne doit rien avoir laissé derrière lui.
            invoice = self._babana_generate_invoice()
            self._babana_write_transition(
                {
                    "state": "settled",
                    "settled_at": fields.Datetime.now(),
                    "invoice_id": invoice.id,
                }
            )
            # Parrainage (28 novembre) : la première course du client réglée avec un autre
            # chauffeur que son parrain crédite la prime du parrain -- dans ce savepoint, défaite
            # avec l'encaissement si un effet échoue.
            referral = self.env["babana.referral"]._babana_reward_on_settle(self)

        # D57 (amoa/questions/REPONSES-2026-09-13.md §5) : la facture part automatiquement,
        # sans attendre que le client la réclame. Même raisonnement que D32/D33 pour le temps réel,
        # appliqué à un second effet irréversible (un envoi SMTP, pas une écriture PostgreSQL) --
        # au COMMIT, jamais depuis le savepoint qui vient de générer la facture (voir
        # babana_ride_invoice.py::_babana_settle_send_invoice_email_async pour le détail). D33 :
        # cr.postcommit ignore les savepoints, d'où l'enregistrement après sa sortie réussie.
        self._babana_settle_send_invoice_email_async()

        # Le parrain l'apprend app fermée -- au commit, hors du savepoint (D33), comme ci-dessus.
        if referral:
            referral.driver_id._babana_push_referral_reward(referral)

        self._babana_journalize("settlement", before_state="completed")
        return self

    # --- 9-13. * -> cancelled -------------------------------------------------------------------

    _CANCELLABLE_STATES = ("requested", "proposed", "assigned", "rejected", "in_progress")

    def action_cancel(self, *, actor_role, actor_record=None, reason=None, category=None):
        """Annulation, règles distinctes selon l'état et l'acteur (L4-07, hors de ce lot pour le
        détail complet -- seules les règles nécessaires aux critères de L4-02 sont ici : chaque
        transition valide de C-03 passe, chaque transition interdite échoue). `actor_role` vaut
        'client', 'driver' ou 'supervisor'."""
        self.ensure_one()
        self._lock_for_update()

        if self.state not in self._CANCELLABLE_STATES:
            raise RideInvalidTransition(f"Impossible d'annuler depuis l'état '{self.state}'.")

        if self.state == "in_progress" and actor_role != "driver":
            raise RideInvalidTransition(
                "Le client ne peut pas annuler une course déjà commencée (L4-07) ; "
                "voir babana.incident (L8-04, hors de ce lot)."
            )

        if actor_role == "client" and actor_record and actor_record != self.client_id:
            raise RideInvalidTransition("Ce client n'est pas partie à cette course.")
        if actor_role == "driver" and actor_record and actor_record != self.driver_id:
            raise RideInvalidTransition("Ce chauffeur n'est pas partie à cette course.")

        if actor_role == "driver" and not reason:
            raise UserError("Motif obligatoire pour une annulation par le chauffeur.")

        previous_state = self.state
        cancel_vals = {
            "state": "cancelled",
            "cancel_reason": reason,
            "cancelled_at": fields.Datetime.now(),
            "cancelled_by_role": actor_role,
        }
        if self.state == "rejected":
            # Abandon après refus (L4-07 corrigé le 11 août) : aucune réservation à libérer --
            # elle l'a déjà été en entrant dans `rejected`. Catégorie et rang enregistrés
            # maintenant, pas reconstitués depuis l'historique des refus (amoa/questions/
            # REPONSES-2026-08-11.md).
            cancel_vals["cancel_category"] = "abandon_after_rejection"
            cancel_vals["cancelled_after_rejection_rank"] = len(self.rejection_ids)
        elif category:
            cancel_vals["cancel_category"] = category

        self._babana_write_transition(cancel_vals)
        # Priorité (2 décembre) : le chauffeur qui annule une course qu'il avait acceptée perd des
        # points de course -- dans l'écriture de l'annulation (invariant 1). Pas pour « client
        # absent » (le client est en faute) ni pour une course directe (il l'a saisie lui-même).
        penalty = priority.driver_cancel_penalty(self.env)
        if (
            actor_role == "driver"
            and previous_state in ("assigned", "in_progress")
            and category != "client_no_show"
            and self.origin != "direct"
            and penalty > 0
        ):
            self.driver_id._babana_adjust_ride_points(-penalty, kind="cancelled", ride=self)
        self._babana_journalize(
            "cancellation", before_state=previous_state, actor_role=actor_role
        )

        # L4-12 (D31, D32, amoa/questions/REPONSES-2026-08-28.md §2) : pousse ride.cancelled à
        # celui qui N'A PAS décidé -- il le sait déjà, sinon. Le destinataire dépend donc de
        # l'acteur, connu ici (premier argument de cette méthode), jamais recalculé côté service
        # temps réel. `self.driver_id` reste lisible : seul action_reject l'efface (état
        # 'rejected'), jamais action_cancel -- une annulation depuis 'rejected' n'a donc, à raison,
        # aucun chauffeur à prévenir (celui qui a refusé n'est plus partie à cette course).
        notify_client_user_id = None
        notify_driver_id = None
        if actor_role in ("client", "supervisor"):
            notify_driver_id = self.driver_id.public_id if self.driver_id else None
        if actor_role in ("driver", "supervisor"):
            notify_client_user_id = self._babana_client_public_id()
        if notify_client_user_id or notify_driver_id:
            realtime_client.notify_ride_cancelled(
                self.env,
                ride_public_id=self.public_id,
                cancelled_by=actor_role,
                reason=reason,
                notify_client_user_id=notify_client_user_id,
                notify_driver_id=notify_driver_id,
            )
        # 15 novembre : un chauffeur qui ne remplit plus une condition (selfie refusé ou dû, solde
        # épuisé par la commission de cette course…) passe hors ligne maintenant qu'elle est finie --
        # jamais avant. Sans effet sur un chauffeur en règle.
        if self.driver_id:
            self.driver_id.sudo()._babana_enforce_compliance()
        return self

    # --- Une commande remplace la course qu'aucun chauffeur n'a acceptée -----------------------

    # 8 décembre (décision de l'utilisateur, à numéroter au débrief) : une course qu'aucun
    # chauffeur n'a encore acceptée -- recherche en cours, proposition en attente, refus -- ne
    # bloque plus une nouvelle commande du même client, elle est annulée par celle-ci. Constaté
    # sur la version 3 publiée : une app relancée en pleine recherche ne montrait plus la course,
    # et chaque « Commander » était refusé (une seule course active par client, L4-01).
    _UNBOOKED_STATES = ("requested", "proposed", "rejected")

    @api.model
    def _babana_cancel_unbooked_rides(self, client):
        """Annule, au nom du client, ses courses qu'aucun chauffeur n'a acceptées -- juste avant
        sa nouvelle demande (controllers/ride.py::_create_ride). Une course acceptée ou commencée
        n'est jamais annulée ainsi : ClientHasOngoingRide, et rien n'est écrit, pas même
        l'annulation d'une course refusée restée à côté. Chaque annulation passe par
        action_cancel (invariant 2), notifications au commit comprises. Renvoie les courses
        annulées : l'appelant relâche la réservation de leur chauffeur, comme POST /cancel."""
        own = [("client_id", "=", client.id)]
        if self.search_count(own + [("state", "in", TOGETHER_STATES)], limit=1):
            raise ClientHasOngoingRide("Une course acceptée ou commencée est en cours pour ce client.")
        rides = self.search(own + [("state", "in", self._UNBOOKED_STATES)], order="id")
        for ride in rides:
            ride.action_cancel(actor_role="client", actor_record=client, reason=SUPERSEDED_BY_NEW_REQUEST_REASON)
        return rides
