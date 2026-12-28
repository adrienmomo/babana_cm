# Endpoints du cycle de vie de la course (L4-03, C-01 ride.ts). Traduit HTTP en appel de méthode
# de transition, rien de plus (invariant 3) -- toute condition métier vit dans
# babana_ride_state.py ; une condition écrite ici serait contournée par le back-office, qui
# appelle les méthodes de transition directement.
#
# D31 (amoa/questions/REPONSES-2026-08-18.md §3) : accept et reject n'ont plus de route ici.
# Acceptation et refus n'ont qu'un chemin d'écriture -- proposal.accept / proposal.reject en temps
# réel (C-02), résolus atomiquement côté service temps réel puis écrits dans Odoo par le canal
# interne (controllers/internal.py::driver_accepted/driver_rejected) -- jamais un second chemin
# HTTP public qui ignorerait la réservation. rateRide (L4-09) n'est pas une transition : la course
# reste `settled`, la note vit dans babana.rating.
from __future__ import annotations

import json
import logging
import re
from datetime import timedelta

import psycopg2

from odoo import http
from odoo.exceptions import UserError
from odoo.http import request
from odoo.service.model import PG_CONCURRENCY_EXCEPTIONS_TO_RETRY

from . import _common
from ..models.babana_ride import PICKUP_NOTE_MAX_LENGTH, PLACE_LABEL_MAX_LENGTH, TOGETHER_STATES
from ..models.babana_rating import RatingAlreadySubmitted, RatingNotAllowed
from ..models.babana_ride_state import NO_SHOW_REASON, ClientHasOngoingRide, RideInvalidTransition, RideNoShowTooEarly
from ..models.babana_ride_stop import StopNotFound, StopQuoteExpired, TooManyStops
from ..services import dispatch, realtime_client, stops as stops_service
from ..services.pricing import FareBreakdown, round_breakdown_for_wire

RATING_COMMENT_MAX_LENGTH = 500

_logger = logging.getLogger(__name__)

# readonly=False explicite : auth='none' est en lecture seule par défaut depuis Odoo 18
# (code/docs/odoo-pitfalls.md) -- les cinq endpoints ci-dessous écrivent tous.
_ROUTE = {"type": "http", "auth": "none", "methods": ["POST"], "csrf": False, "readonly": False}


def _summary(ride) -> dict:
    # Projection en liste blanche, servie APRÈS que la visibilité de la course a été tranchée
    # par le lookup au nom de l'utilisateur (D54) : une fois cette porte franchie, le contrôleur
    # assemble la réponse en `sudo` -- notamment `assignedDriverId`, que l'appelant client n'a
    # aucun accès ORM pour lire (L8-01, tableau corrigé : « l'identité du chauffeur affecté par
    # le contrôleur, avec sa propre liste blanche »).
    ride = ride.sudo()
    return {
        "id": ride.public_id,
        "state": ride.state,
        "origin": {"latitude": ride.pickup_latitude, "longitude": ride.pickup_longitude},
        "destination": {"latitude": ride.dropoff_latitude, "longitude": ride.dropoff_longitude},
        # final_amount une fois completed ; jusque-là l'estimé gelé à la création (L2-04/
        # L4-03R), pas 0 -- corrigé en implémentant L4-03R (createRideResponseExample, C-01,
        # montre déjà amount=1200 sur une course à l'état 'requested').
        "amount": round(ride.final_amount or ride.estimated_amount or 0),
        "currency": "XAF",
        "createdAt": _common.iso_datetime(ride.create_date),
        "assignedDriverId": ride.driver_id.public_id if ride.driver_id else None,
    }


def _parse_position(value):
    if not isinstance(value, dict):
        return None
    try:
        latitude = float(value["latitude"])
        longitude = float(value["longitude"])
    except (KeyError, TypeError, ValueError):
        return None
    if not (-90 <= latitude <= 90) or not (-180 <= longitude <= 180):
        return None
    return latitude, longitude


def _map_user_error(message: str) -> tuple[str, int]:
    """Les deux UserError "littérales" que les méthodes de transition peuvent lever en dehors
    de RideInvalidTransition, documentées comme telles à leur point de levée
    (babana_ride_state.py) précisément pour cette traduction (L4-02R2, L4-02.md)."""
    if message == "DRIVER_ALREADY_TAKEN":
        return "DRIVER_ALREADY_TAKEN", 409
    if message == "SETTLEMENT_AMOUNT_MISMATCH":
        # 409, pas 400 : la forme de la requête est valide, c'est son contenu qui ne correspond
        # plus au dû calculé côté serveur -- même famille que DRIVER_ALREADY_TAKEN (ce que
        # l'appelant croyait vrai a changé entre-temps), pas une erreur de saisie.
        return "SETTLEMENT_AMOUNT_MISMATCH", 409
    if "chauffeur approuvé" in message:
        return "DRIVER_NOT_APPROVED", 403
    return "VALIDATION_ERROR", 400


