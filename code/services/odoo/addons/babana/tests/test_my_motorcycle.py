# « Ma moto » dans Babana Pro (MY-BIKE, BIKE-REPORT, 20 décembre) : la moto affectée au chauffeur,
# l'état de son assurance décidé par le serveur, et les problèmes qu'il y signale.
from __future__ import annotations

import json
from datetime import timedelta

from odoo import fields
from odoo.tests.common import HttpCase, tagged


@tagged("post_install", "-at_install")
class TestMyMotorcycle(HttpCase):
    def setUp(self):
        super().setUp()
        self.env["ir.config_parameter"].sudo().set_param("babana.expiry_alert_window_days", "15")

    def _token(self, user):
        from ..controllers.auth import _issue_access_token

        token, _ = _issue_access_token(user)
        return token

    def _driver(self, phone):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="driver")
        driver = user._babana_driver()
        employee = self.env["hr.employee"].sudo().create({"name": "Chauffeur Moto"})
        driver.sudo().write({"employee_id": employee.id, "state": "approved"})
        return user, driver

    def _bike(self, driver, plate, **values):
        bike = self.env["babana.motorcycle"].sudo().create({"license_plate": plate, **values})
        bike.write({"driver_id": driver.id})
        return bike

    def _get(self, token):
        return self.url_open("/api/v1/drivers/me/motorcycle", headers={"Authorization": f"Bearer {token}"})

    def _report(self, token, body):
        return self.url_open(
            "/api/v1/drivers/me/motorcycle/reports",
            data=json.dumps(body).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )

    def test_the_driver_reads_his_motorcycle(self):
        user, driver = self._driver("+237690004101")
        today = fields.Date.today()
        self._bike(
            driver, "LT 4101 AC", brand="Haojue", model="HJ125-8", year=2024, insurer="Activa",
            insurance_expires_on=today + timedelta(days=120),
        )

        body = self._get(self._token(user)).json()

        self.assertEqual(body["motorcycle"]["licensePlate"], "LT 4101 AC")
        self.assertEqual(body["motorcycle"]["brand"], "Haojue")
        self.assertEqual(body["motorcycle"]["year"], 2024)
        self.assertEqual(body["motorcycle"]["state"], "assigned")
        self.assertEqual(body["motorcycle"]["vehicleClass"], "standard")
        self.assertEqual(body["motorcycle"]["insuranceStatus"], "valid")
        self.assertEqual(body["reports"], [])

    def test_the_insurance_status_follows_the_back_office_alert_window(self):
        user, driver = self._driver("+237690004102")
        bike = self._bike(driver, "LT 4102 AC")
        today = fields.Date.today()
        token = self._token(user)
        for expires_on, status in [
            (False, "unknown"),
            (today + timedelta(days=16), "valid"),
            (today + timedelta(days=15), "expiring"),
            (today, "expiring"),
            (today - timedelta(days=1), "expired"),
        ]:
            bike.write({"insurance_expires_on": expires_on})
            self.assertEqual(self._get(token).json()["motorcycle"]["insuranceStatus"], status, expires_on)

    def test_without_a_motorcycle_the_answer_says_so(self):
        user, _driver = self._driver("+237690004103")
        response = self._get(self._token(user))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"motorcycle": None, "reports": []})

    def test_a_problem_report_reaches_the_fleet_and_the_motorcycle_state_does_not_change(self):
        user, driver = self._driver("+237690004104")
        bike = self._bike(driver, "LT 4104 AC")
        token = self._token(user)

        response = self._report(token, {"kind": "breakdown", "note": "  Le moteur cale.  ", "cannotRide": True})

        self.assertEqual(response.status_code, 201, response.text)
        report = self.env["babana.motorcycle.report"].sudo().browse(response.json()["report"]["id"])
        self.assertEqual(report.motorcycle_id, bike)
        self.assertEqual(report.driver_id, driver)
        self.assertEqual(report.note, "Le moteur cale.")
        self.assertTrue(report.cannot_ride)
        self.assertEqual(report.status, "open")
        self.assertEqual(bike.state, "assigned")
        self.assertIn("Panne", bike.message_ids[0].body)
        reports = self._get(token).json()["reports"]
        self.assertEqual([(r["kind"], r["status"], r["cannotRide"]) for r in reports], [("breakdown", "open", True)])

    def test_reports_of_a_former_motorcycle_are_not_listed(self):
        user, driver = self._driver("+237690004105")
        first = self._bike(driver, "LT 4105 AC")
        token = self._token(user)
        self._report(token, {"kind": "flat_tyre", "cannotRide": False})
        first.write({"driver_id": False})
        self._bike(driver, "LT 4106 AC")
        self.assertEqual(self._get(token).json()["reports"], [])

    def test_without_a_motorcycle_nothing_can_be_reported(self):
        user, _driver = self._driver("+237690004107")
        response = self._report(self._token(user), {"kind": "accident", "cannotRide": True})
        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"]["code"], "NO_MOTORCYCLE_ASSIGNED")

    def test_an_unknown_kind_is_refused(self):
        user, driver = self._driver("+237690004108")
        self._bike(driver, "LT 4108 AC")
        response = self._report(self._token(user), {"kind": "vol", "cannotRide": False})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(self.env["babana.motorcycle.report"].sudo().search([("driver_id", "=", driver.id)]))

    def test_the_fleet_manager_takes_charge_then_resolves(self):
        _user, driver = self._driver("+237690004109")
        self._bike(driver, "LT 4109 AC")
        report = self.env["babana.motorcycle.report"]._babana_report(driver=driver, kind="other")
        report.action_take_charge()
        self.assertEqual(report.status, "in_progress")
        self.assertTrue(report.handled_by_id)
        report.action_resolve()
        self.assertEqual(report.status, "resolved")

    def test_a_client_has_no_motorcycle(self):
        client = self.env["res.users"].sudo()._babana_find_or_create_from_phone(phone="+237690004110", role="client")
        self.assertEqual(self._get(self._token(client)).status_code, 401)
