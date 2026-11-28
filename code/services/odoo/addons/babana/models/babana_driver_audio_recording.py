# Enregistrements audio du centre de sécurité (28 novembre, arbitrage du maître d'ouvrage :
# « enregistrés sur le téléphone, puis téléversés au back-office, rattachés au chauffeur et à la
# course s'il y en a une »). Un conflit avec un client se règle sur pièce : la supervision écoute.
#
# Une écriture par enregistrement terminé (le chauffeur l'arrête, ou la durée maximale l'arrête) --
# jamais pendant l'enregistrement (invariant 1). Le fichier vit dans le stockage objet (MinIO/S3),
# comme les pièces ; Odoo ne garde que la clé. Immuable : une preuve ne se modifie pas.
from __future__ import annotations

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

MAX_BYTES_PARAM = "babana.audio_recording_max_bytes"
# AAC mono à 32 kbit/s : dix minutes font environ 2,4 Mo. Le plafond laisse de la marge.
MAX_BYTES_DEFAULT = 10 * 1024 * 1024


class BabanaDriverAudioRecording(models.Model):
    _name = "babana.driver.audio.recording"
    _description = "Enregistrement audio du centre de sécurité"
    _order = "recorded_at desc, id desc"
    _rec_name = "recorded_at"

    driver_id = fields.Many2one("babana.driver", string="Chauffeur", required=True, index=True, ondelete="restrict", readonly=True)
    ride_id = fields.Many2one("babana.ride", string="Course", index=True, ondelete="restrict", readonly=True)
    client_id = fields.Char(
        string="Identifiant de l'app", required=True, readonly=True,
        help="Posé par le téléphone : un envoi rejoué après une coupure retrouve le même enregistrement.",
    )
    recorded_at = fields.Datetime(string="Enregistré le", required=True, readonly=True)
    duration_seconds = fields.Integer(string="Durée (s)", readonly=True)
    size_bytes = fields.Integer(string="Taille (octets)", readonly=True)
    mime_type = fields.Char(string="Type", required=True, readonly=True)
    storage_key = fields.Char(string="Clé de stockage", required=True, readonly=True, groups="base.group_system")

    _sql_constraints = [
        ("babana_audio_client_unique", "unique(driver_id, client_id)", "Cet enregistrement a déjà été reçu."),
    ]

    def write(self, vals):
        raise UserError("Un enregistrement audio ne se modifie pas.")

    def unlink(self):
        raise UserError("Un enregistrement audio ne se supprime pas.")

    @api.model
    def _max_bytes(self) -> int:
        try:
            return int(self.env["ir.config_parameter"].sudo().get_param(MAX_BYTES_PARAM, MAX_BYTES_DEFAULT))
        except (TypeError, ValueError):
            return MAX_BYTES_DEFAULT

    @api.model
    def _babana_receive(self, driver, *, client_id, data, declared_type, recorded_at, duration_seconds, ride_public_id):
        """Reçoit un enregistrement. Rejoué avec le même `client_id` : renvoie le premier, sans
        rien stocker de plus. Lève ValueError(code) pour un refus du contrat."""
        from ..services import storage

        existing = self.sudo().search([("driver_id", "=", driver.id), ("client_id", "=", client_id)], limit=1)
        if existing:
            return existing
        if len(data) > self._max_bytes():
            raise ValueError("VALIDATION_ERROR")
        real = storage.sniff_audio_mime_type(data)
        if real is None or real != declared_type:
            raise ValueError("DOCUMENT_TYPE_MISMATCH")
        ride = self.env["babana.ride"]
        if ride_public_id:
            ride = ride.sudo().search([("public_id", "=", ride_public_id)], limit=1)
            if not ride or ride.driver_id != driver:
                raise ValueError("RIDE_NOT_OWNED")
        key = storage.build_storage_key(driver.id, "audio", "recording.m4a")
        storage.upload(key, data, real)
        record = self.sudo().create(
            {
                "driver_id": driver.id,
                "ride_id": ride.id or False,
                "client_id": client_id,
                "recorded_at": recorded_at,
                "duration_seconds": max(0, int(duration_seconds or 0)),
                "size_bytes": len(data),
                "mime_type": real,
                "storage_key": key,
            }
        )
        # Une course n'a pas de fil de discussion : elle est nommée dans celui du chauffeur.
        driver.sudo().message_post(
            body="Enregistrement audio reçu du centre de sécurité (%s s)%s."
            % (record.duration_seconds, " pendant la course %s" % ride.display_name if ride else "")
        )
        return record

    def action_listen(self):
        """Ouvre l'enregistrement (URL signée à durée limitée), comme un selfie ou une pièce."""
        from ..services import storage

        self.ensure_one()
        if not self.search([("id", "=", self.id)]):
            raise ValidationError("Enregistrement introuvable ou accès refusé.")
        url = storage.generate_signed_url(self.sudo().storage_key, ttl_seconds=storage.default_url_ttl_seconds(self.env))
        return {"type": "ir.actions.act_url", "url": url, "target": "new"}
