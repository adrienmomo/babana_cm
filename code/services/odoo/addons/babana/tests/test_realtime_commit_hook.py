# D32 (amoa/questions/REPONSES-2026-08-18.md §4) : un appel sortant vers le service temps réel
# (`services/realtime_client.py`) ne doit jamais modifier Redis avant que la transaction Odoo
# appelante n'ait réellement COMMIT -- jamais pendant. Avant ce correctif, `clear_engagement` et
# `notify_cancellation_async` déclenchaient leur appel HTTP immédiatement ; une transaction
# annulée (rejouée par D25, ou finalement échouée) laissait alors Redis modifié pour une décision
# qui n'a jamais eu lieu côté Odoo.
#
# Le test qui doit échouer d'abord (et échouait, avant le correctif de ce soir) : programmer
# l'appel puis ANNULER la transaction ne doit laisser aucune trace côté Redis. Contre le VRAI
# service temps réel et le VRAI Redis (`make up`), pas des doubles -- la preuve porte sur l'état
# Redis réellement observable, lu directement en RESP minimal (même technique que l'ancien
# `_redis_fixture.py`, retiré par L3-16 : aucune dépendance Redis dans l'image Odoo, invariant 1,
# ce module ne sert qu'aux tests).
from __future__ import annotations

import ast
import os
import re
import socket
import uuid
from pathlib import Path
from unittest.mock import patch

from odoo.tests.common import HttpCase, tagged

from ..services import realtime_client


def _redis_host_port() -> tuple[str, int]:
    url = os.environ.get("REDIS_URL", "redis://redis:6379")
    without_scheme = url.split("://", 1)[-1]
    host, _, port = without_scheme.partition(":")
    return host, int(port or 6379)


def _redis_command(*parts: str) -> bytes:
    encoded = [p.encode() for p in parts]
    out = f"*{len(encoded)}\r\n".encode()
    for part in encoded:
        out += f"${len(part)}\r\n".encode() + part + b"\r\n"
    return out


def _redis_hset(key: str, field: str, value: str, timeout: float = 5.0) -> None:
    # L3-18 : l'état de course unifié (ride/state.ts) est une HASH, jamais une chaîne -- son seul
    # écrivain (ride/state.lua) y appelle HGET/HSET/PERSIST, qui lèvent WRONGTYPE contre une clé
    # peuplée par un simple SET (constaté en écrivant ce correctif : les deux tests "un vrai
    # commit doit déclencher l'appel" échouaient en silence, l'appel HTTP échouant côté service
    # temps réel sans que ce fichier -- best-effort par conception, RealtimeUnavailable est
    # journalisée puis avalée -- ne le voie).
    host, port = _redis_host_port()
    with socket.create_connection((host, port), timeout=timeout) as sock:
        sock.sendall(_redis_command("HSET", key, field, value))
        reply = sock.recv(4096)
        if not reply.startswith(b":"):
            raise RuntimeError(f"HSET a échoué : {reply!r}")


def _redis_exists(key: str, timeout: float = 5.0) -> bool:
    host, port = _redis_host_port()
    with socket.create_connection((host, port), timeout=timeout) as sock:
        sock.sendall(_redis_command("EXISTS", key))
        reply = sock.recv(4096)
    return reply.strip() == b":1"


def _redis_delete(key: str, timeout: float = 5.0) -> None:
    host, port = _redis_host_port()
    with socket.create_connection((host, port), timeout=timeout) as sock:
        sock.sendall(_redis_command("DEL", key))
        sock.recv(4096)


class _FakeCallbacks:
    """Reproduit `odoo.sql_db.Callbacks` (lu avant d'écrire ce test, pas supposé) : `add` empile,
    `run` exécute et vide, `clear` vide SANS exécuter."""

    def __init__(self):
        self._callbacks: list = []

    def add(self, func) -> None:
        self._callbacks.append(func)

    def run(self) -> None:
        callbacks, self._callbacks = self._callbacks, []
        for func in callbacks:
            func()

    def clear(self) -> None:
        self._callbacks = []


