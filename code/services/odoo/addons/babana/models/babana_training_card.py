# « Se former » dans Babana Pro (TRAINING, 21 décembre) : de courtes fiches que l'agence rédige
# dans le back-office (Babana > Formation des chauffeurs), sans nouvelle version de l'app. Le
# chauffeur les lit et marque chacune « J'ai compris » ; l'agence voit qui l'a lue.
#
# Le texte anglais est facultatif (I18N-EN) : un chauffeur dont l'app est en anglais reçoit le
# français quand l'agence ne l'a pas écrit.
from odoo import api, fields, models

from ..services import i18n


class BabanaTrainingCard(models.Model):
    _name = "babana.training.card"
    _description = "Fiche de formation des chauffeurs"
    _order = "sequence, id"
    _rec_name = "title"

    title = fields.Char(string="Titre", required=True)
    body = fields.Text(string="Texte", required=True)
    title_en = fields.Char(string="Titre (anglais)", help="Facultatif : sans lui, l'app en anglais montre le titre français.")
    body_en = fields.Text(string="Texte (anglais)", help="Facultatif : sans lui, l'app en anglais montre le texte français.")
    sequence = fields.Integer(string="Ordre", default=10)
    active = fields.Boolean(default=True)
    read_user_ids = fields.Many2many(
        "res.users",
        "babana_training_card_read_rel",
        "card_id",
        "user_id",
        string="Lue par",
        readonly=True,
        copy=False,
    )
    read_count = fields.Integer(string="Lectures", compute="_compute_read_count")

    @api.depends("read_user_ids")
    def _compute_read_count(self):
        for card in self:
            card.read_count = len(card.read_user_ids)

    def _babana_payload(self, user) -> dict:
        self.ensure_one()
        english = i18n.language_of_user(user) == "en"
        return {
            "id": self.id,
            "title": (english and self.title_en) or self.title,
            "body": (english and self.body_en) or self.body,
            "read": user in self.read_user_ids,
        }

    def _babana_mark_read(self, user):
        """« J'ai compris » : une écriture par fiche et par chauffeur, la seconde ne change rien."""
        self.ensure_one()
        if user not in self.read_user_ids:
            self.sudo().write({"read_user_ids": [(4, user.id)]})
