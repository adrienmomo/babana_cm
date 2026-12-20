# « Signaler un problème » sur une course passée (RIDE-REPORT, 20 décembre), depuis « Mes courses »
# des deux apps. Seuls le client et le chauffeur de la course le peuvent ; la course d'un autre ne
# se distingue pas d'une course inexistante (RIDE_NOT_FOUND, comme la conversation -- D54). Les
# problèmes proposés dépendent du rôle (le client perd un objet, le chauffeur en trouve un).
from __future__ import annotations

import logging

from odoo import http

from . import _common
from ..models.babana_ride_report import KINDS_BY_ROLE

_logger = logging.getLogger(__name__)


class RideReportController(http.Controller):
    @http.route("/api/v1/rides/<string:ride_id>/reports", type="http", auth="none", methods=["POST"], csrf=False, readonly=False)
    def report_ride_problem(self, ride_id, **_kwargs):
        try:
            env, user = _common.authenticated_user()
            ride = env["babana.ride"].with_user(user).search([("public_id", "=", ride_id)], limit=1)
            role = None
            if ride:
                # sudo() ciblé : l'appartenance vient d'être établie au nom de l'appelant.
                ride = ride.sudo()
                if ride.client_id == user.partner_id:
                    role = "client"
                elif ride.driver_id.user_id.id == user.id:
                    role = "driver"
            if not role:
                return _common.error_response("RIDE_NOT_FOUND", "course inconnue", 404)
            body = _common.parse_json_body()
            kind = body.get("kind") if isinstance(body, dict) else None
            note = body.get("note") if isinstance(body, dict) else None
            if kind not in KINDS_BY_ROLE[role] or (note is not None and not isinstance(note, str)):
                return _common.error_response("VALIDATION_ERROR", "problème inconnu pour ce rôle", 400)
            report = env["babana.ride.report"]._babana_report(ride=ride, user=user, role=role, kind=kind, note=note)
            return _common.json_response(
                {"report": {"id": report.id, "kind": report.kind, "status": report.status, "createdAt": report.create_date.replace(microsecond=0).isoformat() + "Z"}},
                201,
            )
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/rides/<id>/reports")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)
