import uuid

from odoo import api, fields, models
from odoo.exceptions import ValidationError


DRIVING_EXPERIENCE = [
    ("Less than one year", "Moins d’un an"),
    ("One to three years", "Un à trois ans"),
    ("More than three years", "Plus de trois ans"),
]
PROFILES = [
    ("Passenger", "Passager"),
    ("Driver partner", "Conducteur partenaire"),
    ("Other", "Autre"),
]
SOURCES = [
    ("website", "Site vitrine"),
    ("standard_contact", "Contact Odoo"),
    ("crm", "CRM historique"),
    ("app", "Application"),
]


class Intake(models.AbstractModel):
    _name = "babana.website.intake"
    _inherit = ["mail.thread", "mail.activity.mixin"]
    _description = "Demande reçue par le site Babana"
    _rec_name = "reference"
    _order = "submitted_at desc, id desc"

    reference = fields.Char(
        required=True, readonly=True, copy=False, default=lambda self: str(uuid.uuid4())
    )
    full_name = fields.Char(string="Nom complet")
    phone = fields.Char(string="Téléphone")
    email = fields.Char(string="E-mail")
    description = fields.Text(string="Message")
    consent = fields.Boolean(string="Accord de suivi")
    submitted_at = fields.Datetime(
        string="Date de soumission", required=True, readonly=True, default=fields.Datetime.now
    )
    source = fields.Selection(SOURCES, string="Provenance", required=True, readonly=True)
    website_id = fields.Many2one("website", string="Site d’origine", readonly=True, ondelete="set null")
    user_id = fields.Many2one(
        "res.users", string="Responsable", tracking=True, ondelete="set null",
        domain=lambda self: [("groups_id", "in", self.env.ref("babana.group_babana_manager").ids)],
    )
    internal_notes = fields.Text(string="Notes internes")
    legacy_crm_id = fields.Char(string="ID CRM historique", readonly=True, copy=False)
    legacy_description = fields.Html(string="Description CRM historique", readonly=True, copy=False)
    active = fields.Boolean(default=True)

    _sql_constraints = [
        ("reference_unique", "unique(reference)", "Cette référence existe déjà."),
        ("legacy_unique", "unique(legacy_crm_id)", "Cette fiche CRM a déjà été reprise."),
    ]

    def write(self, values):
        self.check_access("write")
        return super().write(values)

    def unlink(self):
        # mail.thread removes chatter before the base unlink checks access.
        self.check_access("unlink")
        return super().unlink()


class DriverApplication(models.Model):
    _name = "babana.driver.application"
    _inherit = "babana.website.intake"
    _description = "Candidature chauffeur du site Babana"

    city = fields.Char(string="Ville", required=True, default="Douala")
    experience = fields.Selection(DRIVING_EXPERIENCE, string="Expérience de conduite")
    driver_id = fields.Many2one("babana.driver", string="Dossier chauffeur", ondelete="set null")
    state = fields.Selection(
        [
            ("new", "Nouvelle"),
            ("review", "En cours d’étude"),
            ("accepted", "Retenue"),
            ("refused", "Refusée"),
        ],
        required=True, default="new", tracking=True,
    )


class SupportRequest(models.Model):
    _name = "babana.support.request"
    _inherit = "babana.website.intake"
    _description = "Demande de contact et assistance Babana"

    subject = fields.Char(string="Objet", required=True)
    profile = fields.Selection(PROFILES, string="Profil")
    company_name = fields.Char(string="Entreprise")
    state = fields.Selection(
        [("new", "Nouvelle"), ("review", "En cours de traitement"), ("done", "Traitée")],
        required=True, default="new", tracking=True,
    )


class AccountDeletion(models.Model):
    _name = "babana.account.deletion"
    _inherit = "babana.website.intake"
    _description = "Demande de suppression de compte Babana"

    app = fields.Selection([("client", "Babana"), ("driver", "Babana Pro")],
                           string="Application", required=True, readonly=True)
    state = fields.Selection([
        ("new", "Nouvelle"),
        ("identity", "Vérification d’identité"),
        ("processing", "En traitement"),
        ("done", "Traitée"),
        ("refused", "Refus motivé"),
    ], required=True, default="new", tracking=True)
    identity_verified = fields.Boolean(string="Identité vérifiée", tracking=True)
    # Demande faite depuis Babana Pro (20 décembre) : le chauffeur était connecté, son identité est
    # celle du compte. Le dossier est lié : « Supprimer le compte » agit sur lui.
    driver_id = fields.Many2one("babana.driver", string="Dossier chauffeur", readonly=True, ondelete="set null")
    decision_notes = fields.Text(
        string="Motif ou compte rendu de traitement",
        help="Documenter les actions d’effacement, les exceptions motivées et la réponse au demandeur.",
    )

    @api.constrains("state", "identity_verified", "decision_notes")
    def _check_decision(self):
        for item in self:
            if item.state in ("processing", "done") and not item.identity_verified:
                raise ValidationError("Vérifier l’identité avant de traiter la demande.")
            if item.state in ("done", "refused") and not (item.decision_notes or "").strip():
                raise ValidationError("Documenter le traitement ou le motif du refus.")

    def action_delete_driver_account(self):
        """« Supprimer le compte » depuis la file : mêmes gardes que sur le dossier (moto rendue,
        solde à zéro, aucune course en cours), puis la demande est close avec son compte rendu."""
        self.ensure_one()
        if not self.driver_id:
            raise ValidationError("Aucun dossier chauffeur n'est lié à cette demande.")
        self.driver_id.action_babana_delete_account()
        self.write(
            {
                "identity_verified": True,
                "state": "done",
                "decision_notes": (self.decision_notes or "").strip()
                or "Compte anonymisé ; pièces, selfies, jetons et tracés effacés ; courses et paiements gardés.",
            }
        )
        return True
