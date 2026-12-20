# « Signaler un problème » sur une course (RIDE-REPORT, 20 décembre), depuis « Mes courses ».
from __future__ import annotations

import json

from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestRideReport(HttpCase):
    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _post(self, user, ride, body):
        return self.url_open(
            f"/api/v1/rides/{ride.public_id}/reports",
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {self._token(user)}", "Content-Type": "application/json"},
        )

    def setUp(self):
        super().setUp()
        Users = self.env["res.users"].sudo()
        self.client_user = Users._babana_find_or_create_from_phone(phone="+237690006101", role="client")
        self.driver_user = Users._babana_find_or_create_from_phone(phone="+237690006102", role="driver")
        self.other_user = Users._babana_find_or_create_from_phone(phone="+237690006103", role="client")
        driver = self.driver_user._babana_driver()
        employee = self.env["hr.employee"].sudo().create({"name": "Chauffeur Signalement"})
        driver.sudo().write({"employee_id": employee.id, "state": "approved"})
        self.ride = self.env["babana.ride"].sudo().action_request(
            {
                "client_id": self.client_user.partner_id.id,
                "pickup_latitude": 4.05,
                "pickup_longitude": 9.70,
                "dropoff_latitude": 4.06,
                "dropoff_longitude": 9.77,
            }
        )
        self.ride.action_propose(by_partner=self.client_user.partner_id, driver=driver)

    def test_the_client_reports_a_lost_item_and_the_ride_is_untouched(self):
        state = self.ride.state
        response = self._post(self.client_user, self.ride, {"kind": "lost_item", "note": "  Un sac noir sous le siège  "})
        self.assertEqual(response.status_code, 201, response.text)
        report = self.env["babana.ride.report"].sudo().browse(response.json()["report"]["id"])
        self.assertEqual(report.ride_id, self.ride)
        self.assertEqual(report.reporter_role, "client")
        self.assertEqual(report.reporter_id, self.client_user)
        self.assertEqual(report.note, "Un sac noir sous le siège")
        self.assertEqual(report.status, "open")
        self.assertEqual(self.ride.state, state)
        self.assertEqual(self.ride.report_ids, report)

    def test_the_driver_reports_with_his_own_kinds(self):
        self.assertEqual(self._post(self.driver_user, self.ride, {"kind": "payment"}).status_code, 201)
        self.assertEqual(self._post(self.driver_user, self.ride, {"kind": "found_item"}).status_code, 201)
        refused = self._post(self.driver_user, self.ride, {"kind": "driver_behaviour"})
        self.assertEqual(refused.status_code, 400)

    def test_no_helmet_is_a_client_kind_reported_once_per_ride(self):
        # HELMET (20 décembre) : le « non » du départ de course, une seule fois même renvoyé.
        first = self._post(self.client_user, self.ride, {"kind": "no_helmet"})
        again = self._post(self.client_user, self.ride, {"kind": "no_helmet"})
        self.assertEqual((first.status_code, again.status_code), (201, 201))
        self.assertEqual(first.json()["report"]["id"], again.json()["report"]["id"])
        self.assertEqual(self.env["babana.ride.report"].search_count([("ride_id", "=", self.ride.id), ("kind", "=", "no_helmet")]), 1)
        self.assertEqual(self._post(self.driver_user, self.ride, {"kind": "no_helmet"}).status_code, 400)

    def test_a_client_cannot_use_driver_kinds(self):
        self.assertEqual(self._post(self.client_user, self.ride, {"kind": "payment"}).status_code, 400)

    def test_someone_else_s_ride_does_not_exist(self):
        response = self._post(self.other_user, self.ride, {"kind": "lost_item"})
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "RIDE_NOT_FOUND")
        self.assertFalse(self.ride.report_ids)

    def test_the_agency_takes_charge_then_resolves(self):
        report = self.env["babana.ride.report"]._babana_report(ride=self.ride, user=self.client_user, role="client", kind="price")
        report.action_take_charge()
        self.assertEqual(report.status, "in_progress")
        report.action_resolve()
        self.assertEqual(report.status, "resolved")