def parse_place_labels(body):
    """Libellés des points tels que l'app les a affichés (« vers Carrefour Tiff ») -- repris par
    l'historique et la facture (L6-10) -- et ceux des arrêts, dans l'ordre du devis (L6-21).
    Facultatifs ; un libellé invalide refuse la commande plutôt que d'être tronqué en silence.
    Renvoie `(labels, stop_labels, erreur)`. Partagé avec la course directe."""
    labels = {}
    for key, field in (("pickupLabel", "pickup_label"), ("dropoffLabel", "dropoff_label")):
        value = (body or {}).get(key)
        if value is None:
            continue
        if not isinstance(value, str) or not value.strip() or len(value.strip()) > PLACE_LABEL_MAX_LENGTH:
            return None, None, (
                _common.error_payload(
                    "VALIDATION_ERROR", f"{key} doit contenir de 1 à {PLACE_LABEL_MAX_LENGTH} caractères"
                ),
                400,
            )
        labels[field] = value.strip()

    stop_labels = (body or {}).get("stopLabels") or []
    if not isinstance(stop_labels, list) or any(
        label is not None and (not isinstance(label, str) or not label.strip() or len(label.strip()) > PLACE_LABEL_MAX_LENGTH)
        for label in stop_labels
    ):
        return None, None, (
            _common.error_payload(
                "VALIDATION_ERROR", f"stopLabels : libellés de 1 à {PLACE_LABEL_MAX_LENGTH} caractères"
            ),
            400,
        )
    return labels, stop_labels, None


def ride_vals_from_quote(quote, *, client, pickup_note=None, labels=None, stop_labels=None):
    """La course référence l'estimation plutôt que de recalculer (L2-04, L4-03R) : c'est ce qui
    garantit que le client paie ce qu'on lui a montré. Rien n'est recalculé ici. Partagé avec la
    course directe (controllers/direct.py)."""
    stop_labels = stop_labels or []
    return {
        "client_id": client.id,
        "pickup_latitude": quote.pickup_latitude,
        "pickup_longitude": quote.pickup_longitude,
        "dropoff_latitude": quote.dropoff_latitude,
        "dropoff_longitude": quote.dropoff_longitude,
        "pickup_zone_id": quote.pickup_zone_id.id,
        "dropoff_zone_id": quote.dropoff_zone_id.id,
        "quote_id": quote.id,
        "pickup_note": pickup_note or False,
        **(labels or {}),
        "currency_id": quote.currency_id.id,
        "estimated_amount": quote.amount,
        "reference_distance_km": quote.distance_meters / 1000.0,
        "estimated_duration_minutes": quote.eta_seconds / 60.0,
        "fare_rule_id": quote.fare_rule_id.id,
        "fare_rule_snapshot": quote.fare_rule_snapshot,
        "promotion_code": quote.promo_code,
        "discount_amount": quote.discount_amount,
        # L4-14 : les arrêts cotés et les valeurs d'attente gelées voyagent avec la course.
        "stop_wait_snapshot": quote.stop_wait_snapshot,
        "stop_ids": [
            (0, 0, {
                "sequence": index,
                "latitude": stop["latitude"],
                "longitude": stop["longitude"],
                "label": (
                    stop_labels[index - 1].strip()
                    if index - 1 < len(stop_labels) and stop_labels[index - 1]
                    else stop.get("label") or False
                ),
                "kind": "planned",
            })
            for index, stop in enumerate(json.loads(quote.stops_json or "[]"), start=1)
        ],
    }


def dispatch_endpoint(endpoint: str, handler):
    """Enveloppe commune des endpoints de course : idempotence, puis traduction des erreurs
    métier en codes C-01. Partagée avec la course directe (controllers/direct.py)."""
    try:
        # C-01R (amoa/questions/C-01.md) : réservation atomique de la clé d'idempotence
        # AVANT tout appel à `handler`, pas une lecture de cache suivie d'une exécution
        # conditionnelle -- voir _common.claim_idempotency_slot pour la fenêtre de
        # concurrence que l'ancienne version laissait ouverte.
        payload, status = _common.run_idempotent(endpoint, handler)
        return _common.json_response(payload, status)
    except _common.AuthenticationFailed as exc:
        return _common.error_response(exc.code, "authentification requise", exc.status)
    except StopNotFound as exc:
        return _common.error_response("STOP_NOT_FOUND", str(exc), 404)
    except TooManyStops as exc:
        return _common.error_response("TOO_MANY_STOPS", str(exc), 400)
    except StopQuoteExpired as exc:
        return _common.error_response("QUOTE_EXPIRED", str(exc), 410)
    except RideNoShowTooEarly as exc:
        return _common.error_response("NO_SHOW_TOO_EARLY", str(exc), 409)
    except RideInvalidTransition as exc:
        return _common.error_response("RIDE_INVALID_TRANSITION", str(exc), 409)
    except UserError as exc:
        code, status = _map_user_error(str(exc))
        return _common.error_response(code, str(exc), status)
    except PG_CONCURRENCY_EXCEPTIONS_TO_RETRY:
        # D25 (amoa/questions/REPONSES-2026-08-16.md, amoa/questions/L4-02.md point 5) :
        # SerializationFailure (et ses cousines LockNotAvailable, DeadlockDetected) ne sont
        # PAS des erreurs métier -- ni ici, ni dans babana_ride_state.py::_lock_for_update,
        # qui les laisse volontairement remonter telles quelles. Les avaler ici en
        # INTERNAL_ERROR les cacherait à `odoo.service.model.retrying`, qui enveloppe déjà
        # tout appel de contrôleur et rejoue la requête entière avec un curseur neuf --
        # exactement le rejeu "depuis un instantané neuf" que D25 demande, à un niveau où il
        # peut réellement fonctionner (sous REPEATABLE READ, rejouer dans la même
        # transaction ne rafraîchit jamais l'instantané -- vérifié empiriquement).
        raise
    except Exception:
        _logger.exception("erreur interne dans %s", endpoint)
        return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)


