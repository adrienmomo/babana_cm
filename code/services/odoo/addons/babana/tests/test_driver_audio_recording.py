# Enregistrements audio du centre de sécurité (28 novembre) : reçus, rattachés au chauffeur et à
# sa course, idempotents par `clientId`, refusés quand le fichier n'est pas un audio MPEG-4.
from __future__ import annotations

import uuid

from odoo.exceptions import UserError
from odoo.tests.common import HttpCase, tagged

from ..controllers.auth import _issue_access_token
from ..models.babana_driver_audio_recording import MAX_BYTES_PARAM
from ..services import storage

# En-tête d'un fichier .m4a (boîte `ftyp`, marque M4A), suivi d'octets quelconques.
_AN_M4A = b"\x00\x00\x00\x1cftypM4A \x00\x00\x00\x00M4A isommp42" + b"\x00" * 64
_A_JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64


@tagged("post_install", "-at_install")
class TestDriverAudioRecording(HttpCase):
    def setUp(self):
        super().setUp()
        self.Recording = self.env["babana.driver.audio.recording"].sudo()
        self.driver, self.token = self._driver()

    def _driver(self, name="Serge Kamga"):
        sub = f"sub-audio-{uuid.uuid4().hex[:8]}"
        user = self.env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=sub, email=f"{sub}@example.invalid", name=name, role="driver"
        )
        driver = user._babana_driver().sudo()
        employee = self.env["hr.employee"].sudo().create({"name": name})
        driver.write({"employee_id": employee.id, "state": "approved"})
        token, _ = _issue_access_token(user)
        return driver, token

    def _ride_of(self, driver):
        client = self.env["res.users"].sudo()._babana_find_or_create_from_phone(
            phone="+2376%08d" % (uuid.uuid4().int % 10**8), role="client"
        )
        ride = self.env["babana.ride"].sudo().action_request(
            {"client_id": client.partner_id.id, "pickup_latitude": 4.05, "pickup_longitude": 9.70, "dropoff_latitude": 4.06, "dropoff_longitude": 9.77}
        )
        ride.action_propose(by_partner=client.partner_id, driver=driver)
        ride.action_accept(by_driver=driver)
        return ride

    def _upload(self, *, token=None, data=_AN_M4A, content_type="audio/mp4", client_id=None, ride_id=None,
                recorded_at="2026-11-28T10:00:00Z", duration="42"):
        fields = {"contentType": content_type, "clientId": client_id or uuid.uuid4().hex, "recordedAt": recorded_at, "durationSeconds": duration}
        if ride_id:
            fields["rideId"] = ride_id
        return self.url_open(
            "/api/v1/drivers/me/audio-recordings",
            data=fields,
            files={"file": ("recording.m4a", data, content_type)},
            headers={"Authorization": f"Bearer {token or self.token}"},
        )

    def test_a_recording_is_stored_and_attached_to_the_driver(self):
        response = self._upload()
        self.assertEqual(response.status_code, 201)
        record = self.Recording.browse(response.json()["id"])
        self.assertEqual(record.driver_id, self.driver)
        self.assertFalse(record.ride_id)
        self.assertEqual(record.duration_seconds, 42)
        self.assertEqual(record.mime_type, "audio/mp4")
        self.assertEqual(record.size_bytes, len(_AN_M4A))
        self.assertTrue(record.storage_key.startswith(f"drivers/{self.driver.id}/audio/"))

    def test_a_recording_during_a_ride_is_attached_to_it(self):
        ride = self._ride_of(self.driver)
        response = self._upload(ride_id=ride.public_id)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.Recording.browse(response.json()["id"]).ride_id, ride)

    def test_another_drivers_ride_is_refused(self):
        other, _ = self._driver("Autre")
        ride = self._ride_of(other)
        response = self._upload(ride_id=ride.public_id)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(response.json()["error"]["code"], "RIDE_NOT_OWNED")

    def test_a_replay_with_the_same_client_id_creates_nothing(self):
        first = self._upload(client_id="rec-1")
        second = self._upload(client_id="rec-1")
        self.assertEqual(second.status_code, 201)
        self.assertEqual(first.json()["id"], second.json()["id"])
        self.assertEqual(self.Recording.search_count([("driver_id", "=", self.driver.id)]), 1)

    def test_a_file_that_is_not_mpeg4_audio_is_refused(self):
        response = self._upload(data=_A_JPEG, content_type="audio/mp4")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "DOCUMENT_TYPE_MISMATCH")
        response = self._upload(content_type="image/jpeg")
        self.assertEqual(response.json()["error"]["code"], "DOCUMENT_TYPE_MISMATCH")

    def test_the_size_cap_is_a_setting(self):
        self.env["ir.config_parameter"].sudo().set_param(MAX_BYTES_PARAM, "20")
        response = self._upload()
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "VALIDATION_ERROR")

    def test_missing_or_bad_fields_are_refused(self):
        for overrides in ({"recorded_at": "hier"}, {"recorded_at": "2026-11-28T10:00:00"}, {"duration": "-3"}, {"duration": "abc"}):
            response = self._upload(**overrides)
            self.assertEqual(response.status_code, 400, overrides)

    def test_a_recording_needs_a_driver_account(self):
        response = self.url_open(
            "/api/v1/drivers/me/audio-recordings", data={"clientId": "x"}, files={"file": ("a.m4a", _AN_M4A, "audio/mp4")}
        )
        self.assertEqual(response.status_code, 401)

    def test_a_recording_is_never_edited_nor_deleted(self):
        record = self.Recording.browse(self._upload().json()["id"])
        with self.assertRaises(UserError):
            record.write({"duration_seconds": 1})
        with self.assertRaises(UserError):
            record.unlink()

    def test_the_back_office_listens_through_a_signed_url(self):
        record = self.Recording.browse(self._upload().json()["id"])
        action = record.action_listen()
        self.assertEqual(action["type"], "ir.actions.act_url")
        self.assertIn(record.storage_key, action["url"])

    def test_a_real_aac_file_from_a_recorder_is_accepted(self):
        import os

        with open(os.path.join(os.path.dirname(__file__), "fixtures", "demo-recording.m4a"), "rb") as handle:
            data = handle.read()
        response = self._upload(data=data)
        self.assertEqual(response.status_code, 201)
        self.assertEqual(self.Recording.browse(response.json()["id"]).size_bytes, len(data))

    def test_document_sniffing_never_accepts_mpeg4(self):
        self.assertIsNone(storage.sniff_mime_type(_AN_M4A))
        self.assertEqual(storage.sniff_audio_mime_type(_AN_M4A), "audio/mp4")
        self.assertIsNone(storage.sniff_audio_mime_type(_A_JPEG))
