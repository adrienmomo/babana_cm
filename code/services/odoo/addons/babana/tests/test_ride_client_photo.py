# La photo du client pendant la course (13 décembre, maître d'ouvrage : « those pictures should be
# made available during rides »). Le client voit déjà celle de son chauffeur (`ride.assigned`) ; le
# chauffeur affecté lit celle de son client de l'affectation à la fin du trajet -- comme le numéro
# (D42), jamais avant d'avoir accepté, plus une fois la course finie.
from __future__ import annotations

from odoo.tests.common import HttpCase, tagged

from ..controllers.auth import _issue_access_token


@tagged("post_install", "-at_install")
class TestRideClientPhoto(HttpCase):
    def _driver(self, phone):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="driver")
        driver = user._babana_driver().sudo()
        employee = self.env["hr.employee"].sudo().create({"name": f"Chauffeur {phone}"})
        driver.write({"employee_id": employee.id, "state": "approved"})
        return user, driver

    def _setup_ride(self, *, client_photo_key="clients/test/profile_photo/client.jpg"):
        client_user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690001301", role="client")
        partner = client_user.partner_id.sudo()
        if client_photo_key:
            partner.write({"babana_photo_key": client_photo_key})
        driver_user, driver = self._driver("+237690001302")
        ride = self.env["babana.ride"].sudo().action_request(
            {
                "client_id": partner.id,
                "pickup_latitude": 4.05,
                "pickup_longitude": 9.70,
                "dropoff_latitude": 4.06,
                "dropoff_longitude": 9.77,
            }
        )
        ride.action_propose(by_partner=partner, driver=driver)
        return ride, driver, driver_user, client_user

    def _client_photo(self, user, ride):
        token, _ = _issue_access_token(user)
        return self.url_open(f"/api/v1/rides/{ride.public_id}/client-photo", headers={"Authorization": f"Bearer {token}"})

    def test_the_assigned_driver_sees_his_client_photo_during_the_ride(self):
        ride, driver, driver_user, _client = self._setup_ride()
        ride.action_accept(by_driver=driver)

        response = self._client_photo(driver_user, ride)

        self.assertEqual(response.status_code, 200, response.text)
        self.assertIn("clients/test/profile_photo/client.jpg", response.json()["photoUrl"])

        ride.action_start(by_driver=driver)
        self.assertIn("client.jpg", self._client_photo(driver_user, ride).json()["photoUrl"])

    def test_passenger_visible_only_during_assignment(self):
        ride, driver, driver_user, client = self._setup_ride()
        ride.sudo().write({"passenger_name": "Awa", "passenger_phone": "+237690000001"})

        def fetch(user):
            token, _ = _issue_access_token(user)
            return self.url_open(f"/api/v1/rides/{ride.public_id}/passenger", headers={"Authorization": f"Bearer {token}"})

        self.assertEqual(fetch(driver_user).status_code, 404)
        ride.action_accept(by_driver=driver)
        self.assertEqual(fetch(client).status_code, 403)
        self.assertEqual(fetch(driver_user).json(), {"name": "Awa", "phone": "+237690000001"})
        ride.action_cancel(actor_role="client", actor_record=client.partner_id.sudo())
        self.assertEqual(fetch(driver_user).status_code, 404)

    def test_booker_only_during_active_assignment(self):
        ride, driver, user, client = self._setup_ride()
        ride.sudo().write({"passenger_name": "Awa", "passenger_phone": "+237690000001"})
        other, _ = self._driver("+237690001303")

        def fetch(actor):
            token, _ = _issue_access_token(actor)
            return self.url_open(f"/api/v1/rides/{ride.public_id}/passenger?includeBooker=1",
                                 headers={"Authorization": f"Bearer {token}"})

        self.assertEqual(fetch(user).status_code, 404)
        ride.action_accept(by_driver=driver)
        self.assertEqual(fetch(other).status_code, 404)
        self.assertEqual(fetch(client).status_code, 403)
        response = fetch(user)
        self.assertIn("no-store", response.headers["Cache-Control"])
        self.assertEqual(response.json()["bookerPhone"], "+237690001301")
        ride.action_cancel(actor_role="client", actor_record=client.partner_id.sudo())
        self.assertEqual(fetch(user).status_code, 404)

    def test_not_before_the_driver_accepted(self):
        ride, _driver, driver_user, _client = self._setup_ride()

        response = self._client_photo(driver_user, ride)

        self.assertEqual(response.status_code, 200)
        self.assertIsNone(response.json()["photoUrl"])

    def test_no_longer_once_the_ride_is_over(self):
        ride, driver, driver_user, client = self._setup_ride()
        ride.action_accept(by_driver=driver)
        ride.action_cancel(actor_role="client", actor_record=client.partner_id.sudo())

        self.assertIsNone(self._client_photo(driver_user, ride).json()["photoUrl"])

    def test_a_client_without_a_photo_has_none(self):
        ride, driver, driver_user, _client = self._setup_ride(client_photo_key=None)
        ride.action_accept(by_driver=driver)

        self.assertIsNone(self._client_photo(driver_user, ride).json()["photoUrl"])

    def test_another_driver_does_not_see_the_ride(self):
        ride, driver, _driver_user, _client = self._setup_ride()
        ride.action_accept(by_driver=driver)
        other_user, _other = self._driver("+237690001303")

        response = self._client_photo(other_user, ride)

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "RIDE_NOT_FOUND")

    def test_the_client_himself_is_not_the_driver(self):
        ride, driver, _driver_user, client = self._setup_ride()
        ride.action_accept(by_driver=driver)

        response = self._client_photo(client, ride)

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "DRIVER_NOT_IN_PROPOSAL")
