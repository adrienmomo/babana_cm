# Le nom du client (11 décembre, maître d'ouvrage) : un compte créé par téléphone porte son numéro
# pour nom -- l'app demande le nom, et ne lâche pas l'écran tant que `nameRequired` est vrai.
# POST /me/name le pose ; un chauffeur, dont le nom vient du dossier, ne le change pas.
from __future__ import annotations

import json

from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestMeName(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _me(self, token):
        return self.url_open("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    def _set_name(self, token, body):
        headers = {"Content-Type": "application/json"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        return self.url_open("/api/v1/me/name", data=json.dumps(body).encode(), headers=headers)

    def _phone_client(self, phone="+237690001101"):
        return self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")

    def test_a_new_phone_account_must_give_its_name(self):
        user = self._phone_client()
        body = self._me(self._token(user)).json()
        self.assertEqual(body["displayName"], "+237690001101")
        self.assertIs(body["nameRequired"], True)

    def test_the_name_given_is_kept_trimmed_and_no_longer_required(self):
        user = self._phone_client("+237690001102")
        token = self._token(user)

        response = self._set_name(token, {"displayName": "  Amina Ndjock "})

        self.assertEqual(response.status_code, 200, response.text)
        self.assertEqual(response.json()["displayName"], "Amina Ndjock")
        self.assertIs(response.json()["nameRequired"], False)
        self.assertEqual(user.partner_id.name, "Amina Ndjock")
        self.assertIs(self._me(token).json()["nameRequired"], False)

    def test_a_google_account_already_has_a_name(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub="sub-me-name", email="me-name@example.invalid", name="Paul Ekane", role="client"
        )
        self.assertIs(self._me(self._token(user)).json()["nameRequired"], False)

    def test_not_a_name_is_refused_and_nothing_is_written(self):
        user = self._phone_client("+237690001103")
        token = self._token(user)
        for displayName in ["+237690001103", "   ", "A", "x" * 61, None]:
            response = self._set_name(token, {"displayName": displayName})
            self.assertEqual(response.status_code, 400, displayName)
            self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")
        self.assertEqual(user.partner_id.name, "+237690001103")
        self.assertIs(self._me(token).json()["nameRequired"], True)

    def test_a_driver_never_needs_nor_changes_his_name_from_the_app(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690001104", role="driver")
        token = self._token(user)
        self.assertIs(self._me(token).json()["nameRequired"], False)

        response = self._set_name(token, {"displayName": "Autre Nom"})

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "NAME_NOT_EDITABLE")
        self.assertEqual(user.partner_id.name, "+237690001104")

    def test_without_a_token_nothing_happens(self):
        self.assertEqual(self._set_name(None, {"displayName": "Amina"}).status_code, 401)
