# Adresses enregistrées du client (FAVORITE-PLACES, 20 décembre).
from __future__ import annotations

import json

from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestClientPlaces(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _call(self, user, path, method="GET", body=None):
        headers = {"Authorization": f"Bearer {self._token(user)}", "Content-Type": "application/json"}
        url = self.base_url() + path
        return self.opener.request(method, url, data=json.dumps(body).encode() if body is not None else None, headers=headers, timeout=30)

    def _client(self, phone):
        return self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")

    def _place(self, **values):
        return {"kind": "other", "name": "Marché", "label": "Marché Central, Douala", "latitude": 4.05, "longitude": 9.70, **values}

    def test_home_and_work_come_first_and_a_new_home_replaces_the_old(self):
        user = self._client("+237690007101")
        self.assertEqual(self._call(user, "/api/v1/me/places", "POST", self._place()).status_code, 201)
        self._call(user, "/api/v1/me/places", "POST", self._place(kind="home", name="ignoré", label="Bonamoussadi", landmark=" Portail bleu "))
        self._call(user, "/api/v1/me/places", "POST", self._place(kind="work", label="Akwa"))
        self._call(user, "/api/v1/me/places", "POST", self._place(kind="home", label="Logpom"))
        places = self._call(user, "/api/v1/me/places").json()["places"]
        self.assertEqual([(p["kind"], p["name"], p["label"]) for p in places], [
            ("home", "Maison", "Logpom"),
            ("work", "Travail", "Akwa"),
            ("other", "Marché", "Marché Central, Douala"),
        ])

    def test_the_landmark_is_kept_trimmed(self):
        user = self._client("+237690007102")
        place = self._call(user, "/api/v1/me/places", "POST", self._place(kind="home", landmark="  Portail bleu  ")).json()["place"]
        self.assertEqual(place["landmark"], "Portail bleu")

    def test_the_number_of_other_places_is_capped_by_a_setting(self):
        self.env["ir.config_parameter"].sudo().set_param("babana.client_places_max", "2")
        user = self._client("+237690007103")
        for name in ("A", "B"):
            self.assertEqual(self._call(user, "/api/v1/me/places", "POST", self._place(name=name)).status_code, 201)
        refused = self._call(user, "/api/v1/me/places", "POST", self._place(name="C"))
        self.assertEqual(refused.status_code, 409)
        self.assertEqual(refused.json()["error"]["code"], "PLACES_LIMIT_REACHED")
        self.assertEqual(self._call(user, "/api/v1/me/places", "POST", self._place(kind="home")).status_code, 201)

    def test_invalid_places_are_refused(self):
        user = self._client("+237690007104")
        for body in [
            self._place(kind="bureau"),
            self._place(name="  "),
            self._place(label=""),
            self._place(latitude=95),
            self._place(longitude="9.7"),
        ]:
            self.assertEqual(self._call(user, "/api/v1/me/places", "POST", body).status_code, 400, body)

    def test_a_client_deletes_only_his_own_places(self):
        owner = self._client("+237690007105")
        other = self._client("+237690007106")
        place = self._call(owner, "/api/v1/me/places", "POST", self._place()).json()["place"]
        self.assertEqual(self._call(other, f"/api/v1/me/places/{place['id']}/delete", "POST", {}).status_code, 404)
        response = self._call(owner, f"/api/v1/me/places/{place['id']}/delete", "POST", {})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"places": []})

    def test_a_place_is_edited_in_place_even_at_the_cap(self):
        self.env["ir.config_parameter"].sudo().set_param("babana.client_places_max", "1")
        owner = self._client("+237690007108")
        other = self._client("+237690007109")
        place = self._call(owner, "/api/v1/me/places", "POST", self._place()).json()["place"]
        edited = self._call(owner, "/api/v1/me/places", "POST", self._place(id=place["id"], name="Marché Sandaga", label="Sandaga", landmark="Entrée nord"))
        self.assertEqual(edited.status_code, 200)
        self.assertEqual(edited.json()["place"], {**place, "name": "Marché Sandaga", "label": "Sandaga", "landmark": "Entrée nord"})
        places = self._call(owner, "/api/v1/me/places").json()["places"]
        self.assertEqual([p["id"] for p in places], [place["id"]])
        # Le lieu d'un autre client ne se modifie pas.
        refused = self._call(other, "/api/v1/me/places", "POST", self._place(id=place["id"]))
        self.assertEqual(refused.status_code, 404)
        self.assertEqual(refused.json()["error"]["code"], "PLACE_NOT_FOUND")
        self.assertEqual(self._call(owner, "/api/v1/me/places", "POST", self._place(id="1")).status_code, 400)

    def test_a_driver_has_no_places(self):
        driver = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690007107", role="driver")
        self.assertEqual(self._call(driver, "/api/v1/me/places").status_code, 401)

    def test_places_are_erased_with_the_account(self):
        user = self._client("+237690007108")
        self._call(user, "/api/v1/me/places", "POST", self._place(kind="home"))
        partner = user.partner_id
        user._babana_delete_account()
        self.assertFalse(self.env["babana.client.place"].sudo().search([("partner_id", "=", partner.id)]))
