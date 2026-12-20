# Contacts de confiance du client (TRUSTED-CONTACTS, 20 décembre).
from __future__ import annotations

import json

from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestTrustedContacts(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _call(self, user, path, method="GET", body=None):
        headers = {"Authorization": f"Bearer {self._token(user)}", "Content-Type": "application/json"}
        return self.opener.request(method, self.base_url() + path, data=json.dumps(body).encode() if body is not None else None, headers=headers, timeout=30)

    def _client(self, phone):
        return self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")

    def _add(self, user, name="Maman", phone="+237 699 11 22 33"):
        return self._call(user, "/api/v1/me/trusted-contacts", "POST", {"name": name, "phone": phone})

    def test_contacts_are_added_in_order_with_a_normalised_number(self):
        user = self._client("+237690008101")
        first = self._add(user)
        self.assertEqual(first.status_code, 201)
        self.assertEqual(first.json()["contact"]["phone"], "+237699112233")
        self._add(user, "Paul (Paris)", "0033 6 12 34 56 78")
        contacts = self._call(user, "/api/v1/me/trusted-contacts").json()["contacts"]
        self.assertEqual([(c["name"], c["phone"]) for c in contacts], [("Maman", "+237699112233"), ("Paul (Paris)", "+33612345678")])

    def test_the_first_contact_is_the_emergency_contact_copied_on_an_incident(self):
        user = self._client("+237690008102")
        self.assertFalse(user.partner_id.babana_emergency_contact)
        self._add(user, "Maman", "+237699112233")
        self._add(user, "Paul", "+237699445566")
        self.assertEqual(user.partner_id.babana_emergency_contact, "+237699112233")
        first = self._call(user, "/api/v1/me/trusted-contacts").json()["contacts"][0]
        self._call(user, f"/api/v1/me/trusted-contacts/{first['id']}/delete", "POST", {})
        user.partner_id.invalidate_recordset()
        self.assertEqual(user.partner_id.babana_emergency_contact, "+237699445566")

    def test_the_number_of_contacts_is_capped_by_a_setting(self):
        self.env["ir.config_parameter"].sudo().set_param("babana.trusted_contacts_max", "1")
        user = self._client("+237690008103")
        self.assertEqual(self._add(user).status_code, 201)
        refused = self._add(user, "Paul", "+237699445566")
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.json()["error"]["code"], "TRUSTED_CONTACTS_LIMIT_REACHED")

    def test_invalid_contacts_are_refused(self):
        user = self._client("+237690008104")
        for body in [{"name": "", "phone": "+237699112233"}, {"name": "Maman", "phone": "699"}, {"name": "Maman", "phone": "abc"}, {"name": "Maman"}]:
            self.assertEqual(self._call(user, "/api/v1/me/trusted-contacts", "POST", body).status_code, 400, body)

    def test_a_client_deletes_only_his_own_contacts_and_a_driver_has_none(self):
        owner = self._client("+237690008105")
        other = self._client("+237690008106")
        contact = self._add(owner).json()["contact"]
        refused = self._call(other, f"/api/v1/me/trusted-contacts/{contact['id']}/delete", "POST", {})
        self.assertEqual(refused.status_code, 404)
        self.assertEqual(refused.json()["error"]["code"], "TRUSTED_CONTACT_NOT_FOUND")
        self.assertEqual(self._call(owner, f"/api/v1/me/trusted-contacts/{contact['id']}/delete", "POST", {}).json(), {"contacts": []})
        driver = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690008107", role="driver")
        self.assertEqual(self._call(driver, "/api/v1/me/trusted-contacts").status_code, 401)

    def test_contacts_are_erased_with_the_account(self):
        user = self._client("+237690008108")
        self._add(user)
        partner = user.partner_id
        user._babana_delete_account()
        self.assertFalse(self.env["babana.trusted.contact"].sudo().search([("partner_id", "=", partner.id)]))
