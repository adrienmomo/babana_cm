# Courses d'une période du graphique d'activité (« Ma caisse », 29 novembre) : affichées sous le
# graphique, à la place de l'ancien « Solde à remettre ». Mêmes bornes locales que l'activité (D45).
from __future__ import annotations

import uuid
from datetime import date

from odoo.tests.common import HttpCase, tagged

from ..controllers.auth import _issue_access_token


@tagged("post_install", "-at_install")
class TestDriverActivityRides(HttpCase):
    def setUp(self):
        super().setUp()
        sub = f"sub-activity-{uuid.uuid4().hex[:8]}"
        self.user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name="Chauffeur activité", role="driver"
        )
        self.user.sudo().write({"tz": "Africa/Douala"})
        self.driver = self.user._babana_driver().sudo()
        employee = self.env["hr.employee"].sudo().create({"name": "Chauffeur activité"})
        self.driver.write({"employee_id": employee.id, "state": "approved"})
        self.token, _ = _issue_access_token(self.user)
        self.client = self.env["res.partner"].sudo().create({"name": "Client activité"})

    def _settled(self, settled_at, amount, label="Akwa"):
        ride = (
            self.env["babana.ride"].sudo()
            .with_context(babana_allow_state_write=True)
            .create(
                {
                    "client_id": self.client.id,
                    "driver_id": self.driver.id,
                    "state": "settled",
                    "final_amount": amount,
                    "dropoff_label": label,
                    "pickup_latitude": 4.05,
                    "pickup_longitude": 9.70,
                    "dropoff_latitude": 4.06,
                    "dropoff_longitude": 9.77,
                }
            )
        )
        ride.flush_recordset()
        self.env.cr.execute("UPDATE babana_ride SET settled_at = %s WHERE id = %s", (settled_at, ride.id))
        ride.invalidate_recordset(["settled_at"])
        return ride

    def _rides(self, view, start):
        return self.driver.with_user(self.user)._babana_activity_rides(view, start)

    def test_a_day_lists_its_rides_newest_first_in_local_time(self):
        # Douala = UTC+1 : 23 h 30 UTC le 23 août est déjà le 24 en local.
        early = self._settled("2026-08-23 23:30:00", 700, "Bonapriso")
        late = self._settled("2026-08-24 15:00:00", 1200, "Deïdo")
        self._settled("2026-08-24 23:30:00", 900)  # le 25 en local
        result = self._rides("day", date(2026, 8, 24))
        self.assertEqual([r["id"] for r in result["rides"]], [late.public_id, early.public_id])
        self.assertEqual([r["amount"] for r in result["rides"]], [1200, 700])
        self.assertEqual(result["rides"][0]["dropoffLabel"], "Deïdo")
        self.assertFalse(result["truncated"])

    def test_a_week_and_a_month_cover_their_whole_period(self):
        self._settled("2026-08-24 10:00:00", 500)  # lundi
        self._settled("2026-08-30 10:00:00", 500)  # dimanche
        self._settled("2026-08-31 10:00:00", 500)  # lundi suivant, encore en août
        self._settled("2026-09-01 10:00:00", 500)
        self.assertEqual(len(self._rides("week", date(2026, 8, 24))["rides"]), 2)
        self.assertEqual(len(self._rides("month", date(2026, 8, 1))["rides"]), 3)
        self.assertEqual(len(self._rides("month", date(2026, 12, 1))["rides"]), 0)

    def test_the_list_matches_the_bar_of_the_activity(self):
        self._settled("2026-08-24 10:00:00", 500)
        self._settled("2026-08-24 11:00:00", 800)
        rides = self._rides("day", date(2026, 8, 24))["rides"]
        self.assertEqual(sum(r["amount"] for r in rides), 1300)

    def test_endpoint_validates_its_parameters(self):
        headers = {"Authorization": f"Bearer {self.token}"}
        self.assertEqual(self.url_open("/api/v1/drivers/me/activity/rides?view=year&start=2026-08-24", headers=headers).status_code, 400)
        self.assertEqual(self.url_open("/api/v1/drivers/me/activity/rides?view=day&start=hier", headers=headers).status_code, 400)
        self.assertEqual(self.url_open("/api/v1/drivers/me/activity/rides?view=day&start=2026-08-24").status_code, 401)

    def test_endpoint_returns_the_rides_of_the_period(self):
        ride = self._settled("2026-08-24 10:00:00", 600)
        response = self.url_open(
            "/api/v1/drivers/me/activity/rides?view=day&start=2026-08-24",
            headers={"Authorization": f"Bearer {self.token}"},
        )
        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["rides"][0]["id"], ride.public_id)
        self.assertEqual(body["rides"][0]["amount"], 600)
        self.assertTrue(body["rides"][0]["settledAt"].startswith("2026-08-24T10:00:00"))
