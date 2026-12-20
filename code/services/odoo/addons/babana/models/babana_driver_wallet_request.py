# Demandes de recharge et de retrait du solde, faites par le chauffeur depuis l'app (28 novembre,
# arbitrage du maître d'ouvrage : « le chauffeur demande, l'agence valide »).
#
# Une demande ne bouge pas le solde. Elle dit au back-office qu'un chauffeur va passer à l'agence
# pour déposer ou retirer des espèces. Le solde ne change qu'à la validation par un gestionnaire,
# quand l'argent change de mains : elle crée le mouvement (`topup` ou `withdrawal`) avec le numéro
# du reçu, comme la recharge saisie directement au back-office.
#
# Le retrait est borné par les fonds disponibles, calculés ici et nulle part ailleurs
# (invariant 3) : le solde, moins les retraits déjà demandés, sans descendre sous le solde
# minimum qui permet de passer en ligne (ni sous zéro quand ce minimum est négatif : un découvert
# autorisé ne se retire pas en espèces).
#
# Invariant 1 : une écriture par décision humaine (la demande, puis la validation ou le refus).
from __future__ import annotations

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..services import i18n, push


def _iso(value):
    # Import tardif : les contrôleurs importent ce module.
    from ..controllers import _common

    return _common.iso_datetime(value)

REQUEST_TYPES = [
    ("topup", "Recharge"),
    ("withdrawal", "Retrait"),
]

STATES = [
    ("pending", "En attente"),
    ("done", "Effectuée"),
    ("rejected", "Refusée"),
]

# Même discipline que le parrainage : l'état ne change que par les méthodes de ce fichier.
_TRANSITION_CONTEXT = "babana_wallet_request_transition"

# Les plus récentes, renvoyées avec le solde (GET /drivers/me/wallet).
APP_LIST_LIMIT = 10


class WalletRequestError(UserError):
    """Refus d'une demande, avec son code du catalogue C-01 (contrôleur : `code`, statut)."""

    def __init__(self, code: str, message: str, status: int):
        super().__init__(message)
        self.code = code
        self.status = status