class RideController(http.Controller):
    def _dispatch(self, endpoint: str, handler):
        return dispatch_endpoint(endpoint, handler)

    def _find_ride(self, env, user, ride_id):
        # D54 (amoa/questions/REPONSES-2026-09-08.md §2) : la recherche passe par l'utilisateur,
        # pas par `sudo`. C'est la règle d'enregistrement `babana.ride` (client_id = moi, OU
        # driver_id.user_id = moi) qui décide SI l'appelant voit cette course -- une course qui
        # ne lui appartient pas revient VIDE (RIDE_NOT_FOUND 404), jamais « interdite » (403) :
        # on ne confirme pas son existence. Les contrôles explicites qui suivent ne disent plus
        # que POURQUOI c'est refusé pour un appelant qui, lui, voit la course (client vs
        # chauffeur affecté).
        return env["babana.ride"].with_user(user).search([("public_id", "=", ride_id)], limit=1)

    # --- POST /rides (createRide, L4-03R) ------------------------------------------------------

    @http.route("/api/v1/rides", **_ROUTE)
    def create_ride(self, **_kwargs):
        return self._dispatch("createRide", self._create_ride)

    def _create_ride(self):
        env, user = _common.authenticated_user()
        body = _common.parse_json_body()
        quote_id = (body or {}).get("quoteId")
        if not quote_id:
            return _common.error_payload("VALIDATION_ERROR", "quoteId est requis"), 400
        passenger_vals = {}
        if "passenger" in body:
            passenger = body["passenger"]
            if not isinstance(passenger, dict) or set(passenger) != {"name", "phone"}:
                return _common.error_payload("VALIDATION_ERROR", "Passager incomplet"), 400
            name, phone = passenger["name"], passenger["phone"]
            if not isinstance(name, str) or not 1 <= len(name.strip()) <= 60 or not name.strip().isprintable():
                return _common.error_payload("VALIDATION_ERROR", "Nom du passager invalide"), 400
            phone = re.sub(r"[\s.()-]", "", phone) if isinstance(phone, str) else ""
            match = re.fullmatch(r"(?:(?:\+|00)?237)?([6-9][0-9]{8})", phone)
            if not match:
                return _common.error_payload("VALIDATION_ERROR", "Numéro du passager invalide"), 400
            passenger_vals = {"passenger_name": name.strip(), "passenger_phone": "+237" + match[1]}
        # Repère facultatif du client -- même règle que le contrat (`PickupNoteSchema`) : texte,
        # espaces de bord retirés, 1 à 140 caractères. Une indication invalide refuse la commande
        # plutôt que d'être tronquée en silence.
        pickup_note = (body or {}).get("pickupNote")
        if pickup_note is not None:
            if not isinstance(pickup_note, str) or not pickup_note.strip() or len(pickup_note.strip()) > PICKUP_NOTE_MAX_LENGTH:
                return _common.error_payload(
                    "VALIDATION_ERROR", f"pickupNote doit contenir de 1 à {PICKUP_NOTE_MAX_LENGTH} caractères"
                ), 400
            pickup_note = pickup_note.strip()

        labels, stop_labels, error = parse_place_labels(body)
        if error:
            return error

        # Un client ne peut référencer que sa propre estimation -- traité comme "introuvable",
        # pas comme un défaut d'appartenance distinct : le catalogue de createRide (C-01) ne
        # prévoit que QUOTE_EXPIRED et QUOTE_NOT_FOUND, pas de RIDE_NOT_OWNED équivalent pour
        # une estimation.
        quote = env["babana.quote"].sudo().search(
            [("public_id", "=", quote_id), ("client_id", "=", user.partner_id.id), ("direct", "=", False)], limit=1
        )
        if not quote:
            return _common.error_payload("QUOTE_NOT_FOUND", "estimation inconnue"), 404
        if quote.is_expired():
            return _common.error_payload(
                "QUOTE_EXPIRED", "l'estimation a expiré ; en redemander une"
            ), 410

        # 8 décembre (décision de l'utilisateur) : la commande remplace la course du client
        # qu'aucun chauffeur n'a encore acceptée -- annulée d'abord, au nom du client, avec le
        # même nettoyage que POST /cancel. Une course acceptée ou commencée refuse la commande,
        # sans rien écrire. Hors du savepoint ci-dessous (D33) : action_cancel enregistre ses
        # notifications au commit.
        try:
            superseded = env["babana.ride"].sudo()._babana_cancel_unbooked_rides(user.partner_id)
        except ClientHasOngoingRide:
            return _common.error_payload(
                "CLIENT_HAS_ACTIVE_RIDE", "une course est déjà en cours pour ce client"
            ), 409
        for previous in superseded.filtered("driver_id"):
            realtime_client.notify_cancellation_async(env, previous.driver_id.public_id)

        # La course référence l'estimation plutôt que de recalculer (L2-04, L4-03R) : c'est ce
        # qui garantit que le client paie ce qu'on lui a montré. Rien n'est recalculé ici.
        # L'index babana_ride_one_active_per_client (L4-01, critère 2 bis) reste le garde-fou
        # d'une commande concurrente du même client. Savepoint pour n'annuler que cette
        # tentative -- sans lui, la transaction de la requête reste annulée et la libération de
        # la clé d'idempotence (_common.run_idempotent) échoue à son tour : un 500 INTERNAL_ERROR
        # à chaque « Commander » (7 décembre, version 3 publiée). Traduit ici et pas dans
        # action_request, dont les tests (L4-02) attendent l'erreur de base brute -- même
        # traduction que DRIVER_ALREADY_TAKEN pour l'index chauffeur.
        try:
            with env.cr.savepoint():
                ride = env["babana.ride"].sudo().action_request(
                    ride_vals_from_quote(
                        quote, client=user.partner_id, pickup_note=pickup_note, labels=labels, stop_labels=stop_labels
                    ) | passenger_vals
                )
        except psycopg2.errors.UniqueViolation as exc:
            if "babana_ride_one_active_per_client" not in str(exc):
                raise
            return _common.error_payload(
                "CLIENT_HAS_ACTIVE_RIDE", "une course est déjà en cours pour ce client"
            ), 409
        return _summary(ride), 201

    # --- POST /rides/{id}/dispatch -- le serveur choisit le chauffeur le plus proche ----------

    @http.route("/api/v1/rides/<string:ride_id>/dispatch", **_ROUTE)
    def dispatch_ride(self, ride_id, **_kwargs):
        return self._dispatch("dispatchRide", lambda: self._dispatch_ride(ride_id))

    def _dispatch_ride(self, ride_id):
        env, user = _common.authenticated_user()
        ride = self._find_ride(env, user, ride_id)
        if not ride:
            return _common.error_payload("RIDE_NOT_FOUND", "course inconnue"), 404
        ride = ride.sudo()
        if ride.client_id != user.partner_id:
            return _common.error_payload("RIDE_NOT_OWNED", "cette course n'appartient pas à l'appelant"), 403
        # Le corps est vide par contrat (DispatchRideRequestSchema, strict) : désigner un chauffeur
        # n'est plus possible -- le refuser plutôt que l'ignorer, pour qu'une app restée à l'ancien
        # parcours le découvre au lieu de croire avoir choisi.
        if _common.parse_json_body():
            return _common.error_payload("VALIDATION_ERROR", "aucun champ attendu : le chauffeur est choisi par le serveur"), 400

        driver, widening = dispatch.propose_to_closest_driver(
            env, ride, by_partner=user.partner_id, idempotency_key=_common.idempotency_key()
        )
        if widening:
            # Personne dans le premier cercle, un cercle plus large sera essayé après le délai : le
            # client continue d'attendre -- l'issue lui viendra par le temps réel (ride.assigned,
            # ou ride.unmatched une fois les cercles épuisés).
            payload = _summary(ride)
            payload["proposalExpiresAt"] = None
            payload["searching"] = True
            return payload, 202
        if not driver:
            return _common.error_payload("NO_DRIVER_AVAILABLE", "aucun chauffeur disponible à proximité"), 404

        # Le même délai que celui transmis au service temps réel avec la proposition (une seule
        # source, services/dispatch.py) ; le service reste seul juge de l'expiration.
        window_seconds = dispatch.proposal_window_seconds(env)
        payload = _summary(ride)
        payload["proposalExpiresAt"] = _common.iso_datetime(
            ride.proposed_at + timedelta(seconds=window_seconds)
        )
        payload["searching"] = False
        return payload, 200

    # --- POST /rides/{id}/start -----------------------------------------------------------------

    @http.route("/api/v1/rides/<string:ride_id>/start", **_ROUTE)
    def start_ride(self, ride_id, **_kwargs):
        return self._dispatch("startRide", lambda: self._start_ride(ride_id))

    def _start_ride(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error
        ride.sudo().action_start(by_driver=driver)
        return _summary(ride), 200

    # --- POST /rides/{id}/arrived -- « Sur place » ---------------------------------------------

    @http.route("/api/v1/rides/<string:ride_id>/arrived", **_ROUTE)
    def driver_arrived(self, ride_id, **_kwargs):
        return self._dispatch("driverArrived", lambda: self._driver_arrived(ride_id))

    def _driver_arrived(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error
        ride = ride.sudo().action_mark_arrived(by_driver=driver)
        # L'heure d'arrivée d'Odoo fait foi pour l'attente, des deux côtés : renvoyée telle quelle
        # avec le délai de grâce, jamais recalculée par l'app.
        payload = _summary(ride)
        payload["arrivedAt"] = _common.iso_datetime(ride.arrived_at)
        payload["noShowGraceSeconds"] = ride._babana_no_show_grace_seconds()
        return payload, 200

    # --- POST /rides/{id}/complete (L4-03R) ----------------------------------------------------

    @http.route("/api/v1/rides/<string:ride_id>/complete", **_ROUTE)
    def complete_ride(self, ride_id, **_kwargs):
        return self._dispatch("completeRide", lambda: self._complete_ride(ride_id))

    def _complete_ride(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error

        # La fin de course ne porte que la décision (J24, amoa/questions/L6-13.md) : le corps est
        # vide, l'app dit « terminée » et rien d'autre. Aucune lecture de body ici.
        #
        # `measurement` = le relevé de trajet accumulé par le service temps réel pendant la course
        # (L3-10), lu ICI, avant la transition -- une lecture, jamais une écriture Redis, donc
        # sans risque D25/D32 (une transaction rejouée ou annulée n'aura rien modifié côté temps
        # réel), même exception assumée que `reserve_nearest_and_propose` (services/dispatch.py). `None` si le service est
        # injoignable ou si aucune accumulation n'était active : la course se termine alors sans
        # distance ni tracé (trip_measured faux), et l'écart de distance de L4-04 n'est pas armé
        # (D30, D43).
        measurement = realtime_client.fetch_ride_measurement(driver_public_id=driver.public_id)

        # Le montant final est calculé PAR la transition de fin (L4-15) -- bande de distance,
        # forfaits d'arrêt, attente -- jamais ici : aucune règle tarifaire dans un contrôleur.
        ride.sudo().action_complete(by_driver=driver, measurement=measurement)
        # Sens Odoo -> temps réel (L3-17, critère 6) : efface le marqueur d'engagement -- sans
        # lui, le chauffeur ne revient jamais dans le pool (D26). Après la transition, jamais
        # avant : la course doit être réellement terminée côté Odoo (source de vérité, D27) avant
        # que le service temps réel ne considère ce chauffeur de nouveau disponible.
        # 'completed', pas 'settled' (DRIVER_ACTIVE_STATES, babana_ride.py) : l'encaissement ne
        # bloque pas une nouvelle course. Au COMMIT, jamais pendant (D32) : voir la docstring de
        # clear_engagement (services/realtime_client.py) pour le raisonnement complet.
        realtime_client.clear_engagement(env, driver_public_id=driver.public_id)
        payload = _summary(ride)
        payload["measured"] = ride.trip_measured
        payload["distanceMeters"] = (
            round(ride.actual_distance_km * 1000) if ride.trip_measured else None
        )
        payload["durationSeconds"] = (
            round(ride.actual_duration_minutes * 60) if ride.trip_measured else None
        )
        return payload, 200

    # --- POST /rides/{id}/settle (L4-05) --------------------------------------------------------

    @http.route("/api/v1/rides/<string:ride_id>/settle", **_ROUTE)
    def settle_ride(self, ride_id, **_kwargs):
        return self._dispatch("settleRide", lambda: self._settle_ride(ride_id))

    def _settle_ride(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error

        body = _common.parse_json_body() or {}
        amount_collected = body.get("amountCollected")
        if not isinstance(amount_collected, (int, float)) or amount_collected < 0:
            return _common.error_payload(
                "VALIDATION_ERROR", "amountCollected (nombre positif) est requis"
            ), 400

        # Toute la logique vit dans action_settle (invariant 3 : aucune règle métier dans le
        # contrôleur). Un montant qui ne correspond pas au dû lève SETTLEMENT_AMOUNT_MISMATCH,
        # traduite ci-dessous (_map_user_error ne la connaît pas : c'est un message littéral, pas
        # une UserError générique -- même patron que DRIVER_ALREADY_TAKEN).
        ride.sudo().action_settle(by_driver=driver, amount_collected=amount_collected)
        # 29 novembre : plus de compte d'encaisse ni de plafond -- la réponse dit seulement que la
        # course est réglée, et pour quel montant.
        return {
            "rideId": ride.public_id,
            "state": "settled",
            "amountCollected": amount_collected,
        }, 200

    def _find_ride_and_assigned_driver(self, env, user, ride_id):
        """Commun à start/complete/settle. Renvoie (ride, driver, None) ou
        (None, None, (payload, status)).

        D54 : un chauffeur qui n'est PAS l'affecté ne voit pas la course (la branche
        `driver_id.user_id = moi` de la règle ne le concerne pas) -- il ressort en
        RIDE_NOT_FOUND 404, pas en DRIVER_NOT_IN_PROPOSAL 403 : on ne lui confirme pas que
        cette course existe. DRIVER_NOT_IN_PROPOSAL reste pour le cas où l'appelant VOIT la
        course sans pouvoir la conduire -- le client de la course qui appelle /start, /complete
        ou /settle (il la voit par la branche `client_id = moi`, mais n'a pas de fiche
        chauffeur)."""
        ride = self._find_ride(env, user, ride_id)
        if not ride:
            return None, None, (_common.error_payload("RIDE_NOT_FOUND", "course inconnue"), 404)
        driver = user._babana_driver()
        if not driver or ride.sudo().driver_id != driver:
            return None, None, (
                _common.error_payload(
                    "DRIVER_NOT_IN_PROPOSAL",
                    "ce chauffeur n'est pas celui affecté à cette course",
                ),
                403,
            )
        return ride.sudo(), driver, None

    # --- Arrêts (L4-14) ----------------------------------------------------------------------
    # Client : coter puis confirmer un arrêt ajouté pendant la course. Chauffeur : arrivée,
    # départ, « Arrêt client ». Aucune règle ici -- elles vivent dans babana_ride_stop.py.

    def _find_client_ride(self, env, user, ride_id):
        ride = self._find_ride(env, user, ride_id)
        if not ride:
            return None, (_common.error_payload("RIDE_NOT_FOUND", "course inconnue"), 404)
        if ride.sudo().client_id != user.partner_id:
            return None, (
                _common.error_payload("RIDE_NOT_OWNED", "cette course n'appartient pas à l'appelant"),
                403,
            )
        return ride.sudo(), None

    @staticmethod
    def _stops_payload(ride):
        payload = _summary(ride)
        payload["stops"] = [stop._wire() for stop in ride.stop_ids.sorted("sequence")]
        return payload

    @staticmethod
    def _occurred_at(body):
        try:
            return _common.parse_iso_datetime(body.get("occurredAt")), None
        except ValueError:
            return None, (
                _common.error_payload("VALIDATION_ERROR", "occurredAt doit être une date ISO 8601 avec fuseau"),
                400,
            )

    @http.route("/api/v1/rides/<string:ride_id>/stops", type="http", auth="none", methods=["GET"], csrf=False)
    def ride_stops(self, ride_id, **_kwargs):
        try:
            payload, status = self._ride_stops(ride_id)
            return _common.json_response(payload, status)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /rides/{id}/stops")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _ride_stops(self, ride_id):
        """Arrêts d'une course et seuils de détection (L6-21) : l'app chauffeur les relit à
        l'affectation, après `ride.stop.added` et après une resynchronisation -- les seuils
        viennent du serveur, jamais d'une constante de l'app. Lecture par l'utilisateur (D54) :
        client ou chauffeur de la course seulement."""
        env, user = _common.authenticated_user()
        ride = self._find_ride(env, user, ride_id)
        if not ride:
            return _common.error_payload("RIDE_NOT_FOUND", "course inconnue"), 404
        payload = self._stops_payload(ride.sudo())
        payload["pickupDeparted"] = bool(ride.sudo().pickup_departed_at)
        payload["detection"] = stops_service.detection_config(env)
        return payload, 200

    @http.route("/api/v1/rides/<string:ride_id>/passenger", type="http", auth="none", methods=["GET"], csrf=False, readonly=True)
    def ride_passenger(self, ride_id, **_kwargs):
        try:
            env, user = _common.authenticated_user()
            ride, _driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
            if error:
                return _common.json_response(*error)
            if ride.state not in TOGETHER_STATES or not ride.passenger_phone:
                return _common.error_response("RIDE_NOT_FOUND", "Passager indisponible", 404)
            payload = {"name": ride.passenger_name, "phone": ride.passenger_phone}
            if _kwargs.get("includeBooker") == "1":
                payload["bookerPhone"] = ride.client_id.babana_phone or None
            response = _common.json_response(payload, 200)
            response.headers["Cache-Control"] = "private, no-store"
            return response
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)

    @http.route("/api/v1/rides/<string:ride_id>/client-photo", type="http", auth="none", methods=["GET"], csrf=False, readonly=True)
    def ride_client_photo(self, ride_id, **_kwargs):
        try:
            payload, status = self._ride_client_photo(ride_id)
            return _common.json_response(payload, status)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /rides/{id}/client-photo")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _ride_client_photo(self, ride_id):
        """La photo du client pour le chauffeur affecté (13 décembre) : de l'acceptation à la fin du
        trajet, comme le numéro du client (D42) -- `null` avant l'acceptation, après la course, ou
        sans photo. Une URL signée à durée limitée, relue par l'app à chaque ouverture de la course."""
        env, user = _common.authenticated_user()
        ride, _driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error
        photo_url = ride.client_id._babana_photo_url() if ride.state in TOGETHER_STATES and not ride.passenger_phone else None
        return {"photoUrl": photo_url}, 200

    @http.route("/api/v1/rides/<string:ride_id>/stops/quote", **_ROUTE)
    def quote_added_stop(self, ride_id, **_kwargs):
        return self._dispatch("quoteAddedStop", lambda: self._quote_added_stop(ride_id))

    def _quote_added_stop(self, ride_id):
        env, user = _common.authenticated_user()
        ride, error = self._find_client_ride(env, user, ride_id)
        if error:
            return error
        body = _common.parse_json_body() or {}
        position = _parse_position(body.get("position"))
        if position is None:
            return _common.error_payload("VALIDATION_ERROR", "position est requise"), 400
        label = body.get("label")
        if label is not None and (
            not isinstance(label, str) or not label.strip() or len(label.strip()) > PLACE_LABEL_MAX_LENGTH
        ):
            return _common.error_payload(
                "VALIDATION_ERROR", f"label doit contenir de 1 à {PLACE_LABEL_MAX_LENGTH} caractères"
            ), 400
        quote = ride.action_quote_added_stop(
            by_partner=user.partner_id, latitude=position[0], longitude=position[1],
            label=label.strip() if label else None,
        )
        return {
            "quoteId": quote.public_id,
            "rideId": ride.public_id,
            "amount": round(quote.amount),
            "currency": "XAF",
            "previousAmount": round(ride.estimated_amount or 0),
            "distanceMeters": quote.distance_meters,
            "stopCount": quote.stop_count,
            "breakdown": round_breakdown_for_wire(FareBreakdown(**json.loads(quote.fare_rule_snapshot))),
            "expiresAt": _common.iso_datetime(quote.expires_at),
        }, 200

    @http.route("/api/v1/rides/<string:ride_id>/stops", **_ROUTE)
    def confirm_added_stop(self, ride_id, **_kwargs):
        return self._dispatch("confirmAddedStop", lambda: self._confirm_added_stop(ride_id))

    def _confirm_added_stop(self, ride_id):
        env, user = _common.authenticated_user()
        ride, error = self._find_client_ride(env, user, ride_id)
        if error:
            return error
        quote_id = (_common.parse_json_body() or {}).get("quoteId")
        if not quote_id:
            return _common.error_payload("VALIDATION_ERROR", "quoteId est requis"), 400
        quote = env["babana.quote"].sudo().search(
            [("public_id", "=", quote_id), ("ride_id", "=", ride.id)], limit=1
        )
        if not quote:
            return _common.error_payload("QUOTE_NOT_FOUND", "cotation inconnue pour cette course"), 404
        ride.action_confirm_added_stop(by_partner=user.partner_id, quote=quote)
        return self._stops_payload(ride), 200

    @http.route("/api/v1/rides/<string:ride_id>/stops/arrived", **_ROUTE)
    def stop_arrived(self, ride_id, **_kwargs):
        return self._dispatch("stopArrived", lambda: self._stop_arrived(ride_id))

    def _stop_arrived(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error
        body = _common.parse_json_body() or {}
        stop_id = body.get("stopId")
        if not isinstance(stop_id, str) or not stop_id:
            return _common.error_payload("VALIDATION_ERROR", "stopId est requis"), 400
        occurred_at, error = self._occurred_at(body)
        if error:
            return error
        ride.action_stop_arrived(by_driver=driver, stop_public_id=stop_id, occurred_at=occurred_at)
        return self._stops_payload(ride), 200

    @http.route("/api/v1/rides/<string:ride_id>/stops/departed", **_ROUTE)
    def stop_departed(self, ride_id, **_kwargs):
        return self._dispatch("stopDeparted", lambda: self._stop_departed(ride_id))

    def _stop_departed(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error
        body = _common.parse_json_body() or {}
        stop_id = body.get("stopId")
        if stop_id is not None and (not isinstance(stop_id, str) or not stop_id):
            return _common.error_payload("VALIDATION_ERROR", "stopId doit être un identifiant"), 400
        occurred_at, error = self._occurred_at(body)
        if error:
            return error
        ride.action_stop_departed(by_driver=driver, stop_public_id=stop_id, occurred_at=occurred_at)
        return self._stops_payload(ride), 200

    @http.route("/api/v1/rides/<string:ride_id>/stops/unplanned", **_ROUTE)
    def stop_unplanned(self, ride_id, **_kwargs):
        return self._dispatch("stopUnplanned", lambda: self._stop_unplanned(ride_id))

    def _stop_unplanned(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error
        body = _common.parse_json_body() or {}
        position = _parse_position(body.get("position"))
        if position is None:
            return _common.error_payload("VALIDATION_ERROR", "position est requise"), 400
        occurred_at, error = self._occurred_at(body)
        if error:
            return error
        ride.action_stop_unplanned(
            by_driver=driver, latitude=position[0], longitude=position[1], occurred_at=occurred_at
        )
        return self._stops_payload(ride), 200

    # --- POST /rides/{id}/track (L4-16) : copie du trajet gardée par le téléphone -------------

    @http.route("/api/v1/rides/<string:ride_id>/track", **_ROUTE)
    def upload_ride_track(self, ride_id, **_kwargs):
        return self._dispatch("uploadRideTrack", lambda: self._upload_ride_track(ride_id))

    def _upload_ride_track(self, ride_id):
        env, user = _common.authenticated_user()
        ride, driver, error = self._find_ride_and_assigned_driver(env, user, ride_id)
        if error:
            return error
        if not ride.started_at or ride.state not in ("completed", "settled", "cancelled"):
            raise RideInvalidTransition("Le trajet se téléverse après la fin d'une course démarrée.")
        points = (_common.parse_json_body() or {}).get("points")
        if not isinstance(points, list):
            return _common.error_payload("VALIDATION_ERROR", "points doit être une liste"), 400
        track = ride._babana_store_phone_track(points)
        return {
            "rideId": ride.public_id,
            "recorded": bool(track),
            "source": track.source if track else None,
        }, 200

    # --- POST /rides/{id}/cancel ----------------------------------------------------------------

    @http.route("/api/v1/rides/<string:ride_id>/cancel", **_ROUTE)
    def cancel_ride(self, ride_id, **_kwargs):
        return self._dispatch("cancelRide", lambda: self._cancel_ride(ride_id))

    def _cancel_ride(self, ride_id):
        env, user = _common.authenticated_user()
        ride = self._find_ride(env, user, ride_id)
        # D54 : un tiers (ni client, ni chauffeur affecté, ni superviseur) ne voit pas la
        # course -- RIDE_NOT_FOUND, pas RIDE_NOT_OWNED. Un superviseur, lui, la voit : les
        # groupes back-office ont un droit d'accès ORM sur `babana.ride` et aucune règle
        # d'enregistrement ne les restreint (seules les règles portail existent).
        if not ride:
            return _common.error_payload("RIDE_NOT_FOUND", "course inconnue"), 404
        ride = ride.sudo()

        driver = user._babana_driver()
        is_supervisor = user.sudo().has_group(
            "babana.group_babana_supervisor"
        ) or user.sudo().has_group("babana.group_babana_manager")
        if ride.client_id == user.partner_id:
            actor_role, actor_record = "client", user.partner_id
        elif driver and ride.driver_id == driver:
            actor_role, actor_record = "driver", driver
        elif is_supervisor:
            actor_role, actor_record = "supervisor", None
        else:
            return _common.error_payload(
                "RIDE_NOT_OWNED", "cette course n'appartient pas à l'appelant"
            ), 403

        reason = (_common.parse_json_body() or {}).get("reason")
        cancelled_driver = ride.driver_id  # action_cancel ne l'efface jamais (contrairement au refus)
        # L4-16 : annulée en cours de route, la course garde son trajet jusqu'à l'annulation --
        # lu AVANT la transition, dont le commit efface l'accumulation (clear_engagement).
        measurement = (
            realtime_client.fetch_ride_measurement(driver_public_id=cancelled_driver.public_id)
            if ride.state == "in_progress" and cancelled_driver
            else None
        )
        if reason == NO_SHOW_REASON:
            # « Client absent » : motif réservé au chauffeur affecté, permis seulement après le
            # délai de grâce depuis « Sur place » -- tranché par action_cancel_no_show.
            if actor_role != "driver":
                raise RideInvalidTransition("« Client absent » est réservé au chauffeur de la course.")
            ride.sudo().action_cancel_no_show(by_driver=actor_record)
        else:
            ride.sudo().action_cancel(actor_role=actor_role, actor_record=actor_record, reason=reason)

        # Sens Odoo -> temps réel (L3-17) : une annulation met fin à l'implication du chauffeur,
        # quel qu'ait été son état réel côté temps réel -- réservé ('proposed' annulé, critère 4
        # de L3-06 une couche plus haut) ou engagé ('assigned'/'in_progress' annulé, critère 6).
        # Les deux appels sont idempotents (sans effet si l'état visé n'existe pas) : plutôt que
        # de déterminer lequel s'applique, les deux nettoient ce qui doit l'être. En tâche de
        # fond (voir notify_cancellation_async) : la transition est déjà appliquée, rien n'oblige
        # le client à attendre ce nettoyage. Au COMMIT, jamais pendant (D32) : un appel parti
        # pendant la transaction aurait déjà modifié Redis pour une annulation qui, en cas de
        # rejeu ou d'échec au commit (D25), n'aurait pas eu lieu.
        if measurement:
            ride._babana_store_realtime_track(measurement)
        if cancelled_driver:
            realtime_client.notify_cancellation_async(env, cancelled_driver.public_id)
        return _summary(ride), 200

    # --- POST /rides/{id}/rate (rateRide, L4-09) ------------------------------------------------

    @http.route("/api/v1/rides/<string:ride_id>/rate", **_ROUTE)
    def rate_ride(self, ride_id, **_kwargs):
        return self._dispatch("rateRide", lambda: self._rate_ride(ride_id))

    def _rate_ride(self, ride_id):
        env, user = _common.authenticated_user()
        body = _common.parse_json_body() or {}
        rating = body.get("rating")
        comment = body.get("comment")
        if isinstance(rating, bool) or not isinstance(rating, int) or not 1 <= rating <= 5:
            return _common.error_payload("VALIDATION_ERROR", "rating : entier de 1 à 5"), 400
        if comment is not None and (not isinstance(comment, str) or len(comment) > RATING_COMMENT_MAX_LENGTH):
            return _common.error_payload(
                "VALIDATION_ERROR", f"comment : texte de {RATING_COMMENT_MAX_LENGTH} caractères au plus"
            ), 400
        ride = self._find_ride(env, user, ride_id)
        if not ride:
            return _common.error_payload("RIDE_NOT_FOUND", "course inconnue"), 404
        if ride.sudo().client_id != user.partner_id:
            # Le chauffeur affecté voit la course, mais seul son client la note.
            return _common.error_payload("RIDE_NOT_OWNED", "cette course n'appartient pas à l'appelant"), 403
        try:
            env["babana.rating"]._rate_ride(ride, user.partner_id, rating, comment)
        except RatingAlreadySubmitted as exc:
            return _common.error_payload("RATING_ALREADY_SUBMITTED", str(exc)), 409
        except RatingNotAllowed as exc:
            return _common.error_payload("RATING_NOT_ALLOWED", str(exc)), 403
        # Le commentaire n'est jamais renvoyé (critère 5) : seule la note revient.
        return {"rideId": ride.public_id, "rating": rating}, 200

    # --- POST /rides/{id}/client-rating (rateClient, 2 novembre) --------------------------------
    # Le chauffeur note son client. À la différence de rateRide, une seconde note n'est pas un
    # refus : elle remplace la première (correction depuis l'historique du chauffeur).

    @http.route("/api/v1/rides/<string:ride_id>/client-rating", **_ROUTE)
    def rate_client(self, ride_id, **_kwargs):
        return self._dispatch("rateClient", lambda: self._rate_client(ride_id))

    def _rate_client(self, ride_id):
        env, user = _common.authenticated_user()
        body = _common.parse_json_body() or {}
        rating = body.get("rating")
        comment = body.get("comment")
        if isinstance(rating, bool) or not isinstance(rating, int) or not 1 <= rating <= 5:
            return _common.error_payload("VALIDATION_ERROR", "rating : entier de 1 à 5"), 400
        if comment is not None and (not isinstance(comment, str) or len(comment) > RATING_COMMENT_MAX_LENGTH):
            return _common.error_payload(
                "VALIDATION_ERROR", f"comment : texte de {RATING_COMMENT_MAX_LENGTH} caractères au plus"
            ), 400
        ride = self._find_ride(env, user, ride_id)
        if not ride:
            return _common.error_payload("RIDE_NOT_FOUND", "course inconnue"), 404
        driver = user._babana_driver()
        if not driver or ride.sudo().driver_id != driver:
            # Le client voit sa course, mais seul son chauffeur note le client.
            return _common.error_payload("RIDE_NOT_OWNED", "cette course n'appartient pas à l'appelant"), 403
        try:
            env["babana.client.rating"]._rate_client(ride, driver, rating, comment)
        except RatingNotAllowed as exc:
            return _common.error_payload("RATING_NOT_ALLOWED", str(exc)), 403
        return {"rideId": ride.public_id, "rating": rating}, 200
