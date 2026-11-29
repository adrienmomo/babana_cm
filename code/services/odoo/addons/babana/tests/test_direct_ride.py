# Course directe (27 novembre, amoa/questions/COURSE-DIRECTE-2026-11-27.md) : le chauffeur
# enregistre un client rencontré dans la rue. Ici : la transition (aucun -> assigned), le déroulé
# qui suit, le plafond quotidien de points, la note refusée, et les deux endpoints -- estimation
# sans prise en charge, création qui engage le chauffeur côté temps réel ou ne crée rien.
#
# Le service temps réel est remplacé par des doubles : le script `engage-direct` lui-même est
# prouvé contre un vrai Redis (services/realtime/test/direct-engage.test.ts).
from __future__ import annotations

import json
from datetime import timedelta
from unittest.mock import patch

from odoo import fields
from odoo.exceptions import UserError
from odoo.tests.common import HttpCase, TransactionCase, tagged

from ..controllers.auth import _issue_access_token
from ..models.babana_rating import RatingNotAllowed
from ..services import priority, realtime_client

# Akwa -> Bonapriso, mêmes points que test_quote_controller.py (fixtures/douala.json de mock-maps).
_ORIGIN = {"latitude": 4.0483, "longitude": 9.6934}
_DESTINATION = {"latitude": 4.0270, "longitude": 9.7040}


class _DirectFixtures:
    def _patch(self, name, **kwargs):
        patcher = patch.object(realtime_client, name, **kwargs)
        mock = patcher.start()
        self.addCleanup(patcher.stop)
        return mock

    def _eligible_driver(self, driver):
        """Tout ce que le passage en ligne exige (test_driver_availability.py)."""
        n = self.env["babana.motorcycle"].search_count([]) + 1
        for document_type in ("license", "id_card", "profile_photo"):
            vals = {
                "driver_id": driver.id,
                "document_type": document_type,
                "storage_key": f"test/{document_type}.jpg",
                "verification_status": "verified",
            }
            if document_type == "license":
                vals["expires_on"] = "2030-01-01"
            self.env["babana.driver.document"].create(vals)
        self.env["babana.motorcycle"].create({"license_plate": f"LT-DR{n:04d}-BC"}).write({"driver_id": driver.id})
        driver.invalidate_recordset()
        driver.action_approve(new_employee_name=f"Chauffeur direct {n}")
        self.env["babana.driver.selfie"].create({"driver_id": driver.id, "storage_key": "test/selfie.jpg", "state": "approved"})
        self.env["babana.driver.wallet.movement"].sudo().create(
            {"driver_id": driver.id, "movement_type": "topup", "amount": 5000, "reference": "TEST"}
        )
        return driver

    def _walk_in(self, name="Paul"):
        return self.env["res.partner"].create({"name": name, "babana_direct_client": True})

    def _direct_ride(self, driver, client=None):
        return self.env["babana.ride"].sudo().action_create_direct(
            {
                "client_id": (client or self._walk_in()).id,
                "pickup_latitude": 4.05,
                "pickup_longitude": 9.70,
                "dropoff_latitude": 4.06,
                "dropoff_longitude": 9.77,
                "estimated_amount": 1200,
            },
            driver=driver,
        )