class BabanaDriverWalletRequest(models.Model):
    _name = "babana.driver.wallet.request"
    _description = "Demande de recharge ou de retrait du solde"
    _order = "create_date desc, id desc"

    driver_id = fields.Many2one("babana.driver", string="Chauffeur", required=True, index=True, ondelete="restrict", readonly=True)
    request_type = fields.Selection(REQUEST_TYPES, string="Type", required=True, readonly=True)
    amount = fields.Monetary(string="Montant", currency_field="currency_id", required=True, readonly=True)
    currency_id = fields.Many2one("res.currency", required=True, readonly=True, default=lambda self: self.env.ref("base.XAF"))
    state = fields.Selection(STATES, string="État", required=True, default="pending", readonly=True, index=True)
    movement_id = fields.Many2one(
        "babana.driver.wallet.movement", string="Mouvement du solde", readonly=True, ondelete="restrict"
    )
    reference = fields.Char(related="movement_id.reference", string="Numéro du reçu")
    processed_at = fields.Datetime(string="Traitée le", readonly=True)
    processed_by_id = fields.Many2one("res.users", string="Traitée par", readonly=True)
    reject_reason = fields.Text(string="Motif du refus", readonly=True)

    @api.depends("request_type", "amount", "driver_id")
    def _compute_display_name(self):
        labels = dict(REQUEST_TYPES)
        for record in self:
            record.display_name = "%s de %s FCFA -- %s" % (
                labels.get(record.request_type, ""),
                int(record.amount or 0),
                record.driver_id.display_name or "",
            )

    @api.constrains("amount")
    def _check_amount(self):
        for record in self:
            if record.amount <= 0:
                raise ValidationError("Le montant d'une demande est positif.")

    @api.constrains("state", "movement_id", "reject_reason")
    def _check_outcome(self):
        for record in self:
            if record.state == "done" and not record.movement_id:
                raise ValidationError("Une demande effectuée porte le mouvement du solde qu'elle a créé.")
            if record.state == "rejected" and not (record.reject_reason or "").strip():
                raise ValidationError("Un refus dit pourquoi.")

    def write(self, vals):
        if not self.env.context.get(_TRANSITION_CONTEXT):
            raise UserError("Une demande ne se modifie pas : elle se valide ou se refuse.")
        return super().write(vals)

    def unlink(self):
        raise UserError("Une demande ne se supprime pas : refusez-la en disant pourquoi.")

    # -- Règles, calculées ici seulement ---------------------------------------------------------

    @api.model
    def _babana_available_for_withdrawal(self, driver, excluding=None) -> int:
        """Ce que le chauffeur peut encore demander à retirer. `excluding` : une demande en attente
        à ne pas compter (celle qu'on valide)."""
        Movement = self.env["babana.driver.wallet.movement"]
        domain = [("driver_id", "=", driver.id), ("request_type", "=", "withdrawal"), ("state", "=", "pending")]
        if excluding:
            domain.append(("id", "!=", excluding.id))
        pending = sum(self.sudo().search(domain).mapped("amount"))
        floor = max(Movement._min_balance(), 0)
        return max(0, round(driver.wallet_balance - pending - floor))

    @api.model
    def _babana_wallet_payload(self, driver) -> dict:
        """GET /drivers/me/wallet (DriverWalletResponseSchema) : tout ce que l'écran Solde affiche,
        décidé ici -- l'app ne fait aucune soustraction (invariant 3)."""
        Movement = self.env["babana.driver.wallet.movement"].sudo()
        driver = driver.sudo()
        driver.invalidate_recordset(["wallet_balance"])
        balance = round(driver.wallet_balance)
        minimum = Movement._min_balance()
        movements = Movement.search([("driver_id", "=", driver.id)], limit=20)
        requests = self.sudo().search([("driver_id", "=", driver.id)], limit=APP_LIST_LIMIT)
        return {
            "balance": balance,
            "minimumBalance": minimum,
            "commissionRatePercent": Movement._commission_rate(),
            "availableForWithdrawal": self._babana_available_for_withdrawal(driver),
            "marginBeforeBlock": balance - minimum,
            # Même règle que le refus de passage en ligne (`INSUFFICIENT_BALANCE`, babana_driver.py).
            "blocked": balance <= minimum,
            "movements": [
                {
                    "type": m.movement_type,
                    "amount": round(m.amount),
                    "at": _iso(m.create_date),
                    "rideId": m.ride_id.public_id if m.ride_id else None,
                    "reference": m.reference or None,
                }
                for m in movements
            ],
            "requests": [
                {
                    "id": r.id,
                    "type": r.request_type,
                    "amount": round(r.amount),
                    "state": r.state,
                    "at": _iso(r.create_date),
                    "rejectReason": r.reject_reason or None,
                }
                for r in requests
            ],
        }

    # -- Demande du chauffeur (app) ----------------------------------------------------------------

    @api.model
    def _babana_request(self, driver, request_type, amount):
        if request_type not in dict(REQUEST_TYPES):
            raise WalletRequestError("VALIDATION_ERROR", "type de demande inconnu", 400)
        if not isinstance(amount, int) or isinstance(amount, bool) or amount <= 0:
            raise WalletRequestError("VALIDATION_ERROR", "amount (entier positif) est requis", 400)
        # Une demande en attente par type : le chauffeur passe à l'agence, puis en refait une.
        # C'est aussi ce qui rend un double envoi sans effet, même sans clé d'idempotence.
        if self.sudo().search_count(
            [("driver_id", "=", driver.id), ("request_type", "=", request_type), ("state", "=", "pending")]
        ):
            raise WalletRequestError("WALLET_REQUEST_PENDING", "une demande de ce type est déjà en attente", 409)
        if request_type == "withdrawal" and amount > self._babana_available_for_withdrawal(driver):
            raise WalletRequestError("WALLET_INSUFFICIENT_FUNDS", "montant supérieur aux fonds disponibles", 409)
        request = self.sudo().create({"driver_id": driver.id, "request_type": request_type, "amount": amount})
        request._babana_audit("wallet_request.request")
        driver.sudo().message_post(
            body="%s demandée depuis l'application : %s FCFA." % (dict(REQUEST_TYPES)[request_type], amount)
        )
        return request

    # -- Traitement au back-office -----------------------------------------------------------------

    def _babana_complete(self, reference):
        """L'argent a changé de mains à l'agence : le mouvement est créé, la demande effectuée."""
        self.ensure_one()
        if self.state != "pending":
            raise UserError("Seule une demande en attente se valide.")
        reference = (reference or "").strip()
        if not reference:
            raise UserError("Indiquez le numéro du reçu remis au chauffeur.")
        if self.request_type == "withdrawal":
            # Les fonds ont pu baisser depuis la demande (commissions) : on revérifie, sans compter
            # cette demande elle-même parmi les retraits en attente (jamais « disponible + montant » :
            # le plancher à zéro fausserait la somme).
            available = self._babana_available_for_withdrawal(self.driver_id, excluding=self)
            if self.amount > available:
                raise UserError(
                    "Fonds insuffisants pour ce retrait : %s FCFA disponibles. Refusez la demande ou "
                    "attendez une recharge." % available
                )
        movement = self.env["babana.driver.wallet.movement"].create(
            {
                "driver_id": self.driver_id.id,
                "movement_type": self.request_type,
                "amount": self.amount if self.request_type == "topup" else -self.amount,
                "reference": reference,
            }
        )
        self.with_context(**{_TRANSITION_CONTEXT: True}).write(
            {"state": "done", "movement_id": movement.id, "processed_at": fields.Datetime.now(), "processed_by_id": self.env.uid}
        )
        self.driver_id.message_post(
            body="%s de %s FCFA effectuée (reçu %s)." % (dict(REQUEST_TYPES)[self.request_type], round(self.amount), reference)
        )
        self._babana_audit("wallet_request.complete")
        self._babana_push_outcome()
        return movement

    def _babana_reject(self, reason):
        self.ensure_one()
        if self.state != "pending":
            raise UserError("Seule une demande en attente se refuse.")
        reason = (reason or "").strip()
        if not reason:
            raise UserError("Un refus dit pourquoi.")
        self.with_context(**{_TRANSITION_CONTEXT: True}).write(
            {"state": "rejected", "reject_reason": reason, "processed_at": fields.Datetime.now(), "processed_by_id": self.env.uid}
        )
        self.driver_id.message_post(body="%s refusée : %s" % (dict(REQUEST_TYPES)[self.request_type], reason))
        self._babana_audit("wallet_request.reject")
        self._babana_push_outcome()

    def _babana_audit(self, event):
        """L8-09 : la demande, sa validation et son refus laissent chacun une trace immuable --
        la place qu'occupaient la déclaration et la validation d'une remise de caisse."""
        self.env["babana.audit.log"]._babana_record(
            event=event,
            model_name="babana.driver.wallet.request",
            res_id=self.id,
            record_reference=self.driver_id.display_name,
            after={
                "driver_id": self.driver_id.id,
                "request_type": self.request_type,
                "amount": self.amount,
                "state": self.state,
                "movement_id": self.movement_id.id or None,
                "reject_reason": self.reject_reason or None,
            },
        )

    def _babana_push_outcome(self):
        user = self.driver_id.user_id
        if not user:
            return
        language = i18n.language_of_user(user)
        if self.state == "done":
            title = (
                i18n.tr(language, "Recharge effectuée")
                if self.request_type == "topup"
                else i18n.tr(language, "Retrait effectué")
            )
            body = i18n.tr(language, "Votre solde est à jour.")
        else:
            title = i18n.tr(language, "Demande refusée")
            body = i18n.tr(language, "Ouvrez Solde pour voir le motif.")
        # Aucun montant dans le texte : l'écran verrouillé est lisible par un tiers (L7-02).
        push.notify_users_async(
            self.env,
            user,
            push.PushMessage(
                title=title,
                body=body,
                data={"type": "wallet", "event": self.state},
                collapse_key="babana-wallet-request-%s" % self.id,
            ),
        )

    def action_open_process_wizard(self):
        self.ensure_one()
        return {
            "type": "ir.actions.act_window",
            "name": "Traiter la demande",
            "res_model": "babana.driver.wallet.request.wizard",
            "view_mode": "form",
            "target": "new",
            "context": {"default_request_id": self.id, "default_decision": self.env.context.get("decision", "complete")},
        }


class BabanaDriverWalletRequestWizard(models.TransientModel):
    """Valider (numéro du reçu) ou refuser (motif) une demande du chauffeur."""

    _name = "babana.driver.wallet.request.wizard"
    _description = "Traitement d'une demande de solde"

    request_id = fields.Many2one("babana.driver.wallet.request", required=True, readonly=True)
    decision = fields.Selection([("complete", "Valider"), ("reject", "Refuser")], required=True, default="complete")
    request_type = fields.Selection(related="request_id.request_type")
    amount = fields.Monetary(related="request_id.amount", currency_field="currency_id")
    currency_id = fields.Many2one(related="request_id.currency_id")
    reference = fields.Char(string="Numéro du reçu")
    reason = fields.Text(string="Motif du refus")

    def action_confirm(self):
        self.ensure_one()
        if self.decision == "complete":
            self.request_id._babana_complete(self.reference)
        else:
            self.request_id._babana_reject(self.reason)
        return {"type": "ir.actions.act_window_close"}
