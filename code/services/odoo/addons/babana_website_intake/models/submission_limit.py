import hashlib
from datetime import timedelta

from odoo import api, fields, models


class SubmissionLimit(models.Model):
    _name = "babana.website.submission.limit"
    _description = "Comptage temporaire des soumissions publiques Babana"
    _log_access = False

    bucket = fields.Char(required=True)
    expires_at = fields.Datetime(required=True, index=True)
    count = fields.Integer(required=True)

    _sql_constraints = [("bucket_unique", "unique(bucket)", "Ce compteur existe déjà.")]

    @api.model
    def _consume(self, website_id, ip_address):
        now = fields.Datetime.now()
        window = now.replace(minute=(now.minute // 15) * 15, second=0, microsecond=0)
        bucket = hashlib.sha256(f"{website_id}:{window}:{ip_address}".encode()).hexdigest()
        self.env.cr.execute("""
            INSERT INTO babana_website_submission_limit (bucket, expires_at, count)
            VALUES (%s, %s, 1)
            ON CONFLICT (bucket) DO UPDATE SET count = babana_website_submission_limit.count + 1
            WHERE babana_website_submission_limit.count < 5
            RETURNING count
        """, (bucket, window + timedelta(minutes=15)))
        return bool(self.env.cr.fetchone())

    @api.autovacuum
    def _remove_expired(self):
        self.sudo().search([("expires_at", "<", fields.Datetime.now())]).unlink()
