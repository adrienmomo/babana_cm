# Tout ce qui empêche le passage en ligne, d'un coup (1er décembre) : GET /drivers/me/availability
# liste chaque motif -- l'accueil grise la bascule et propose une action par motif -- et le POST
# refuse toujours avec le premier de la même liste (une seule règle, `_online_blockers`).
from __future__ import annotations

import json
import uuid
from datetime import timedelta

from odoo import fields
from odoo.tests.common import HttpCase, tagged

from ..controllers.auth import _issue_access_token


@tagged("post_install", "-at_install")
class TestDriverOnlineBlockers(HttpCase):
    def _approved_driver(self, *, balance=5000, selfie=True, photo="verified"):
        sub = f"sub-blockers-{uuid.uuid4().hex[:8]}"
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name="Chauffeur Motifs", role="driver"
        )
        driver = user._babana_driver()
        for document_type in ("license", "id_card", "profile_photo"):
            vals = {"driver_id": driver.id, "document_type": document_type, "storage_key": f"test/{document_type}.jpg", "verification_status": "verified"}
            if document_type == "license":
                vals["expires_on"] = "2030-01-01"
            self.env["babana.driver.document"].sudo().create(vals)
        moto = self.env["babana.motorcycle"].sudo().create({"license_plate": f"LT-{uuid.uuid4().hex[:4].upper()}-OB"})
        moto.write({"driver_id": driver.id})
        driver.invalidate_recordset()
        driver.sudo().action_approve(new_employee_name="Chauffeur Motifs")
        if photo != "verified":
            # Approuvé avant que la photo ne soit requise (15 novembre) : aucune photo validée.
            driver.sudo().document_ids.filtered(lambda d: d.document_type == "profile_photo").unlink()
        if photo == "pending":
            self.env["babana.driver.document"].sudo().create(
                {"driver_id": driver.id, "document_type": "profile_photo", "storage_key": "test/nouvelle.jpg", "mime_type": "image/jpeg"}
            )
        if balance:
            self.env["babana.driver.wallet.movement"].sudo().create({"driver_id": driver.id, "movement_type": "topup", "amount": balance, "reference": "TEST"})
        if selfie:
            self.env["babana.driver.selfie"].sudo().create({"driver_id": driver.id, "storage_key": "test/selfie.jpg", "mime_type": "image/jpeg", "state": "pending"})
        token, _ = _issue_access_token(user)
        return driver.sudo(), token

    def _get(self, token):
        return self.url_open("/api/v1/drivers/me/availability", headers={"Authorization": f"Bearer {token}"})

    def _go_online(self, token):
        return self.url_open(
            "/api/v1/drivers/me/availability",
            data=json.dumps({"online": True}).encode(),
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        )

    def test_a_driver_in_good_standing_has_no_blocker(self):
        _driver, token = self._approved_driver()
        response = self._get(token)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {"online": False, "blockers": []})

    def test_every_blocker_is_listed_at_once_in_order(self):
        driver, token = self._approved_driver(balance=0, selfie=False)
        driver.motorcycle_id.write({"insurance_expires_on": fields.Date.today() - timedelta(days=1)})

        body = self._get(token).json()

        self.assertEqual(
            [blocker["code"] for blocker in body["blockers"]],
            ["INSURANCE_EXPIRED", "INSUFFICIENT_BALANCE", "SELFIE_REQUIRED"],
        )
        self.assertTrue(all(blocker["message"] for blocker in body["blockers"]))

    def test_going_online_is_refused_with_the_first_listed_blocker(self):
        _driver, token = self._approved_driver(balance=0, selfie=False)
        first = self._get(token).json()["blockers"][0]["code"]

        response = self._go_online(token)

        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], first)

    def test_clearing_the_blockers_lets_the_driver_go_online(self):
        driver, token = self._approved_driver(selfie=False)
        self.assertEqual([b["code"] for b in self._get(token).json()["blockers"]], ["SELFIE_REQUIRED"])

        self.env["babana.driver.selfie"].sudo().create({"driver_id": driver.id, "storage_key": "test/selfie.jpg", "mime_type": "image/jpeg", "state": "pending"})

        self.assertEqual(self._get(token).json()["blockers"], [])
        self.assertEqual(self._go_online(token).status_code, 200)
        self.assertTrue(self._get(token).json()["online"])

    # 13 décembre (maître d'ouvrage) : « Drivers must have a profile photo to access rides » -- le
    # client voit la photo de son chauffeur pendant la course, et seule une photo validée lui est
    # montrée.
    def test_a_driver_without_a_profile_photo_cannot_go_online(self):
        _driver, token = self._approved_driver(photo=None)

        blockers = self._get(token).json()["blockers"]

        self.assertEqual([b["code"] for b in blockers], ["PROFILE_PHOTO_REQUIRED"])
        self.assertIn("photo", blockers[0]["message"])
        response = self._go_online(token)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "PROFILE_PHOTO_REQUIRED")

    def test_a_photo_waiting_for_validation_does_not_open_the_rides_yet(self):
        _driver, token = self._approved_driver(photo="pending")

        blockers = self._get(token).json()["blockers"]

        self.assertEqual([b["code"] for b in blockers], ["PROFILE_PHOTO_REQUIRED"])
        self.assertIn("validation", blockers[0]["message"])
        self.assertEqual(self._go_online(token).status_code, 403)

    def test_a_new_photo_waiting_for_validation_keeps_the_validated_one(self):
        driver, token = self._approved_driver()
        self.env["babana.driver.document"].sudo().create(
            {"driver_id": driver.id, "document_type": "profile_photo", "storage_key": "test/nouvelle.jpg", "mime_type": "image/jpeg"}
        )

        self.assertEqual(self._get(token).json()["blockers"], [])
        self.assertEqual(self._go_online(token).status_code, 200)

    def test_the_photo_is_listed_with_the_other_documents_before_the_balance(self):
        driver, token = self._approved_driver(balance=0, selfie=False, photo=None)

        codes = [b["code"] for b in self._get(token).json()["blockers"]]

        self.assertEqual(codes, ["PROFILE_PHOTO_REQUIRED", "INSUFFICIENT_BALANCE", "SELFIE_REQUIRED"])

    def test_an_online_driver_without_a_photo_is_taken_offline_by_the_compliance_task(self):
        driver, _token = self._approved_driver(photo=None)
        driver.write({"is_online": True})

        driver.env["babana.driver"]._cron_enforce_compliance()

        self.assertFalse(driver.is_online)

    def test_requires_authentication(self):
        response = self.url_open("/api/v1/drivers/me/availability")
        self.assertEqual(response.status_code, 401)