@tagged("post_install", "-at_install")
class TestDirectRideTransition(_DirectFixtures, TransactionCase):
    def setUp(self):
        super().setUp()
        self.started = self._patch("notify_ride_started")
        self._patch("notify_ride_completed")
        self._patch("notify_ride_cancelled")
        self._patch("notify_driver_unavailable")
        self._patch("notify_driver_forced_offline")
        employee = self.env["hr.employee"].create({"name": "Chauffeur"})
        self.driver = self.env["babana.driver"].create({"employee_id": employee.id, "state": "approved"})

    def test_a_direct_ride_is_born_assigned_to_its_driver_already_on_the_spot(self):
        ride = self._direct_ride(self.driver)
        self.assertEqual(
            (ride.state, ride.origin, ride.driver_id, bool(ride.arrived_at)),
            ("assigned", "direct", self.driver, True),
        )
        self.assertEqual(ride.requested_at, ride.assigned_at)

    def test_creation_is_one_journalized_business_event(self):
        ride = self._direct_ride(self.driver)
        events = self.env["babana.audit.log"].sudo().search(
            [("model_name", "=", "babana.ride"), ("res_id", "=", ride.id)]
        ).mapped("event")
        self.assertEqual(events, ["ride.direct_creation"])

    def test_an_unapproved_driver_cannot_create_one(self):
        self.driver.state = "suspended"
        with self.assertRaises(UserError):
            self._direct_ride(self.driver)

    def test_a_driver_with_an_active_ride_cannot_take_a_second(self):
        self._direct_ride(self.driver)
        with self.assertRaisesRegex(UserError, "DRIVER_ALREADY_TAKEN"):
            self._direct_ride(self.driver)

    def test_creating_in_assigned_outside_the_transition_stays_forbidden(self):
        with self.assertRaises(UserError):
            self.env["babana.ride"].create(
                {
                    "client_id": self._walk_in().id,
                    "driver_id": self.driver.id,
                    "pickup_latitude": 4.05,
                    "pickup_longitude": 9.70,
                    "dropoff_latitude": 4.06,
                    "dropoff_longitude": 9.77,
                    "state": "assigned",
                }
            )

    def test_starting_a_direct_ride_starts_the_trip_measurement_without_a_client(self):
        ride = self._direct_ride(self.driver)
        ride.action_start(by_driver=self.driver)
        self.assertEqual(ride.state, "in_progress")
        self.started.assert_called_once()
        kwargs = self.started.call_args.kwargs
        self.assertIsNone(kwargs["client_user_public_id"])
        self.assertEqual(kwargs["driver_public_id"], self.driver.public_id)

    def test_the_rest_of_the_flow_is_the_ordinary_one(self):
        ride = self._direct_ride(self.driver)
        ride.action_start(by_driver=self.driver)
        ride.action_complete(by_driver=self.driver, final_amount=1200)
        ride.action_settle(by_driver=self.driver, amount_collected=1200)
        self.assertEqual(ride.state, "settled")

    def test_the_driver_can_cancel_with_a_reason_and_loses_no_point(self):
        before = self.driver.ride_points
        ride = self._direct_ride(self.driver)
        ride.action_cancel(actor_role="driver", actor_record=self.driver, reason="Le client a changé d'avis")
        self.assertEqual(ride.state, "cancelled")
        self.assertEqual(self.driver.ride_points, before)

    def test_the_driver_cannot_cancel_without_a_reason(self):
        ride = self._direct_ride(self.driver)
        with self.assertRaises(UserError):
            ride.action_cancel(actor_role="driver", actor_record=self.driver, reason=None)

    def test_the_client_of_a_direct_ride_cannot_be_rated(self):
        ride = self._direct_ride(self.driver)
        ride.action_start(by_driver=self.driver)
        ride.action_complete(by_driver=self.driver, final_amount=1200)
        with self.assertRaises(RatingNotAllowed):
            self.env["babana.client.rating"]._rate_client(ride, self.driver, 5)

    def test_the_driver_sees_the_name_he_typed_and_no_phone(self):
        details = self._direct_ride(self.driver, self._walk_in("Mama Rose"))._babana_driver_ride_details()
        self.assertEqual((details["directClientName"], details["clientPhoneNumber"]), ("Mama Rose", None))

    def test_an_app_ride_never_reveals_the_client_name(self):
        client = self.env["res.partner"].create({"name": "Cliente de l'app"})
        ride = self.env["babana.ride"].action_request(
            {"client_id": client.id, "pickup_latitude": 4.05, "pickup_longitude": 9.70,
             "dropoff_latitude": 4.06, "dropoff_longitude": 9.77}
        )
        self.assertIsNone(ride._babana_driver_ride_details()["directClientName"])


