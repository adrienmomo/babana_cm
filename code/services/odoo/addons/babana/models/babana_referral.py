# Parrainage des clients par les chauffeurs (28 novembre, tâche 127 du tableau de suivi,
# amoa/questions/PARRAINAGE-2026-11-28.md).
#
# Un chauffeur fait installer l'application à un client et lui donne son code (saisi, ou lu par
# le QR code qui porte le lien). Le client le rattache à son compte une seule fois, dans les jours
# qui suivent son inscription. Quand ce client règle sa première course avec un AUTRE chauffeur
# que son parrain, le parrain reçoit une prime sur son solde prépayé -- arbitrage du 28 novembre :
# une course réglée prouve un vrai client, une course avec le parrain lui-même ne prouve rien.
#
# Invariant 1 : aucune écriture ne dépend du temps ni de la distance. Le rattachement est une
# décision du client (une écriture) ; la prime voyage dans la transaction de l'encaissement, la
# décision qui la déclenche, comme la commission dans celle de la fin de course.
from __future__ import annotations

from datetime import timedelta

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..services import i18n, push
from ..services import referral as referral_rules

STATES = [
    ("pending", "En attente de la première course"),
    ("rewarded", "Récompensé"),
    ("cancelled", "Annulé"),
]

# Le contexte qui ouvre l'écriture aux seules méthodes de ce fichier (même discipline que les
# transitions de course, invariant 2) : un parrainage ne change d'état que par elles.
_TRANSITION_CONTEXT = "babana_referral_transition"


class ReferralError(UserError):
    """Refus de rattachement, avec son code du catalogue C-01 (contrôleur : `code`, statut)."""

    def __init__(self, code: str, message: str, status: int):
        super().__init__(message)
        self.code = code
        self.status = status


