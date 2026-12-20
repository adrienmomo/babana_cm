"""Historique privé associé à la course dès son acceptation."""
from uuid import UUID

from odoo import fields, http

from . import _common
from ..services import i18n, push, realtime_client

QUICK_LABELS = {
    "driver_on_my_way": "J’arrive",
    "driver_outside": "Je suis devant",
    "driver_where_are_you": "Où êtes-vous ?",
    "driver_in_traffic": "Je suis dans les embouteillages",
    "client_coming": "J’arrive",
    "client_wait_please": "Attendez-moi, s’il vous plaît",
    "client_where_are_you": "Où êtes-vous ?",
    "client_at_pickup": "Je suis au point de départ",
}
WRITABLE_STATES = ("assigned", "in_progress")
PAGE_SIZE = 100
BASE_ROUTE = "/api/v1/rides/<string:ride_id>/chat"


def _wire(message):
    return {
        "id": message.id,
        "from": message.sender,
        "text": message.text or None,
        "code": message.code or None,
        "sentAt": _common.iso_datetime(message.create_date),
    }


class RideChatController(http.Controller):
    @http.route(BASE_ROUTE, type="http", auth="none", methods=["GET", "POST"], csrf=False, readonly=False)
    def ride_chat(self, ride_id, **params):
        ride, role, messages, error = self._participant(ride_id)
        if error is not None:
            return error

        if http.request.httprequest.method == "GET":
            try:
                before = int(params["before"]) if "before" in params else None
            except (TypeError, ValueError):
                return _common.error_response("VALIDATION_ERROR", "curseur invalide", 400)
            domain = [("ride_id", "=", ride.id)]
            if before is not None:
                domain.append(("id", "<", before))
            page = messages.browse() if params.get("unreadOnly") == "1" else messages.search(
                domain, order="id desc", limit=PAGE_SIZE + 1
            )
            unread = messages.search_count(self._unread_domain(ride, role))
            return _common.json_response({
                "messages": [_wire(m) for m in reversed(page[:PAGE_SIZE])],
                "nextBefore": page[PAGE_SIZE - 1].id if len(page) > PAGE_SIZE else None,
                "writable": ride.state in WRITABLE_STATES,
                "unread": unread,
                "interlocutor": ride.driver_id.user_id.partner_id.name if role == "client" else ride.client_id.name,
            }, 200)

        body = _common.parse_json_body()
        if not isinstance(body, dict):
            return _common.error_response("VALIDATION_ERROR", "message invalide", 400)
        raw_text, code = body.get("text"), body.get("code")
        value = raw_text.strip() if isinstance(raw_text, str) else ""
        valid_text = code is None and 0 < len(value) <= 1000
        valid_code = (raw_text is None and isinstance(code, str)
                      and code in QUICK_LABELS and code.startswith(f"{role}_"))
        try:
            request_id = str(UUID(http.request.httprequest.headers.get("Idempotency-Key", "")))
        except (TypeError, ValueError, AttributeError):
            request_id = None
        if not request_id or not (valid_text or valid_code):
            return _common.error_response("VALIDATION_ERROR", "message invalide", 400)

        payload, status = _common.run_idempotent(
            f"rideChat:{ride_id}:{role}",
            lambda: self._send(ride, role, messages, request_id, value, code),
        )
        return _common.json_response(payload, status)

    @staticmethod
    def _unread_domain(ride, role):
        return [("ride_id", "=", ride.id), ("sender", "!=", role), ("read_at", "=", False)]

    @staticmethod
    def _participant(ride_id):
        """(course, rôle, messages au nom de l'appelant, erreur). D54 : la course et ses messages
        se lisent au nom de l'appelant -- les règles d'enregistrement sont la garde, et la course
        d'un autre ne se distingue pas d'une course inexistante."""
        try:
            env, user = _common.authenticated_user()
        except _common.AuthenticationFailed as exc:
            return None, None, None, _common.error_response(exc.code, "authentification requise", exc.status)
        ride = env["babana.ride"].with_user(user).search([("public_id", "=", ride_id)], limit=1)
        if ride and ride.assigned_at and ride.origin == "app":
            # sudo() ciblé : l'appartenance vient d'être établie au nom de l'appelant.
            ride = ride.sudo()
            messages = env["babana.ride.message"].with_user(user)
            if ride.client_id == user.partner_id:
                return ride, "client", messages, None
            if ride.driver_id.user_id.id == user.id:
                return ride, "driver", messages, None
        return None, None, None, _common.error_response("RIDE_NOT_FOUND", "conversation inconnue", 404)

    @http.route(BASE_ROUTE + "/read", type="http", auth="none", methods=["POST"], csrf=False, readonly=False)
    def mark_chat_read(self, ride_id, **_params):
        ride, role, messages, error = self._participant(ride_id)
        if error is not None:
            return error
        body = _common.parse_json_body()
        through = body.get("through") if isinstance(body, dict) else None
        if type(through) is not int or not 0 < through <= 2147483647:
            return _common.error_response("VALIDATION_ERROR", "message de lecture invalide", 400)
        if not messages.search_count([("id", "=", through), ("ride_id", "=", ride.id)], limit=1):
            return _common.error_response("VALIDATION_ERROR", "message de lecture inconnu", 400)
        domain = self._unread_domain(ride, role)
        # Écriture : sudo, sur les seuls messages que l'appelant vient de lire à son nom.
        messages.search([*domain, ("id", "<=", through)]).sudo().write({"read_at": fields.Datetime.now()})
        return _common.json_response({"unread": messages.search_count(domain)}, 200)

    @staticmethod
    def _send(ride, role, messages, request_id, value, code):
        env = ride.env
        # Prend le même verrou que les transitions de fin et d’annulation.
        ride._lock_for_update()
        previous = messages.search([
            ("ride_id", "=", ride.id), ("sender", "=", role), ("request_id", "=", request_id),
        ], limit=1)
        if previous:
            return _wire(previous), 200
        if ride.state not in WRITABLE_STATES:
            return _common.error_payload("RIDE_INVALID_TRANSITION", "conversation en lecture seule"), 409
        message = messages.sudo().create({
            "ride_id": ride.id, "sender": role, "request_id": request_id,
            "text": value or False, "code": code or False,
        })
        payload = _wire(message)
        realtime_client.notify_chat_message(
            env, ride_id=ride.public_id, client_id=ride._babana_client_public_id(),
            driver_id=ride.driver_id.public_id, message=payload,
        )
        recipient = ride.driver_id.user_id if role == "client" else ride.client_id.user_ids[:1]
        if recipient:
            sender = ride.client_id.name if role == "client" else ride.driver_id.user_id.partner_id.name
            app_name = "Babana Pro" if role == "client" else "Babana Client"
            # I18N-EN : dans la langue du destinataire -- un message rapide est un code, son libellé
            # se traduit ; un texte libre part tel qu'il a été écrit.
            language = i18n.language_of_user(recipient)
            preview = " ".join((value or i18n.tr(language, QUICK_LABELS[code])).split())
            if len(preview) > 120:
                preview = preview[:119] + "…"
            push.notify_users_async(env, recipient, push.PushMessage(
                title=f"{sender or (i18n.tr(language, 'Client') if role == 'client' else i18n.tr(language, 'Chauffeur'))} · {app_name}",
                body=preview,
                data={"type": "ride-chat", "rideId": ride.public_id, "messageId": str(message.id)},
                high_priority=True,
                collapse_key="babana-chat-%s" % ride.public_id,
            ))
        return payload, 201
