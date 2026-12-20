# Questions fréquentes de l'aide des apps (HELP, 20 décembre). Rédigées par l'agence dans le
# back-office (Babana > Aide et FAQ), sans nouvelle version des apps ; chacune vise les passagers,
# les chauffeurs, ou les deux.
from odoo import fields, models

FAQ_AUDIENCES = [("client", "Passagers"), ("driver", "Chauffeurs"), ("all", "Tous")]


class BabanaFaq(models.Model):
    _name = "babana.faq"
    _description = "Question fréquente de l'aide"
    _order = "sequence, id"

    question = fields.Char(string="Question", required=True, translate=True)
    answer = fields.Text(string="Réponse", required=True, translate=True)
    audience = fields.Selection(FAQ_AUDIENCES, string="Pour", required=True, default="all", index=True)
    sequence = fields.Integer(string="Ordre", default=10)
    active = fields.Boolean(default=True)

    def _babana_for_role(self, role):
        return self.sudo().search([("audience", "in", [role, "all"])])