class BabanaReferral(models.Model):
    _name = "babana.referral"
    _description = "Parrainage d'un client par un chauffeur"
    _order = "linked_at desc, id desc"
    _rec_name = "client_partner_id"

    driver_id = fields.Many2one(
        "babana.driver", string="Chauffeur parrain", required=True, index=True, ondelete="restrict", readonly=True
    )
    client_partner_id = fields.Many2one(
        "res.partner", string="Client parrainé", required=True, index=True, ondelete="restrict", readonly=True
    )
    client_phone = fields.Char(related="client_partner_id.babana_phone", string="Téléphone du client")
    code = fields.Char(string="Code saisi", required=True, readonly=True)
    linked_at = fields.Datetime(string="Rattaché le", required=True, readonly=True, default=fields.Datetime.now)
    state = fields.Selection(STATES, string="État", required=True, default="pending", readonly=True, index=True)
    reward_ride_id = fields.Many2one(
        "babana.ride", string="Course déclenchante", readonly=True, ondelete="restrict",
        help="La première course du client réglée avec un autre chauffeur que son parrain.",
    )
    reward_movement_id = fields.Many2one(
        "babana.driver.wallet.movement", string="Prime versée", readonly=True, ondelete="restrict"
    )
    currency_id = fields.Many2one("res.currency", required=True, readonly=True, default=lambda self: self.env.ref("base.XAF"))
    reward_amount = fields.Monetary(
        related="reward_movement_id.amount", store=True, string="Prime", currency_field="currency_id"
    )
    rewarded_at = fields.Datetime(string="Récompensé le", readonly=True)
    cancel_reason = fields.Text(string="Motif d'annulation")
    cancelled_by_id = fields.Many2one("res.users", string="Annulé par", readonly=True)

    _sql_constraints = [
        # Un client n'a qu'un parrain, pour toujours -- y compris après une annulation.
        ("babana_referral_client_unique", "unique(client_partner_id)", "Ce client a déjà un parrain."),
    ]

    @api.constrains("state", "reward_movement_id", "reward_ride_id")
    def _check_reward_shape(self):
        for record in self:
            rewarded = record.state == "rewarded"
            if rewarded != bool(record.reward_movement_id and record.reward_ride_id):
                raise ValidationError("Un parrainage récompensé porte sa prime et sa course, et lui seul.")

    def write(self, vals):
        # Le motif d'annulation se saisit au back-office avant d'appuyer sur « Annuler » : seul
        # champ ouvert, et seulement tant que le parrainage attend.
        if not self.env.context.get(_TRANSITION_CONTEXT):
            if set(vals) - {"cancel_reason"} or any(record.state != "pending" for record in self):
                raise UserError("Un parrainage ne se modifie pas à la main : il change d'état par la prime ou l'annulation.")
        return super().write(vals)

    def unlink(self):
        raise UserError("Un parrainage ne se supprime pas : annulez-le.")

    # --- Rattachement (décision du client) ---------------------------------------------------------

    @api.model
    def _babana_link(self, client_user, raw_code):
        """Rattache `client_user` au chauffeur dont c'est le code. Rejouable : le même code une
        seconde fois rend le même parrainage (réseau intermittent, l'app renvoie sa requête)."""
        if client_user._babana_role() != "client":
            raise ReferralError("REFERRAL_NOT_ALLOWED", "un compte chauffeur n'a pas de parrain", 403)
        partner = client_user.partner_id
        code = referral_rules.normalize_code(raw_code)
        driver = self.env["babana.driver"].sudo().search([("referral_code", "=", code)], limit=1) if code else None
        existing = self.sudo().search([("client_partner_id", "=", partner.id)], limit=1)
        if existing:
            if driver and existing.driver_id == driver:
                return existing
            raise ReferralError("REFERRAL_ALREADY_LINKED", "ce compte a déjà un parrain", 409)
        if not driver or driver.state != "approved":
            raise ReferralError("REFERRAL_CODE_UNKNOWN", "code de parrainage inconnu", 404)
        if not self._babana_can_link(client_user):
            raise ReferralError("REFERRAL_WINDOW_CLOSED", "le code ne peut plus être ajouté à ce compte", 409)
        return self.sudo().create({"driver_id": driver.id, "client_partner_id": partner.id, "code": code})

    @api.model
    def _babana_link_deadline(self, client_user):
        return client_user.create_date + timedelta(days=referral_rules.link_window_days(self.env))

    @api.model
    def _babana_can_link(self, client_user):
        """Un client nouveau : inscrit depuis moins de N jours, et sans course réglée -- sa première
        course réglée est ce que la prime récompense, elle ne peut pas déjà avoir eu lieu."""
        if fields.Datetime.now() > self._babana_link_deadline(client_user):
            return False
        settled = self.env["babana.ride"].sudo().search_count(
            [("client_id", "=", client_user.partner_id.id), ("state", "=", "settled")], limit=1
        )
        return not settled

    # --- Prime (dans la transaction de l'encaissement) -----------------------------------------------

    @api.model
    def _babana_reward_on_settle(self, ride):
        """Appelé par `action_settle`, dans son savepoint : un échec ici défait l'encaissement
        entier. Rend le parrainage récompensé, ou un ensemble vide.

        Rien si : le client n'a pas de parrainage en attente ; le chauffeur de la course est le
        parrain (la prime attend alors une course avec un autre chauffeur) ; la prime réglée est
        nulle (programme en pause -- le parrainage reste en attente)."""
        pending = self.sudo().search(
            [("client_partner_id", "=", ride.client_id.id), ("state", "=", "pending")], limit=1
        )
        if not pending or pending.driver_id == ride.driver_id:
            return self.browse()
        amount = referral_rules.reward_amount(self.env)
        if amount <= 0:
            return self.browse()
        movement = self.env["babana.driver.wallet.movement"].sudo().create(
            {
                "driver_id": pending.driver_id.id,
                "movement_type": "referral",
                "amount": amount,
                "ride_id": ride.id,
                "note": "Parrainage de %s" % (pending.client_partner_id.babana_phone or pending.client_partner_id.display_name),
            }
        )
        pending.with_context(**{_TRANSITION_CONTEXT: True}).write(
            {
                "state": "rewarded",
                "reward_ride_id": ride.id,
                "reward_movement_id": movement.id,
                "rewarded_at": fields.Datetime.now(),
            }
        )
        return pending

    # --- Annulation (back-office) --------------------------------------------------------------------

    def action_cancel(self):
        """Un parrainage frauduleux ou erroné, avant sa prime. Une prime déjà versée se corrige
        par un ajustement du solde, comme toute écriture du journal."""
        for record in self:
            if record.state != "pending":
                raise UserError("Seul un parrainage en attente s'annule ; une prime versée se corrige par un ajustement du solde.")
            if not (record.cancel_reason or "").strip():
                raise UserError("Indiquez le motif d'annulation.")
            record.with_context(**{_TRANSITION_CONTEXT: True}).write(
                {"state": "cancelled", "cancelled_by_id": self.env.uid}
            )
            record.driver_id.message_post(
                body="Parrainage de %s annulé : %s" % (record.client_partner_id.display_name, record.cancel_reason)
            )
        return True


