# Course directe (27 novembre, amoa/questions/COURSE-DIRECTE-2026-11-27.md) : le chauffeur
# enregistre lui-même un client rencontré dans la rue, qui n'a pas l'application. Deux endpoints,
# réservés au chauffeur (C-01 direct.ts) :
#
# - POST /drivers/me/direct/quote : l'estimation depuis la position du chauffeur, sans prise en
#   charge (il est déjà là) -- le même calcul que POST /quote (controllers/quote.py::build_quote) ;
# - POST /drivers/me/direct/rides : la course, au nom saisi -- elle revient au chauffeur qui la
#   saisit, sans recherche, à l'état `assigned` (babana_ride_state.py::action_create_direct).
#
# Aucune règle métier ici (invariant 3) : éligibilité, prix, transition et plafond de points vivent
# dans les modèles ; ce contrôleur les assemble et traduit leurs refus.
from __future__ import annotations

import logging

from odoo import http
from . import _common
from .quote import build_quote
from .ride import _summary, dispatch_endpoint, parse_place_labels, ride_vals_from_quote
from ..models.babana_ride import DIRECT_CLIENT_NAME_MAX_LENGTH
from ..services import realtime_client, routing

_logger = logging.getLogger(__name__)

_ROUTE = {"type": "http", "auth": "none", "methods": ["POST"], "csrf": False, "readonly": False}


class _DriverNotEngaged(Exception):
    """Le service temps réel a refusé d'engager le chauffeur (proposition en cours, ou déjà
    engagé) : la création de la course est défaite avec le savepoint qui la porte."""


def _driver_of(user):
    driver = user._babana_driver()
    return driver.sudo() if driver else None


def _direct_payload(ride):
    """La réponse de création : le résumé commun, plus ce que le panneau de course du chauffeur
    affiche -- la course naît « Sur place », il n'y a pas d'approche à dessiner."""
    payload = _summary(ride)
    details = ride._babana_driver_ride_details()
    payload.update(
        {
            "distanceMeters": details["distanceMeters"],
            "clientName": details["directClientName"],
            "arrivedAt": _common.iso_datetime(ride.arrived_at),
            "noShowGraceSeconds": ride._babana_no_show_grace_seconds(),
        }
    )
    return payload


class DirectRideController(http.Controller):
    # --- POST /drivers/me/direct/quote ----------------------------------------------------------

    @http.route("/api/v1/drivers/me/direct/quote", **_ROUTE)
    def direct_quote(self, **_kwargs):
        try:
            payload, status = self._direct_quote()
            return _common.json_response(payload, status)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except routing.RouteUnavailable as exc:
            return _common.error_response("ROUTE_UNAVAILABLE", str(exc), 503)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/drivers/me/direct/quote")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _direct_quote(self):
        env, user = _common.authenticated_user()
        if not _driver_of(user):
            return _common.error_payload("UNAUTHORIZED", "compte non rattaché à un chauffeur"), 401
        return build_quote(env, user.partner_id, _common.parse_json_body() or {}, direct=True)

    # --- POST /drivers/me/direct/rides ----------------------------------------------------------

    @http.route("/api/v1/drivers/me/direct/rides", **_ROUTE)
    def create_direct_ride(self, **_kwargs):
        return dispatch_endpoint("createDirectRide", self._create_direct_ride)

    def _create_direct_ride(self):
        env, user = _common.authenticated_user()
        driver = _driver_of(user)
        if not driver:
            return _common.error_payload("UNAUTHORIZED", "compte non rattaché à un chauffeur"), 401
        body = _common.parse_json_body() or {}

        quote_id = body.get("quoteId")
        if not quote_id:
            return _common.error_payload("VALIDATION_ERROR", "quoteId est requis"), 400
        client_name = body.get("clientName")
        if (
            not isinstance(client_name, str)
            or not client_name.strip()
            or len(client_name.strip()) > DIRECT_CLIENT_NAME_MAX_LENGTH
        ):
            return _common.error_payload(
                "VALIDATION_ERROR", f"clientName doit contenir de 1 à {DIRECT_CLIENT_NAME_MAX_LENGTH} caractères"
            ), 400
        labels, stop_labels, error = parse_place_labels(body)
        if error:
            return error

        # Mêmes conditions que le passage en ligne (dossier, moto, pièces, plafond d'encaisse,
        # solde, selfie) : une course directe met le chauffeur en ligne (arbitrage du 27 novembre),
        # elle ne contourne aucune d'elles.
        refusal = driver._check_online_eligibility()
        if refusal:
            code, message = refusal
            return _common.error_payload(code, message), 403
        if driver._has_active_ride():
            return _common.error_payload("DRIVER_HAS_ACTIVE_RIDE", "une course est déjà en cours"), 409

        quote = env["babana.quote"].sudo().search(
            [("public_id", "=", quote_id), ("client_id", "=", user.partner_id.id), ("direct", "=", True)], limit=1
        )
        if not quote:
            return _common.error_payload("QUOTE_NOT_FOUND", "estimation inconnue"), 404
        if quote.is_expired():
            return _common.error_payload("QUOTE_EXPIRED", "l'estimation a expiré ; en redemander une"), 410

        # La course et l'engagement côté temps réel réussissent ensemble ou pas du tout : la
        # création vit dans un savepoint, défait si le service refuse d'engager le chauffeur (une
        # proposition vient de lui être réservée -- invariant 4) ou ne répond pas. Aucun appel
        # « au commit » n'est enregistré dans ce savepoint (D33) : la création n'en porte pas.
        try:
            with env.cr.savepoint():
                client = env["res.partner"].sudo().create(
                    {"name": client_name.strip(), "babana_direct_client": True}
                )
                ride = env["babana.ride"].sudo().action_create_direct(
                    ride_vals_from_quote(quote, client=client, labels=labels, stop_labels=stop_labels),
                    driver=driver,
                )
                if not realtime_client.engage_direct(ride=ride, driver_public_id=driver.public_id):
                    raise _DriverNotEngaged()
        except _DriverNotEngaged:
            return _common.error_payload(
                "DRIVER_HAS_ACTIVE_RIDE", "une proposition ou une course est déjà en cours"
            ), 409

        # Engagé : toute erreur qui suit défait la course avec la requête -- le chauffeur doit
        # alors retrouver sa disponibilité, sinon il resterait hors du vivier sans course. Rejeu
        # D25 compris : la requête rejouée créera une autre course, avec un autre identifiant.
        try:
            if not driver.is_online:
                driver.write({"is_online": True})
            driver._babana_release_compliance_hold()
            return _direct_payload(ride), 201
        except Exception:
            realtime_client.release_reservation(driver_public_id=driver.public_id)
            raise
