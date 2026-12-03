from odoo import models


# Replace these two URLs together when moving from internal testing to public distribution.
DOWNLOADS = {
    "client": "https://play.google.com/apps/internaltest/4701038689259578989",
    "driver": "https://play.google.com/apps/internaltest/4701645772002445357",
}

# Draft policy values. These values describe proposals and do not configure automatic purges.
LEGAL = {
    "operator_name": None,
    "registration": None,
    "registered_address": None,
    "effective_date": None,
    "support_path": "/contact-assistance",
    "passenger_age": 18,
    "driver_age": 21,
    "launch_cancellation_xaf": 0,
    "unperformed_ride_xaf": 0,
    "complaint_days": 7,
    "reply_business_hours": 48,
    "refund_business_days": 7,
    "deletion_days": 15,
    "rejected_application_months": 6,
    "pending_application_months": 12,
    "inactive_account_months": 24,
    "replaced_selfie_days": 30,
    "audio_days": 30,
    "gps_months": 12,
    "ride_history_months": 24,
    "support_months": 12,
    "audit_months": 24,
    "otp_days": 2,
    "backup_days": 30,
}


class Website(models.Model):
    _inherit = "website"

    def _babana_downloads(self):
        return DOWNLOADS.copy()

    def _babana_legal_parameters(self):
        return LEGAL.copy()
