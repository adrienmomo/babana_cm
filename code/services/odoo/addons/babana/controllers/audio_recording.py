# POST /api/v1/drivers/me/audio-recordings (28 novembre) : un enregistrement du centre de
# sécurité, en multipart (fichier + champs), comme le selfie. Idempotent par `clientId` : la file
# hors connexion de l'app peut le renvoyer sans créer de doublon.
from __future__ import annotations

import logging
from datetime import datetime, timezone

from odoo import http
from odoo.http import request

from . import _common

_logger = logging.getLogger(__name__)

_POST_ROUTE = {"type": "http", "auth": "none", "methods": ["POST"], "csrf": False, "readonly": False}

_MESSAGES = {
    "VALIDATION_ERROR": "enregistrement invalide (fichier, date ou taille)",
    "DOCUMENT_TYPE_MISMATCH": "le type réel du fichier ne correspond pas au type déclaré (audio/mp4 attendu)",
    "RIDE_NOT_OWNED": "cette course n'est pas la vôtre",
}
_STATUS = {"VALIDATION_ERROR": 400, "DOCUMENT_TYPE_MISMATCH": 400, "RIDE_NOT_OWNED": 403}


def _parse_instant(value):
    try:
        parsed = datetime.fromisoformat((value or "").replace("Z", "+00:00"))
    except ValueError:
        return None
    if parsed.tzinfo is None:
        return None
    return parsed.astimezone(timezone.utc).replace(tzinfo=None)


class DriverAudioRecordingController(http.Controller):
    @http.route("/api/v1/drivers/me/audio-recordings", **_POST_ROUTE)
    def upload(self, **_kwargs):
        try:
            env, user = _common.authenticated_user()
            driver = user._babana_driver()
            if not driver:
                raise _common.AuthenticationFailed("UNAUTHORIZED")
            form = request.httprequest.form
            uploaded = request.httprequest.files.get("file")
            client_id = (form.get("clientId") or "").strip()
            recorded_at = _parse_instant(form.get("recordedAt"))
            try:
                duration = int(form.get("durationSeconds") or 0)
            except ValueError:
                duration = -1
            if uploaded is None or not client_id or len(client_id) > 64 or recorded_at is None or duration < 0:
                return _common.error_response("VALIDATION_ERROR", _MESSAGES["VALIDATION_ERROR"], 400)
            try:
                record = env["babana.driver.audio.recording"]._babana_receive(
                    driver.sudo(),
                    client_id=client_id,
                    data=uploaded.read(),
                    declared_type=form.get("contentType"),
                    recorded_at=recorded_at,
                    duration_seconds=duration,
                    ride_public_id=(form.get("rideId") or "").strip() or None,
                )
            except ValueError as exc:
                code = exc.args[0]
                return _common.error_response(code, _MESSAGES[code], _STATUS[code])
            return _common.json_response(
                {"id": record.id, "clientId": record.client_id, "recordedAt": _common.iso_datetime(record.recorded_at)},
                201,
            )
        except _common.AuthenticationFailed as exc:
            return _common.error_response(exc.code, "authentification requise", exc.status)
        except Exception:
            _logger.exception("erreur interne dans POST /api/v1/drivers/me/audio-recordings")
            return _common.error_response("INTERNAL_ERROR", "erreur interne", 500)
