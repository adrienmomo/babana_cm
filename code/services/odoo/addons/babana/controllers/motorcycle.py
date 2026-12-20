# « Ma moto » dans Babana Pro (MY-BIKE, BIKE-REPORT, 20 décembre) : la moto de la flotte affectée au
# chauffeur (D6 -- l'entreprise la possède) et les problèmes qu'il y signale. L'état de l'assurance
# est décidé ici, avec la même fenêtre d'alerte que le back-office
# (`babana.expiry_alert_window_days`) : l'app ne compare aucune date (invariant 3).
from __future__ import annotations

import logging
from datetime import timedelta

from odoo import fields, http

from . import _common
from ..models.babana_motorcycle_report import REPORT_KINDS

_logger = logging.getLogger(__name__)

_GET_ROUTE = {"type": "http", "auth": "none", "methods": ["GET"], "csrf": False}
# readonly=False : auth='none' est en lecture seule par défaut depuis Odoo 18 (docs/odoo-pitfalls.md).
_POST_ROUTE = {"type": "http", "auth": "none", "methods": ["POST"], "csrf": False, "readonly": False}

RECENT_REPORTS = 5


def _insurance_status(motorcycle) -> str:
    expires_on = motorcycle.insurance_expires_on
    if not expires_on:
        return "unknown"
    today = fields.Date.context_today(motorcycle)
    if expires_on < today:
        return "expired"
    if expires_on <= today + timedelta(days=motorcycle._expiry_alert_window_days()):
        return "expiring"
    return "valid"


def _report_payload(report) -> dict:
    return {
        "id": report.id,
        "kind": report.kind,
        "cannotRide": report.cannot_ride,
        "status": report.status,
        "createdAt": report.create_date.replace(microsecond=0).isoformat() + "Z",
    }


def _motorcycle_payload(motorcycle) -> dict:
    return {
        "licensePlate": motorcycle.license_plate,
        "brand": motorcycle.brand or None,
        "model": motorcycle.model or None,
        "year": motorcycle.year or None,
        "vehicleClass": motorcycle.vehicle_class,
        "state": motorcycle.state,
        "insurer": motorcycle.insurer or None,
        "insuranceExpiresOn": fields.Date.to_string(motorcycle.insurance_expires_on) if motorcycle.insurance_expires_on else None,
        "insuranceStatus": _insurance_status(motorcycle),
    }


class MotorcycleController(http.Controller):
    def _driver(self):
        _env, user = _common.authenticated_user()
        driver = user._babana_driver()
        if not driver:
            raise _common.AuthenticationFailed("UNAUTHORIZED")
        return driver

    @http.route("/api/v1/drivers/me/motorcycle", **_GET_ROUTE)
    def get_my_motorcycle(self, **_kwargs):
        try:
            driver = self._driver()
            motorcycle = driver.sudo().motorcycle_id
            reports = (
                driver.env["babana.motorcycle.report"]
                .sudo()
                .search([("driver_id", "=", driver.id), ("motorcycle_id", "=", motorcycle.id)], limit=RECENT_REPORTS)
                if motorcycle
                else []
            )
            return _common.json_response(
                {
                    "motorcycle": _motorcycle_payload(motorcycle) if motorcycle else None,
                    "reports": [_report_payload(report) for report in reports],
                },
                200,
            )
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans GET /api/v1/drivers/me/motorcycle")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)

    @http.route("/api/v1/drivers/me/motorcycle/reports", **_POST_ROUTE)
    def report_motorcycle_problem(self, **_kwargs):
        try:
            driver = self._driver()
            body = _common.parse_json_body()
            if not isinstance(body, dict) or body.get("kind") not in dict(REPORT_KINDS):
                return _common.error_response("VALIDATION_ERROR", "kind invalide", 400)
            note = body.get("note")
            if note is not None and not isinstance(note, str):
                return _common.error_response("VALIDATION_ERROR", "note invalide", 400)
            if not driver.sudo().motorcycle_id:
                return _common.error_response("NO_MOTORCYCLE_ASSIGNED", "aucune moto affectée", 409)
            report = driver.env["babana.motorcycle.report"]._babana_report(
                driver=driver.sudo(), kind=body["kind"], note=note, cannot_ride=bool(body.get("cannotRide"))
            )
            return _common.json_response({"report": _report_payload(report)}, 201)
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/drivers/me/motorcycle/reports")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)
