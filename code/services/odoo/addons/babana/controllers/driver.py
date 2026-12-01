# Bascule en ligne / hors ligne (L3-04, D7, C-01 driver.ts) et activité encaissée du chauffeur
# (GET /drivers/me/activity). Odoo est la source de vérité de l'éligibilité (dossier approuvé, moto
# affectée, assurance valide, permis valide, solde suffisant, selfie) -- ce contrôleur ne fait
# qu'appliquer les motifs de refus distincts renvoyés par babana_driver.py (invariant 3 : aucune
# règle métier ici, seulement leur traduction en réponse HTTP). Le service temps réel reçoit
# l'autorisation et applique l'insertion/le retrait dans le géo-index -- il ne décide de rien.
#
# 29 novembre : GET /drivers/me/cash (compte courant, remises) est retiré avec l'encaisse à
# remettre (D8) -- le solde du chauffeur est le seul compte.
from __future__ import annotations

import logging
from datetime import date

from odoo import http

from . import _common
from ..models.babana_driver import ACTIVITY_VIEWS

_logger = logging.getLogger(__name__)

# readonly=False explicite : auth='none' est en lecture seule par défaut depuis Odoo 18
# (code/docs/odoo-pitfalls.md) -- cet endpoint écrit (is_online).
_POST_ROUTE = {"type": "http", "auth": "none", "methods": ["POST"], "csrf": False, "readonly": False}

# GET /drivers/me/activity ne modifie rien -- readonly par défaut convient, pas d'override.
_GET_ROUTE = {"type": "http", "auth": "none", "methods": ["GET"], "csrf": False}


class DriverController(http.Controller):
    @http.route("/api/v1/drivers/me/activity", **_GET_ROUTE)
    def get_activity(self, **_kwargs):
        try:
            payload, status = self._get_activity()
            return _common.json_response(payload, status)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/drivers/me/activity")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _get_activity(self):
        """Recette encaissée par jour, semaine et mois (accueil et écran « Argent »), depuis ses
        courses réglées. Un chauffeur suspendu garde la lecture de ce qu'il a encaissé (D55), un
        dossier jamais approuvé n'a rien encaissé."""
        env, user = _common.authenticated_user()
        driver = user._babana_driver()
        if not driver:
            return _common.error_payload("UNAUTHORIZED", "compte non rattaché à un chauffeur"), 401
        if driver.state not in ("approved", "suspended"):
            return _common.error_payload(
                "DRIVER_NOT_APPROVED", "le dossier chauffeur n'est pas approuvé"
            ), 403
        return driver.with_user(user)._babana_activity(), 200

    @http.route("/api/v1/drivers/me/activity/rides", **_GET_ROUTE)
    def get_activity_rides(self, **kwargs):
        try:
            payload, status = self._get_activity_rides(kwargs)
            return _common.json_response(payload, status)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/drivers/me/activity/rides")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _get_activity_rides(self, params):
        """Les courses réglées d'une période du graphique (« Ma caisse », 29 novembre) -- affichées
        sous le graphique, à la place de l'ancien « Solde à remettre ». Mêmes accès que l'activité."""
        env, user = _common.authenticated_user()
        driver = user._babana_driver()
        if not driver:
            return _common.error_payload("UNAUTHORIZED", "compte non rattaché à un chauffeur"), 401
        if driver.state not in ("approved", "suspended"):
            return _common.error_payload(
                "DRIVER_NOT_APPROVED", "le dossier chauffeur n'est pas approuvé"
            ), 403
        view = params.get("view")
        try:
            start = date.fromisoformat(params.get("start") or "")
        except ValueError:
            start = None
        if view not in ACTIVITY_VIEWS or start is None:
            return _common.error_payload(
                "VALIDATION_ERROR", "view (day|week|month) et start (AAAA-MM-JJ) sont requis"
            ), 400
        payload = driver.with_user(user)._babana_activity_rides(view, start)
        for ride in payload["rides"]:
            ride["settledAt"] = _common.iso_datetime(ride["settledAt"])
        return payload, 200

    @http.route("/api/v1/drivers/me/availability", **_GET_ROUTE)
    def get_availability(self, **_kwargs):
        # 1er décembre : tout ce qui empêche le passage en ligne, d'un coup -- l'accueil grise la
        # bascule et liste les actions à faire. Mêmes codes que les refus du POST ci-dessous.
        try:
            env, user = _common.authenticated_user()
            driver = user._babana_driver()
            if not driver:
                return _common.error_response("UNAUTHORIZED", "compte non rattaché à un chauffeur", 401)
            driver = driver.sudo()
            blockers = [{"code": code, "message": message} for code, message in driver._online_blockers()]
            return _common.json_response({"online": bool(driver.is_online), "blockers": blockers}, 200)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/drivers/me/availability")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    @http.route("/api/v1/drivers/me/availability", **_POST_ROUTE)
    def set_availability(self, **_kwargs):
        try:
            payload, status = self._set_availability()
            return _common.json_response(payload, status)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/drivers/me/availability")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    def _set_availability(self):
        env, user = _common.authenticated_user()
        body = _common.parse_json_body() or {}
        online = body.get("online")
        if not isinstance(online, bool):
            return _common.error_payload("VALIDATION_ERROR", "online (booléen) est requis"), 400

        driver = user._babana_driver()
        if not driver:
            # Un jeton porte role='driver' uniquement si babana.driver existe (L1-03R,
            # controllers/auth.py:_issue_access_token) -- ne devrait jamais se produire, même
            # traitement que tout autre défaut d'authentification (voir _common.py).
            return _common.error_payload("UNAUTHORIZED", "compte non rattaché à un chauffeur"), 401

        if online:
            refusal = driver.sudo()._check_online_eligibility()
            if refusal:
                code, message = refusal
                return _common.error_payload(code, message), 403
            driver.sudo().write({"is_online": True})
            driver.sudo()._babana_release_compliance_hold()
            return {"online": True}, 200

        refusal = driver.sudo()._check_offline_allowed()
        if refusal:
            code, message = refusal
            return _common.error_payload(code, message), 409
        driver.sudo().write({"is_online": False})
        return {"online": False}, 200