@tagged("post_install", "-at_install")
class TestDirectRidePoints(_DirectFixtures, TransactionCase):
    def setUp(self):
        super().setUp()
        for name in ("notify_ride_started", "notify_ride_completed", "notify_driver_unavailable",
                     "notify_driver_forced_offline"):
            self._patch(name)
        employee = self.env["hr.employee"].create({"name": "Chauffeur"})
        self.driver = self.env["babana.driver"].create(
            {"employee_id": employee.id, "state": "approved", "ride_points": 50}
        )

    def _complete(self, ride):
        ride.action_start(by_driver=self.driver)
        ride.action_complete(by_driver=self.driver, final_amount=1200)
        return ride

    def _complete_direct(self):
        return self._complete(self._direct_ride(self.driver))

    def test_the_daily_cap_defaults_to_20(self):
        self.env["ir.config_parameter"].sudo().set_param(priority.DIRECT_DAILY_POINTS_CAP_PARAM, False)
        self.assertEqual(priority.direct_daily_points_cap(self.env), 20)

    def test_a_completed_direct_ride_earns_points_like_any_ride(self):
        self._complete_direct()
        self.assertEqual(self.driver.ride_points, 51)

    def test_direct_rides_stop_earning_once_the_daily_cap_is_reached(self):
        self.env["ir.config_parameter"].sudo().set_param(priority.DIRECT_DAILY_POINTS_CAP_PARAM, "2")
        for _ in range(3):
            self._complete_direct()
        self.assertEqual(self.driver.ride_points, 52)
        movements = self.env["babana.driver.priority.movement"].search([("driver_id", "=", self.driver.id)])
        self.assertEqual(len(movements), 2, "une course au-delà du plafond n'écrit aucune ligne")

    def test_the_cap_counts_points_not_rides(self):
        params = self.env["ir.config_parameter"].sudo()
        params.set_param(priority.COMPLETION_REWARD_PARAM, "3")
        params.set_param(priority.DIRECT_DAILY_POINTS_CAP_PARAM, "4")
        self._complete_direct()
        self._complete_direct()
        self.assertEqual(self.driver.ride_points, 54, "3, puis le seul point restant sous le plafond")

    def test_a_zero_cap_means_no_points_from_direct_rides(self):
        self.env["ir.config_parameter"].sudo().set_param(priority.DIRECT_DAILY_POINTS_CAP_PARAM, "0")
        self._complete_direct()
        self.assertEqual(self.driver.ride_points, 50)

    def test_app_rides_are_never_capped(self):
        self.env["ir.config_parameter"].sudo().set_param(priority.DIRECT_DAILY_POINTS_CAP_PARAM, "0")
        client = self.env["res.partner"].create({"name": "Cliente"})
        ride = self.env["babana.ride"].with_context(babana_allow_state_write=True).create(
            {"client_id": client.id, "driver_id": self.driver.id, "state": "assigned",
             "pickup_latitude": 4.05, "pickup_longitude": 9.70, "dropoff_latitude": 4.06, "dropoff_longitude": 9.77}
        )
        self._complete(ride)
        self.assertEqual(self.driver.ride_points, 51)

    def test_yesterdays_direct_points_do_not_count_against_today(self):
        self.env["ir.config_parameter"].sudo().set_param(priority.DIRECT_DAILY_POINTS_CAP_PARAM, "1")
        self._complete_direct()
        self.env["babana.driver.priority.movement"].search([("driver_id", "=", self.driver.id)]).write(
            {"occurred_at": fields.Datetime.now() - timedelta(days=1)}
        )
        self._complete_direct()
        self.assertEqual(self.driver.ride_points, 52)

    def test_the_cap_is_a_setting(self):
        settings = self.env["res.config.settings"].create({"babana_priority_direct_daily_points_cap": 7})
        settings.execute()
        self.assertEqual(priority.direct_daily_points_cap(self.env), 7)


