# La photo de profil (13 décembre, maître d'ouvrage) : « Drivers and client should be able to edit
# their profile photo ». Le client la change lui-même (POST /me/photo), elle vaut tout de suite. Le
# chauffeur la dépose comme une pièce (POST /driver/documents) : le client la voit pendant la
# course, l'agence la valide d'abord -- son profil montre la dernière photo validée.
from __future__ import annotations

from odoo.tests.common import HttpCase, tagged

_A_JPEG = b"\xff\xd8\xff\xe0\x00\x10JFIF" + b"\x00" * 32
_A_PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 32
_A_PDF = b"%PDF-1.4\n" + b"\x00" * 32


@tagged("post_install", "-at_install")
class TestMePhoto(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _me(self, token):
        return self.url_open("/api/v1/me", headers={"Authorization": f"Bearer {token}"})

    def _upload(self, token, *, data=_A_JPEG, content_type="image/jpeg", filename="moi.jpg"):
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        files = {"file": (filename, data, content_type)} if data is not None else None
        return self.url_open("/api/v1/me/photo", data={"contentType": content_type}, files=files, headers=headers)

    def _client(self, phone):
        return self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")

    def test_a_client_without_a_photo_has_none(self):
        self.assertIsNone(self._me(self._token(self._client("+237690001201"))).json()["photoUrl"])

    def test_the_photo_a_client_gives_is_his_at_once(self):
        user = self._client("+237690001202")
        token = self._token(user)

        response = self._upload(token)

        self.assertEqual(response.status_code, 200, response.text)
        key = user.partner_id.sudo().babana_photo_key
        self.assertTrue(key.startswith(f"clients/{user.partner_id.id}/profile_photo/"), key)
        self.assertIn(key, response.json()["photoUrl"])
        # Une URL signée à durée limitée, jamais une adresse durable.
        self.assertIn("X-Amz-Expires=3600", response.json()["photoUrl"])
        self.assertIn(key, self._me(token).json()["photoUrl"])

    def test_a_new_photo_replaces_the_previous_one(self):
        user = self._client("+237690001203")
        token = self._token(user)
        self._upload(token)
        first = user.partner_id.sudo().babana_photo_key

        response = self._upload(token, data=_A_PNG, content_type="image/png", filename="moi.png")

        self.assertEqual(response.status_code, 200, response.text)
        second = user.partner_id.sudo().babana_photo_key
        self.assertNotEqual(first, second)
        self.assertTrue(second.endswith(".png"))
        self.assertIn(second, self._me(token).json()["photoUrl"])

    def test_the_validity_of_the_link_is_a_setting(self):
        self.env["ir.config_parameter"].sudo().set_param("babana.client_photo_url_ttl_seconds", "600")
        user = self._client("+237690001204")
        token = self._token(user)

        self.assertIn("X-Amz-Expires=600", self._upload(token).json()["photoUrl"])

    def test_what_is_not_a_photo_is_refused_and_nothing_is_kept(self):
        user = self._client("+237690001205")
        token = self._token(user)
        cases = [
            (dict(data=_A_PDF, content_type="application/pdf", filename="moi.pdf"), "VALIDATION_ERROR"),
            # Le type réel, pas celui déclaré (même règle que les pièces, L1-05 critère 4).
            (dict(data=_A_PDF, content_type="image/jpeg"), "DOCUMENT_TYPE_MISMATCH"),
            (dict(data=None), "VALIDATION_ERROR"),
        ]
        for kwargs, code in cases:
            response = self._upload(token, **kwargs)
            self.assertEqual(response.status_code, 400, kwargs)
            self.assertEqual(response.json()["error"]["code"], code, kwargs)
        self.assertFalse(user.partner_id.sudo().babana_photo_key)

    def test_a_photo_above_the_upload_limit_is_refused(self):
        self.env["ir.config_parameter"].sudo().set_param("babana.document_max_upload_bytes", "16")
        user = self._client("+237690001206")

        response = self._upload(self._token(user))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")
        self.assertFalse(user.partner_id.sudo().babana_photo_key)

    def test_a_driver_changes_his_photo_as_a_document_reviewed_by_the_agency(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690001207", role="driver")

        response = self._upload(self._token(user))

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "PHOTO_NOT_EDITABLE")
        self.assertFalse(user.partner_id.sudo().babana_photo_key)

    def test_without_a_token_nothing_happens(self):
        self.assertEqual(self._upload(None).status_code, 401)


@tagged("post_install", "-at_install")
class TestDriverOwnPhoto(HttpCase):
    """Le chauffeur voit sur son profil la photo que voient ses clients : la dernière validée."""

    def setUp(self):
        super().setUp()
        self.user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690001208", role="driver")
        self.driver = self.user._babana_driver().sudo()

    def _photo_url(self):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(self.user)
        return self.url_open("/api/v1/me", headers={"Authorization": f"Bearer {token}"}).json()["photoUrl"]

    def _photo(self, key, status):
        return self.env["babana.driver.document"].sudo().create(
            {"driver_id": self.driver.id, "document_type": "profile_photo", "storage_key": key, "mime_type": "image/jpeg", "verification_status": status}
        )

    def test_no_validated_photo_no_photo(self):
        self._photo("test/en-attente.jpg", "pending")
        self.assertIsNone(self._photo_url())

    def test_the_validated_photo_and_not_the_one_waiting(self):
        self._photo("test/validee.jpg", "verified")
        self._photo("test/en-attente.jpg", "pending")

        url = self._photo_url()

        self.assertIn("test/validee.jpg", url)
        self.assertIn("X-Amz-Expires=3600", url)