class _FakeCursor:
    """Reproduit `odoo.sql_db.Cursor` au seul niveau qui compte ici : `commit()` exécute les
    callbacks `postcommit` programmés ; `rollback()` les efface SANS les exécuter -- exactement
    le contrat que `sql_db.py` documente (`Cursor.commit`/`Cursor.rollback`,
    `TestCursor.commit` : "TestCursor ignores post-commit hooks by default", ce que ce faux
    contourne délibérément pour pouvoir tester le VRAI comportement de commit ici)."""

    def __init__(self):
        self.postcommit = _FakeCallbacks()

    def commit(self) -> None:
        self.postcommit.run()

    def rollback(self) -> None:
        self.postcommit.clear()


class _FakeEnv:
    def __init__(self):
        self.cr = _FakeCursor()


@tagged("post_install", "-at_install")
class TestRealtimeCommitHook(HttpCase):
    @classmethod
    def _request_handler(cls, s, r, **kw):
        # Odoo bloque tout appel HTTP sortant non explicitement autorisé en mode test -- même
        # garde-fou que test_ride_controller.py::TestRideController._request_handler. Sans cette
        # ouverture, realtime_client._post échouerait TOUJOURS (RealtimeUnavailable), et les deux
        # tests "un vrai commit déclenche l'appel" ci-dessous échoueraient pour la mauvaise
        # raison -- pas parce que le point d'accroche au commit est cassé, mais parce qu'aucun
        # appel sortant n'atteint jamais le service temps réel dans ce processus de test.
        if r.url.startswith(os.environ.get("REALTIME_INTERNAL_URL", "http://realtime:3000")):
            from odoo.tests.common import _super_send

            return _super_send(s, r, **kw)
        return super()._request_handler(s, r, **kw)

    def _engagement_key(self, driver_public_id: str) -> str:
        # L3-18 : réservation, engagement et session de suivi partagent désormais un seul
        # enregistrement Redis par chauffeur (ride/state.ts) -- même clé que _reservation_key
        # ci-dessous, délibérément.
        return f"babana:driver:ride-state:{driver_public_id}"

    def _reservation_key(self, driver_public_id: str) -> str:
        return self._engagement_key(driver_public_id)

    def _really_engaged_driver_public_id(self) -> str:
        """Un `public_id` de chauffeur porté par une VRAIE course `assigned` -- pas un simple
        UUID inventé. Nécessaire : la réconciliation périodique du service temps réel
        (`driver/reconcile.ts`, L3-17, critère 7, tourne toutes les
        ENGAGEMENT_RECONCILE_INTERVAL_SECONDS, 20 s par défaut) efface tout marqueur d'engagement
        Redis qu'`/api/internal/drivers/engaged` ne connaît pas comme réellement engagé -- un
        chauffeur fictif serait vu comme orphelin et son marqueur effacé, indépendamment de ce que
        ce fichier teste, rendant les tests ci-dessous authentiquement instables (constaté : un
        passage sur trois environ, exactement la probabilité qu'un tic de 20 s tombe dans la
        fenêtre d'un test)."""
        employee = self.env["hr.employee"].create({"name": "Chauffeur (test D32)"})
        driver = self.env["babana.driver"].create({"employee_id": employee.id, "state": "approved"})
        client = self.env["res.partner"].create({"name": "Client (test D32)"})
        self.env["babana.ride"].with_context(babana_allow_state_write=True).create(
            {
                "client_id": client.id,
                "driver_id": driver.id,
                "pickup_latitude": 4.05,
                "pickup_longitude": 9.70,
                "dropoff_latitude": 4.06,
                "dropoff_longitude": 9.77,
                "state": "assigned",
            }
        )
        return driver.public_id

    # --- clear_engagement -----------------------------------------------------------------

    def test_clear_engagement_does_nothing_if_the_transaction_rolls_back(self):
        # Ce que ce test prouve -- "aucun appel n'a eu lieu" -- se constate sur un fait
        # déterministe (le point d'accroche n'a rien enregistré), jamais en laissant passer un
        # délai pour voir si quelque chose arrive : un `time.sleep` avant d'observer Redis rendait
        # ce test instable (échec au hasard selon la charge de la machine, signalé le 13
        # septembre) sans pouvoir jamais le rendre impossible -- allonger l'attente aurait rendu
        # l'échec plus rare, pas moins possible. `_FakeCursor.rollback()` vide `postcommit` SANS
        # exécuter ses callbacks (sql_db.py, voir _FakeCursor ci-dessus) : le fait déterministe à
        # vérifier est donc que `_post` n'a jamais été invoqué, pas un état Redis observé après
        # coup -- même technique que test_notify_ride_started_does_not_call_out_if_the_
        # transaction_rolls_back plus bas dans ce fichier, qui n'a jamais été instable.
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.clear_engagement(env, driver_public_id="driver-1")
            env.cr.rollback()
        mock_post.assert_not_called()

    def test_clear_engagement_fires_once_the_transaction_actually_commits(self):
        driver_public_id = self._really_engaged_driver_public_id()
        key = self._engagement_key(driver_public_id)
        self.addCleanup(_redis_delete, key)
        _redis_hset(key, "state", "engaged")

        env = _FakeEnv()
        realtime_client.clear_engagement(env, driver_public_id=driver_public_id)
        env.cr.commit()

        import time

        for _ in range(20):
            if not _redis_exists(key):
                break
            time.sleep(0.25)
        self.assertFalse(
            _redis_exists(key),
            "un vrai commit doit déclencher l'appel -- sinon ce test ne prouve rien (même piège "
            "que L3-13/L4-11 : une implémentation qui ne ferait jamais rien passerait le test "
            "précédent par accident)",
        )

    # --- notify_driver_unavailable (câblage suspension/rejet -> temps réel, J33) ------------
    #
    # Contre le VRAI service temps réel et le VRAI Redis, comme clear_engagement ci-dessus : la
    # clé de non-habilitation (`babana:driver:admin-hold:<public_id>`) est observable, on prouve
    # donc que l'appel HTTP a (rollback) ou n'a pas (commit) réellement eu lieu, pas seulement
    # qu'une requête a été construite. Le comportement du vivier une fois la clé posée (retrait,
    # refus d'acceptation, levée sans réintégration) est prouvé côté TypeScript
    # (services/realtime/test/admin-hold.test.ts + internal.test.ts).

    @staticmethod
    def _hold_key(driver_public_id: str) -> str:
        return f"babana:driver:admin-hold:{driver_public_id}"

    def test_notify_driver_unavailable_sets_the_hold_key_once_committed(self):
        driver_public_id = str(uuid.uuid4())
        key = self._hold_key(driver_public_id)
        self.addCleanup(_redis_delete, key)

        env = _FakeEnv()
        realtime_client.notify_driver_unavailable(env, driver_public_id=driver_public_id)
        env.cr.commit()

        import time

        for _ in range(20):
            if _redis_exists(key):
                break
            time.sleep(0.25)
        self.assertTrue(
            _redis_exists(key),
            "un vrai commit doit poser la clé de non-habilitation -- sinon ce test ne prouve rien",
        )

    # Le cas rollback ("aucune clé posée si la transaction n'a pas commité") vivait ici contre
    # un vrai Redis + `time.sleep(1.0)` -- rendu instable pour rien (échec au hasard selon la
    # charge de la machine, signalé le 13 septembre) : "aucun appel n'a eu lieu" est un fait
    # déterministe (le point d'accroche n'a rien enregistré), jamais un état à observer après un
    # délai. Fusionné avec test_notify_driver_unavailable_does_not_call_out_if_the_transaction_
    # rolls_back (section J33 plus bas), qui prouvait déjà exactement la même chose sans jamais
    # avoir été instable -- pas la peine d'un second test identique une fois la technique alignée.

    # --- notify_cancellation_async (relâche réservation ET engagement) ---------------------
    #
    # L3-18 : `engagement_key`/`reservation_key` désignent désormais la MÊME clé (l'état de
    # course unifié) -- les deux appels que `notify_cancellation_async` déclenche
    # (`/internal/reservations/release`, `/internal/engagement/clear`) effacent donc tous deux le
    # même enregistrement. Redondant, jamais faux : chacun est idempotent (release()
    # inconditionnel, ride/state.ts), c'est exactement le même comportement qu'avant
    # l'unification, où les deux clés distinctes disparaissaient chacune à leur tour.

    def test_notify_cancellation_async_touches_no_redis_key_if_the_transaction_rolls_back(self):
        # Même correction que clear_engagement ci-dessus (voir sa note) : un `time.sleep` avant
        # d'observer Redis ne pouvait qu'échouer au hasard, jamais prouver l'absence d'appel.
        # `notify_cancellation_async` démarre un fil de fond DEPUIS son callback postcommit
        # (voir realtime_client.py) -- un rollback qui vide `postcommit` sans l'exécuter (voir
        # _FakeCursor) empêche ce fil d'exister du tout, donc `_post` n'est jamais invoqué : le
        # même fait déterministe que pour un appel direct.
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_cancellation_async(env, "driver-1")
            env.cr.rollback()
        mock_post.assert_not_called()

    def test_notify_cancellation_async_clears_both_keys_once_committed(self):
        driver_public_id = self._really_engaged_driver_public_id()
        engagement_key = self._engagement_key(driver_public_id)
        reservation_key = self._reservation_key(driver_public_id)
        self.addCleanup(_redis_delete, engagement_key)
        self.addCleanup(_redis_delete, reservation_key)
        _redis_hset(engagement_key, "state", "engaged")

        env = _FakeEnv()
        realtime_client.notify_cancellation_async(env, driver_public_id)
        env.cr.commit()

        import time

        for _ in range(20):
            if not _redis_exists(engagement_key) and not _redis_exists(reservation_key):
                break
            time.sleep(0.25)
        self.assertFalse(_redis_exists(engagement_key))
        self.assertFalse(_redis_exists(reservation_key))

    # --- notify_ride_started / notify_ride_completed (L3-19) --------------------------------
    #
    # Ni l'une ni l'autre ne touche Redis (D31 : "cet émetteur notifie, il ne transitionne
    # rien") -- contrairement à clear_engagement/notify_cancellation_async ci-dessus, il n'y a
    # donc aucune clé observable pour prouver que l'appel HTTP a (ou n'a pas) eu lieu. La preuve
    # porte ici sur `_post` elle-même (patch.object), même niveau que
    # test_settlement.py::test_settle_notifies_the_realtime_service_once_the_limit_is_crossed --
    # ce que ce test-ci vérifie est le POINT D'ACCROCHE (rollback n'appelle jamais, commit
    # appelle exactement une fois), pas la livraison réseau réelle (couverte côté service temps
    # réel par services/realtime/test/internal.test.ts).

    def test_notify_ride_started_does_not_call_out_if_the_transaction_rolls_back(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_started(
                env, ride_public_id="ride-1", client_user_public_id="client-1", driver_public_id="driver-1"
            )
            env.cr.rollback()
        mock_post.assert_not_called()

    def test_notify_ride_started_calls_out_once_the_transaction_actually_commits(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_started(
                env, ride_public_id="ride-1", client_user_public_id="client-1", driver_public_id="driver-1"
            )
            env.cr.commit()
        mock_post.assert_called_once_with(
            "/internal/rides/started",
            # L4-16 : l'avis d'enregistrement du trajet voyage avec ride.started (vide si non fourni).
            {"rideId": "ride-1", "clientUserId": "client-1", "driverId": "driver-1", "securityNotice": ""},
        )

    def test_notify_ride_started_carries_the_ride_check_settings_when_there_are_some(self):
        # RIDE-CHECK (20 décembre) : les seuils d'Odoo voyagent avec ride.started.
        env = _FakeEnv()
        settings = {"stopSeconds": 600, "detourMeters": 2000, "answerSeconds": 120, "question": "Tout va bien ?", "destination": {"latitude": 4.06, "longitude": 9.77}}
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_started(
                env, ride_public_id="ride-1", client_user_public_id="client-1", driver_public_id="driver-1", ride_check=settings
            )
            env.cr.commit()
        self.assertEqual(mock_post.call_args.args[1]["rideCheck"], settings)

    def test_notify_ride_completed_does_not_call_out_if_the_transaction_rolls_back(self):
        env = _FakeEnv()
        breakdown = {
            "baseFare": 200, "distanceFare": 1000, "surgeAmount": 0, "discountAmount": 0,
            "floorAmount": 0, "roundingAmount": 0, "minimumFareApplied": False,
        }
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_completed(
                env, ride_public_id="ride-1", client_user_public_id="client-1", driver_public_id="driver-1",
                measured=True, distance_meters=2000, duration_seconds=300, amount=1200, breakdown=breakdown,
            )
            env.cr.rollback()
        mock_post.assert_not_called()

    def test_notify_ride_completed_calls_out_once_the_transaction_actually_commits(self):
        env = _FakeEnv()
        breakdown = {
            "baseFare": 200, "distanceFare": 1000, "surgeAmount": 0, "discountAmount": 0,
            "floorAmount": 0, "roundingAmount": 0, "minimumFareApplied": False,
        }
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_completed(
                env, ride_public_id="ride-1", client_user_public_id="client-1", driver_public_id="driver-1",
                measured=True, distance_meters=2000, duration_seconds=300, amount=1200, breakdown=breakdown,
            )
            env.cr.commit()
        mock_post.assert_called_once_with(
            "/internal/rides/completed",
            {
                "rideId": "ride-1", "clientUserId": "client-1", "driverId": "driver-1",
                "measured": True, "distanceMeters": 2000, "durationSeconds": 300, "amount": 1200,
                "breakdown": breakdown,
            },
        )

    def test_notify_ride_completed_carries_nulls_when_unmeasured(self):
        # J24 (amoa/questions/L6-13.md) : course terminée sans accumulation temps réel.
        env = _FakeEnv()
        breakdown = {
            "baseFare": 200, "distanceFare": 1000, "surgeAmount": 0, "discountAmount": 0,
            "floorAmount": 0, "roundingAmount": 0, "minimumFareApplied": False,
        }
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_completed(
                env, ride_public_id="ride-1", client_user_public_id="client-1", driver_public_id="driver-1",
                measured=False, distance_meters=None, duration_seconds=None, amount=1200, breakdown=breakdown,
            )
            env.cr.commit()
        mock_post.assert_called_once_with(
            "/internal/rides/completed",
            {
                "rideId": "ride-1", "clientUserId": "client-1", "driverId": "driver-1",
                "measured": False, "distanceMeters": None, "durationSeconds": None, "amount": 1200,
                "breakdown": breakdown,
            },
        )

    # --- fetch_ride_measurement (L3-10) ---------------------------------------------------------
    #
    # Lecture PURE, appelée par _complete_ride AVANT la transition in_progress -> completed --
    # pas un point d'accroche au commit (elle ne modifie aucune clé Redis, donc D25/D32 ne
    # s'y appliquent pas), même exception assumée que reserve_nearest_and_propose.

    def test_fetch_ride_measurement_returns_the_parsed_measurement_when_one_is_available(self):
        with patch.object(
            realtime_client,
            "_post",
            return_value={"measured": True, "distanceMeters": 4200, "durationSeconds": 615, "polyline": "abc"},
        ) as mock_post:
            result = realtime_client.fetch_ride_measurement(driver_public_id="driver-1")
        mock_post.assert_called_once_with("/internal/rides/measurement", {"driverId": "driver-1"})
        # L4-16 : `points` (sommets horodatés) s'ajoute au relevé -- absent de la réponse, liste vide.
        self.assertEqual(result, {"distance_meters": 4200, "duration_seconds": 615, "polyline": "abc", "points": []})

    def test_fetch_ride_measurement_returns_none_when_nothing_was_measured(self):
        with patch.object(
            realtime_client,
            "_post",
            return_value={"measured": False, "distanceMeters": None, "durationSeconds": None, "polyline": None},
        ):
            self.assertIsNone(realtime_client.fetch_ride_measurement(driver_public_id="driver-1"))

    def test_fetch_ride_measurement_returns_none_when_the_realtime_service_is_unreachable(self):
        with patch.object(
            realtime_client, "_post", side_effect=realtime_client.RealtimeUnavailable("boom")
        ):
            # La fin de course ne doit jamais échouer parce que le service temps réel est tombé.
            self.assertIsNone(realtime_client.fetch_ride_measurement(driver_public_id="driver-1"))

    # --- notify_ride_cancelled (L4-12) -------------------------------------------------------
    #
    # Même raisonnement que notify_ride_started/notify_ride_completed ci-dessus : ne touche
    # aucune clé Redis (D31), la preuve porte donc sur le point d'accroche lui-même (_post),
    # pas sur un état observable.

    def test_notify_ride_cancelled_does_not_call_out_if_the_transaction_rolls_back(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_cancelled(
                env,
                ride_public_id="ride-1",
                cancelled_by="client",
                reason="changement de plan",
                notify_driver_id="driver-1",
            )
            env.cr.rollback()
        mock_post.assert_not_called()

    def test_notify_ride_cancelled_calls_out_once_the_transaction_actually_commits(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_cancelled(
                env,
                ride_public_id="ride-1",
                cancelled_by="client",
                reason="changement de plan",
                notify_driver_id="driver-1",
            )
            env.cr.commit()
        mock_post.assert_called_once_with(
            "/internal/rides/cancelled",
            {
                "rideId": "ride-1",
                "cancelledBy": "client",
                "reason": "changement de plan",
                "notifyClientUserId": None,
                "notifyDriverId": "driver-1",
            },
        )

    def test_notify_ride_cancelled_without_a_reason_sends_no_reason_field(self):
        # L'app Client annule sans motif : `"reason": null` était refusé en 400 par le service
        # temps réel, et le chauffeur ne savait jamais que la course était annulée (31 octobre).
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_ride_cancelled(
                env, ride_public_id="ride-1", cancelled_by="client", notify_driver_id="driver-1"
            )
            env.cr.commit()
        payload = mock_post.call_args.args[1]
        self.assertNotIn("reason", payload)
        self.assertEqual(payload["notifyDriverId"], "driver-1")

    # --- notify_driver_unavailable / notify_driver_available (J33) --------------------------
    #
    # Câblage suspension/rejet/réactivation -> service temps réel. La preuve porte sur le POINT D'ACCROCHE (rollback n'appelle
    # jamais, commit appelle exactement une fois). Le comportement Redis une fois l'appel arrivé
    # (retrait du vivier, blocage de l'acceptation, levée sans réintégration) est prouvé côté
    # service temps réel (services/realtime/test/admin-hold.test.ts).

    def test_notify_driver_unavailable_does_not_call_out_if_the_transaction_rolls_back(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_driver_unavailable(env, driver_public_id="driver-1")
            env.cr.rollback()
        mock_post.assert_not_called()

    def test_notify_driver_unavailable_calls_out_once_the_transaction_actually_commits(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_driver_unavailable(env, driver_public_id="driver-1")
            env.cr.commit()
        mock_post.assert_called_once_with(
            "/internal/drivers/unavailable", {"driverId": "driver-1"}
        )

    def test_notify_driver_available_does_not_call_out_if_the_transaction_rolls_back(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_driver_available(env, driver_public_id="driver-1")
            env.cr.rollback()
        mock_post.assert_not_called()

    def test_notify_driver_available_calls_out_once_the_transaction_actually_commits(self):
        env = _FakeEnv()
        with patch.object(realtime_client, "_post") as mock_post:
            realtime_client.notify_driver_available(env, driver_public_id="driver-1")
            env.cr.commit()
        mock_post.assert_called_once_with(
            "/internal/drivers/available", {"driverId": "driver-1"}
        )


class TestRealtimeCommitHookLint(HttpCase):
    """Vérifié par le lint (CLAUDE.md, frontière D32) : « Aucun appel sortant vers le service
    temps réel hors d'un point d'accroche au commit ». La protection réelle est déjà structurelle
    -- `clear_engagement`/`notify_cancellation_async`/`notify_driver_unavailable` exigent `env` en
    premier argument, un appel sans lui échoue à l'exécution (TypeError) -- mais une règle de
    lint qui échoue vaut mieux qu'une revue qui oublie (CLAUDE.md) : ce test balaie les
    contrôleurs ET les modèles par recherche plutôt que de faire confiance à la revue, même
    principe que services/realtime/test/pool-single-writer.test.ts (D26)."""

    ADDON_ROOT = Path(__file__).resolve().parent.parent
    SCAN_DIRS = (ADDON_ROOT / "controllers", ADDON_ROOT / "models", ADDON_ROOT / "services")

    # Fonctions dont l'appel DOIT porter `env` en premier argument -- elles écrivent Redis APRÈS
    # une transition déjà appliquée, et n'ont donc de sens qu'au commit (D32). `reserve_nearest_and_propose`
    # et `release_reservation` (dans son unique appelant, services/dispatch.py) en sont
    # délibérément absents : le premier PRÉCÈDE la transition (son résultat l'autorise), le second
    # compense une transaction qui va de toute façon être annulée -- ni l'un ni l'autre n'a de
    # commit à attendre (voir realtime_client.py, en-tête du module, et les docstrings des deux
    # fonctions ci-dessous pour le raisonnement complet).
    GATED_CALLS = (
        "clear_engagement",
        "notify_cancellation_async",
        "notify_ride_started",
        "notify_ride_completed",
        "notify_ride_cancelled",
        "notify_driver_unavailable",
        "notify_driver_available",
        "notify_ride_unmatched",
    )

    def test_every_gated_call_passes_env_as_its_first_argument(self):
        offenders = []
        for directory in self.SCAN_DIRS:
            for path in sorted(directory.glob("*.py")):
                text = path.read_text()
                for name in self.GATED_CALLS:
                    for match in re.finditer(rf"realtime_client\.{name}\(([^)]*)", text):
                        first_arg = match.group(1).split(",", 1)[0].strip()
                        # Le premier argument doit être positionnel (un `env`/`self.env`, jamais
                        # un mot-clé) -- une signature qui commence directement par
                        # `driver_public_id=...` a oublié le point d'accroche au commit.
                        if not first_arg or re.match(r"^\w+\s*=", first_arg):
                            offenders.append(f"{path.name}: realtime_client.{name}({first_arg}")
        self.assertEqual(
            offenders,
            [],
            "un appel sortant post-transition doit toujours passer env en premier argument "
            "(point d'accroche au commit, D32) : " + "; ".join(offenders),
        )

    @staticmethod
    def _is_savepoint_with_item(item: ast.withitem) -> bool:
        expr = item.context_expr
        return isinstance(expr, ast.Call) and isinstance(expr.func, ast.Attribute) and expr.func.attr == "savepoint"

    def _is_gated_call(self, func: ast.expr) -> str | None:
        if (
            isinstance(func, ast.Attribute)
            and func.attr in self.GATED_CALLS
            and isinstance(func.value, ast.Name)
            and func.value.id == "realtime_client"
        ):
            return func.attr
        return None

    def test_no_gated_call_is_lexically_inside_a_savepoint_block(self):
        """D33 (amoa/questions/REPONSES-2026-08-19.md §2, CLAUDE.md frontière) : `cr.postcommit`
        ignore les savepoints -- un appel gated (voir GATED_CALLS ci-dessus) enregistré à
        l'intérieur d'un `with ...savepoint():` survivrait à l'annulation de ce savepoint précis,
        dès lors que la transaction englobante commite quand même pour renvoyer une erreur
        métier propre (`_lock_for_update`, `controllers/ride.py::_dispatch`). Balayage AST plutôt
        que par revue, même principe que le test ci-dessus -- limité à l'imbrication lexicale
        dans le MÊME fichier (comme `action_settle`/`babana_ride_state.py`) ; un appel gated
        placé dans une fonction appelée depuis l'intérieur d'un savepoint mais définie ailleurs
        échapperait à ce balayage, d'où la seconde ligne de défense : GATED_CALLS lui-même
        n'écrit jamais dans babana.driver ou babana.ride, seulement dans Redis via HTTP -- voir
        realtime_client.py."""
        offenders = []
        for directory in self.SCAN_DIRS:
            for path in sorted(directory.glob("*.py")):
                tree = ast.parse(path.read_text(), filename=str(path))
                for with_node in (n for n in ast.walk(tree) if isinstance(n, ast.With)):
                    if not any(self._is_savepoint_with_item(item) for item in with_node.items):
                        continue
                    for inner in ast.walk(with_node):
                        if isinstance(inner, ast.Call):
                            name = self._is_gated_call(inner.func)
                            if name:
                                offenders.append(f"{path.name}:{inner.lineno}: realtime_client.{name}")
        self.assertEqual(
            offenders,
            [],
            "un appel gated est enregistré à l'intérieur d'un savepoint (D33) : "
            + "; ".join(offenders),
        )