class BabanaDriverReferral(models.Model):
    """Le code de parrainage du chauffeur et ses chiffres, pour le back-office et l'app."""

    _inherit = "babana.driver"

    referral_code = fields.Char(
        string="Code de parrainage", readonly=True, copy=False, index=True,
        help="Donné par le chauffeur aux clients qu'il fait inscrire. Six caractères, sans 0, O, 1, I ni L.",
    )
    referral_ids = fields.One2many("babana.referral", "driver_id", string="Parrainages", readonly=True)
    referral_count = fields.Integer(string="Clients parrainés", compute="_compute_referral_stats")
    referral_pending_count = fields.Integer(string="Parrainages en attente", compute="_compute_referral_stats")
    referral_rewarded_count = fields.Integer(string="Parrainages récompensés", compute="_compute_referral_stats")
    referral_earned = fields.Monetary(
        string="Primes de parrainage gagnées", compute="_compute_referral_stats", currency_field="currency_id"
    )

    _sql_constraints = [
        ("babana_driver_referral_code_unique", "unique(referral_code)", "Collision de code de parrainage."),
    ]

    def init(self):
        """Un code pour chaque chauffeur qui n'en a pas (base déjà peuplée à la mise à jour du
        module). La colonne naît vide : la contrainte d'unicité tolère les NULL, puis chaque ligne
        reçoit un code distinct -- jamais un `default` évalué une seule fois pour toute la table
        (D52)."""
        super().init()
        self.env.cr.execute("SELECT id FROM babana_driver WHERE referral_code IS NULL")
        for (driver_id,) in self.env.cr.fetchall():
            self.env.cr.execute(
                "UPDATE babana_driver SET referral_code = %s WHERE id = %s", (self._babana_new_referral_code(), driver_id)
            )

    @api.model
    def _babana_new_referral_code(self):
        while True:
            code = referral_rules.generate_code()
            self.env.cr.execute("SELECT 1 FROM babana_driver WHERE referral_code = %s", (code,))
            if not self.env.cr.fetchone():
                return code

    @api.model_create_multi
    def create(self, vals_list):
        for vals in vals_list:
            if not vals.get("referral_code"):
                vals["referral_code"] = self._babana_new_referral_code()
        return super().create(vals_list)

    def _compute_referral_stats(self):
        groups = self.env["babana.referral"].sudo()._read_group(
            [("driver_id", "in", self.ids)], ["driver_id", "state"], ["__count", "reward_amount:sum"]
        )
        stats = {}
        for driver, state, count, amount in groups:
            stats.setdefault(driver.id, {})[state] = (count, amount or 0)
        for record in self:
            mine = stats.get(record.id, {})
            record.referral_pending_count = mine.get("pending", (0, 0))[0]
            record.referral_rewarded_count = mine.get("rewarded", (0, 0))[0]
            record.referral_count = sum(count for count, _amount in mine.values())
            record.referral_earned = mine.get("rewarded", (0, 0))[1]

    def _babana_push_referral_reward(self, referral):
        """Le parrain l'apprend app fermée. Au commit, sur un fil de fond (`push.py`) : appelé
        après le savepoint de l'encaissement, jamais dedans (D33)."""
        self.ensure_one()
        if not self.user_id:
            return
        # Aucun montant dans le texte : l'écran verrouillé est lisible par un tiers (L7-02).
        language = i18n.language_of_user(self.user_id)
        push.notify_users_async(
            self.env,
            self.user_id,
            push.PushMessage(
                title=i18n.tr(language, "Prime de parrainage"),
                body=i18n.tr(
                    language,
                    "Un client que vous avez parrainé a fait sa première course : votre prime est sur votre solde.",
                ),
                data={"type": "referral", "event": "rewarded"},
                collapse_key="babana-referral-%s" % referral.id,
            ),
        )

    def action_open_referrals(self):
        self.ensure_one()
        return {
            "type": "ir.actions.act_window",
            "name": "Parrainages de %s" % self.display_name,
            "res_model": "babana.referral",
            "view_mode": "list,form",
            "domain": [("driver_id", "=", self.id)],
        }