@tagged("post_install", "-at_install")
class TestDirectRideEndpoints(_DirectFixtures, HttpCase):
    @classmethod
    def _request_handler(cls, s, r, **kw):
        if "mock-maps" in r.url:
            from odoo.tests.common import _super_send

            return _super_send(s, r, **kw)
        return super()._request_handler(s, r, **kw)

    def setUp(self):
        super().setUp()
        self.engage = self._patch("engage_direct", return_value=True)
        self.release = self._patch("release_reservation")
        self._patch("notify_driver_available")
        self.nearby = self._patch("fetch_nearby_drivers", return_value=[])

    def _driver_user(self, sub):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name="Chauffeur", role="driver"
        )
        driver = self._eligible_driver(user._babana_driver())
        token, _ = _issue_access_token(user)
        return driver, token

    def _post(self, path, token, body):
        return self.url_open(
            path,
            data=json.dumps(body).encode(),
            headers={"Content-Type": "application/json", "Authorization": f"Bearer {token}"},
        )

    def _quote(self, token, **body):
        return self._post(
            "/api/v1/drivers/me/direct/quote", token, {"origin": _ORIGIN, "destination": _DESTINATION, **body}
        )

    def _book(self, token, quote_id, **body):
        return self._post("/api/v1/drivers/me/direct/rides", token, {"quoteId": quote_id, "clientName": "Paul", **body})

    def _rides_of(self, driver):
        return self.env["babana.ride"].sudo().search([("driver_id", "=", driver.id)])

    # --- Estimation ------------------------------------------------------------------------------

    def test_the_direct_quote_has_no_pickup_fee(self):
        _driver, token = self._driver_user("sub-direct-quote")
        response = self._quote(token)
        self.assertEqual(response.status_code, 200, response.text)
        body = response.json()
        self.assertEqual((body["approachDistanceMeters"], body["breakdown"]["approachFare"]), (0, 0))
        self.nearby.assert_not_called()
        self.assertTrue(self.env["babana.quote"].sudo().search([("public_id", "=", body["quoteId"])]).direct)

    def test_a_client_cannot_ask_for_a_direct_quote(self):
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub="sub-direct-client", email="direct-client@example.invalid", name="Cliente", role="client"
        )
        token, _ = _issue_access_token(user)
        self.assertEqual(self._quote(token).status_code, 401)

    def test_stops_are_priced_at_booking(self):
        _driver, token = self._driver_user("sub-direct-stops")
        plain = self._quote(token).json()
        with_stop = self._quote(token, stops=[{"latitude": 4.0400, "longitude": 9.7000}]).json()
        self.assertEqual(with_stop["stopCount"], 1)
        self.assertGreater(with_stop["amount"], plain["amount"])

    # --- Création ---------------------------------------------------------------------------------

    def test_booking_creates_an_assigned_ride_for_the_driver_and_a_walk_in_client(self):
        driver, token = self._driver_user("sub-direct-book")
        quote = self._quote(token).json()

        response = self._book(token, quote["quoteId"], clientName="  Mama Rose  ", dropoffLabel="Bonapriso")

        self.assertEqual(response.status_code, 201, response.text)
        body = response.json()
        self.assertEqual((body["state"], body["clientName"], body["amount"]), ("assigned", "Mama Rose", quote["amount"]))
        self.assertTrue(body["arrivedAt"].endswith("Z"))
        ride = self._rides_of(driver)
        self.assertEqual((ride.public_id, ride.origin, ride.dropoff_label), (body["id"], "direct", "Bonapriso"))
        self.assertTrue(ride.client_id.babana_direct_client)
        self.assertFalse(ride.client_id.user_ids)
        self.assertEqual(self.engage.call_args.kwargs["driver_public_id"], driver.public_id)

    def test_booking_puts_an_offline_driver_online(self):
        driver, token = self._driver_user("sub-direct-online")
        self.assertFalse(driver.is_online)
        self._book(token, self._quote(token).json()["quoteId"])
        driver.invalidate_recordset()
        self.assertTrue(driver.is_online)

    def test_the_name_is_required(self):
        driver, token = self._driver_user("sub-direct-noname")
        quote_id = self._quote(token).json()["quoteId"]
        for name in (None, "", "   ", "x" * 61):
            response = self._book(token, quote_id, clientName=name)
            self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR", name)
        self.assertFalse(self._rides_of(driver))
        self.engage.assert_not_called()

    def test_an_ineligible_driver_is_refused_with_the_go_online_reason(self):
        driver, token = self._driver_user("sub-direct-selfie")
        quote_id = self._quote(token).json()["quoteId"]
        self.env["babana.driver.selfie"].sudo().search([("driver_id", "=", driver.id)]).unlink()
        response = self._book(token, quote_id)
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (403, "SELFIE_REQUIRED"))
        self.assertFalse(self._rides_of(driver))

    def test_an_exhausted_balance_blocks_a_direct_ride(self):
        driver, token = self._driver_user("sub-direct-balance")
        quote_id = self._quote(token).json()["quoteId"]
        with patch.object(type(driver), "_check_online_eligibility", return_value=("INSUFFICIENT_BALANCE", "solde")):
            response = self._book(token, quote_id)
        self.assertEqual(response.json()["error"]["code"], "INSUFFICIENT_BALANCE")
        self.assertFalse(self._rides_of(driver))

    def test_a_pending_proposal_refuses_the_booking_and_leaves_no_ride(self):
        driver, token = self._driver_user("sub-direct-taken")
        self.engage.return_value = False
        walk_ins = self.env["res.partner"].sudo().search_count([("babana_direct_client", "=", True)])
        response = self._book(token, self._quote(token).json()["quoteId"])
        self.assertEqual((response.status_code, response.json()["error"]["code"]), (409, "DRIVER_HAS_ACTIVE_RIDE"))
        self.assertFalse(self._rides_of(driver))
        # Le client saisi est défait avec la course -- compté avant/après : la base de développement
        # porte de vrais clients directs (vu au premier `make test` après une vérification sur émulateur).
        self.assertEqual(self.env["res.partner"].sudo().search_count([("babana_direct_client", "=", True)]), walk_ins)

    def test_an_unreachable_realtime_service_leaves_no_ride(self):
        driver, token = self._driver_user("sub-direct-down")
        self.engage.side_effect = realtime_client.RealtimeUnavailable("panne simulée")
        response = self._book(token, self._quote(token).json()["quoteId"])
        self.assertEqual(response.status_code, 500)
        self.assertFalse(self._rides_of(driver))

    def test_a_driver_already_in_a_ride_is_refused(self):
        driver, token = self._driver_user("sub-direct-busy")
        self._book(token, self._quote(token).json()["quoteId"])
        response = self._book(token, self._quote(token).json()["quoteId"])
        self.assertEqual(response.json()["error"]["code"], "DRIVER_HAS_ACTIVE_RIDE")
        self.assertEqual(len(self._rides_of(driver)), 1)

    def test_a_failure_after_the_engagement_releases_the_driver(self):
        driver, token = self._driver_user("sub-direct-release")
        quote_id = self._quote(token).json()["quoteId"]
        with patch.object(type(driver), "_babana_release_compliance_hold", side_effect=RuntimeError("panne")):
            response = self._book(token, quote_id)
        self.assertEqual(response.status_code, 500)
        self.release.assert_called_once_with(driver_public_id=driver.public_id)

    def test_an_app_quote_cannot_book_a_direct_ride_nor_the_reverse(self):
        driver, token = self._driver_user("sub-direct-mixed")
        app_quote = self._post("/api/v1/quote", token, {"origin": _ORIGIN, "destination": _DESTINATION}).json()
        self.assertEqual(self._book(token, app_quote["quoteId"]).json()["error"]["code"], "QUOTE_NOT_FOUND")
        direct_quote = self._quote(token).json()
        response = self._post("/api/v1/rides", token, {"quoteId": direct_quote["quoteId"]})
        self.assertEqual(response.json()["error"]["code"], "QUOTE_NOT_FOUND")

    def test_an_expired_quote_is_refused(self):
        driver, token = self._driver_user("sub-direct-expired")
        quote_id = self._quote(token).json()["quoteId"]
        self.env["babana.quote"].sudo().search([("public_id", "=", quote_id)]).write(
            {"expires_at": fields.Datetime.now() - timedelta(seconds=1)}
        )
        self.assertEqual(self._book(token, quote_id).json()["error"]["code"], "QUOTE_EXPIRED")

    def test_the_history_never_offers_to_rate_a_direct_client(self):
        driver, token = self._driver_user("sub-direct-history")
        body = self._book(token, self._quote(token).json()["quoteId"]).json()
        self.env["babana.ride"].sudo().search([("public_id", "=", body["id"])]).with_context(
            babana_allow_state_write=True
        ).write({"state": "completed", "final_amount": body["amount"]})
        history = self.url_open("/api/v1/drivers/me/rides", headers={"Authorization": f"Bearer {token}"}).json()
        [entry] = [ride for ride in history["rides"] if ride["id"] == body["id"]]
        self.assertFalse(entry["clientRatingAllowed"])
