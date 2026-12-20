# Extension de res.users pour l'authentification Google (L1-01, D4).
from __future__ import annotations

import uuid

from odoo import api, fields, models
from odoo.exceptions import UserError

from ..services import i18n

# D45 (amoa/questions/REPONSES-2026-08-29.md §1) : sans ceci, tout compte hérite du fuseau par
# défaut d'Odoo (Europe/Brussels, donnée de démo) -- pour la base de données, chaque chauffeur de
# Douala habite Bruxelles, et toute fenêtre "aujourd'hui" calculée depuis son fuseau (context_today,
# babana_driver.py::_babana_cash_collected_today) se décale d'autant. Paramétrable (invariant 5) :
# le jour où le service dépasse le Cameroun, cette valeur doit changer sans toucher au code.
DEFAULT_ACCOUNT_TZ_PARAM = "babana.default_account_tz"
DEFAULT_ACCOUNT_TZ_FALLBACK = "Africa/Douala"


class AccountIsClient(UserError):
    """Connexion chauffeur (`role=driver`) d'un compte client (18 décembre) -- à traduire en
    ACCOUNT_IS_CLIENT (catalogue C-01, 409) par le contrôleur."""


class ResUsers(models.Model):
    _inherit = "res.users"

    google_sub = fields.Char(
        string="Identifiant Google (sub)",
        index=True,
        copy=False,
        help="Identifiant stable de compte Google (claim 'sub'). Jamais l'email, qui peut "
        "changer côté Google sans que le compte babana ne bouge (L1-01, critère 6).",
    )
    babana_public_id = fields.Char(
        string="Identifiant public babana",
        index=True,
        copy=False,
        default=lambda self: str(uuid.uuid4()),
        help="Identifiant exposé aux apps mobiles (UserIdSchema, C-01) — jamais l'identifiant "
        "Odoo interne, séquentiel et devinable.",
    )
    _sql_constraints = [
        (
            "babana_google_sub_unique",
            "unique(google_sub)",
            "Ce compte Google est déjà rattaché à un autre utilisateur babana.",
        ),
        (
            "babana_public_id_unique",
            "unique(babana_public_id)",
            "Collision d'identifiant public babana — ne devrait jamais se produire (UUID).",
        ),
    ]

    @api.model
    def _babana_find_or_create_from_google(self, *, sub, email, name, role, ip_address=None):
        """Retrouve un compte babana par `sub`, ou en crée un (L1-01, critères 1 et 6).

        Le rôle n'est plus stocké (L1-03R, `amoa/questions/L1-03R.md`) : il se lit désormais par
        l'existence d'un `babana.driver` rattaché (`_babana_role`), pas par une copie sur
        l'utilisateur. Un compte déjà existant conserve donc son rôle d'origine, sans qu'il faille
        rien figer explicitement à la création — un compte ne change pas de nature après coup, à
        l'image de l'irréversibilité des transitions de `babana.ride`. Un compte client appelé
        avec `role=driver` est refusé (`_babana_check_sign_in_role`, 18 décembre).

        `ip_address` (L1-01, critère 10) n'est utilisée que pour la limitation de débit sur la
        création d'une candidature chauffeur -- ignorée pour un compte existant ou un rôle client.
        """
        existing = self.sudo().search([("google_sub", "=", sub)], limit=1)
        if existing:
            return existing._babana_check_sign_in_role(role)

        if role == "driver":
            # Avant toute écriture : un abus déjà commis (compte créé) n'a plus besoin d'être
            # bloqué, seule la prévention compte (L1-01, critère 10).
            self.env["babana.driver"]._check_candidacy_rate_limit(ip_address)

        return self._babana_create_account(
            login=f"google:{sub}",
            name=name,
            email=email,
            role=role,
            ip_address=ip_address,
            user_vals={"google_sub": sub},
            client_partner_vals={"babana_google_sub": sub},
        )

    @api.model
    def _babana_find_or_create_from_phone(self, *, phone, role, ip_address=None, language=None):
        """Retrouve le compte dont `phone` est le numéro vérifié, ou en crée un. Appelé
        uniquement après une confirmation OTP réussie : le numéro est donc déjà vérifié, et il est
        posé sur le partenaire dès la création (clients comme chauffeurs -- `res.users` crée
        toujours son partenaire). Un compte existant garde son rôle d'origine ; un compte client
        est refusé à la connexion chauffeur (`_babana_check_sign_in_role`)."""
        partner = self.env["res.partner"].sudo().search([("babana_phone", "=", phone)], limit=1)
        if partner:
            user = partner.user_ids[:1]
            if user:
                return user._babana_check_sign_in_role(role)
        if role == "driver":
            self.env["babana.driver"]._check_candidacy_rate_limit(ip_address)
        user = self._babana_create_account(
            login=f"phone:{phone}",
            name=phone,
            email=False,
            role=role,
            ip_address=ip_address,
        )
        user.partner_id.sudo().write(
            {
                "babana_phone": phone,
                "babana_phone_verified": True,
                "babana_phone_verified_at": fields.Datetime.now(),
                # I18N-EN : la langue du téléphone qui a créé le compte. Un compte existant garde
                # la sienne (retour plus haut).
                "babana_language": i18n.normalize(language),
            }
        )
        return user

    @api.model
    def _babana_create_account(
        self, *, login, name, email, role, ip_address, user_vals=None, client_partner_vals=None
    ):
        """Création d'un compte babana, commune à tous les modes d'identification : seuls le
        `login` et les champs d'identité (`user_vals` sur le compte, `client_partner_vals` sur le
        partenaire d'un client) changent d'un mode à l'autre."""
        user_vals = user_vals or {}
        client_partner_vals = client_partner_vals or {}
        portal_group = self.env.ref("base.group_portal")
        # self.env.company résout via self.env.user.company_id -- vide sous auth='none', qui
        # lie la requête à uid=None (ir_http._auth_method_none). base.main_company est résolu
        # par xmlid, indépendamment de l'utilisateur courant.
        company = self.env.ref("base.main_company")
        vals = {
            "name": name or email or "Utilisateur babana",
            "login": login,
            "email": email,
            **user_vals,
            "tz": self.env["ir.config_parameter"]
            .sudo()
            .get_param(DEFAULT_ACCOUNT_TZ_PARAM, DEFAULT_ACCOUNT_TZ_FALLBACK),
            "company_id": company.id,
            "company_ids": [(6, 0, [company.id])],
            # Aucun groupe métier (L0-02) : les droits passent exclusivement par les règles
            # d'enregistrement (L8-01). group_portal est l'idiome Odoo pour un compte qui
            # s'authentifie sans jamais accéder au back-office.
            "groups_id": [(6, 0, [portal_group.id])],
        }
        user = self.sudo().with_context(no_reset_password=True).create(vals)

        if role == "client":
            # res.users crée automatiquement son partner_id (mécanisme natif Odoo) ; L1-04
            # marque ce partenaire comme client babana et y reporte le sub Google, pour que le
            # client soit retrouvable depuis la facturation (account.move, L4-06) sans passer
            # par le compte de connexion.
            user.partner_id.sudo().write(
                {"babana_is_customer": True, **client_partner_vals}
            )
        elif role == "driver":
            # L1-03R2 (correction du 13 août -- amoa/questions/REPONSES-2026-08-13.md) : un
            # sign-in chauffeur crée une candidature, jamais une fiche hr.employee -- la version
            # L1-03R de ce bloc créait les deux, ouvrant une porte de pollution RH et de spam
            # (n'importe quel compte Google avec role=driver faisait naître un employé). state
            # par défaut 'pending', employee_id vide : c'est L1-06 (hors de ce lot), la
            # validation du dossier par un gestionnaire, qui crée ou rattache la fiche RH --
            # seul endroit du système où cette écriture a désormais lieu.
            self.env["babana.driver"].sudo().create(
                {"user_id": user.id, "signup_ip_address": ip_address}
            )

        return user

    def _babana_check_sign_in_role(self, role):
        """Un compte existant garde son rôle d'origine (L1-03R) : un compte client qui se connecte
        avec `role=driver` (l'app Babana Pro) est refusé (18 décembre) plutôt que de recevoir une
        session client dans l'app chauffeur, où chaque dépôt de pièce lui répondait « ce compte
        n'est pas un compte chauffeur » sans qu'il puisse le comprendre. Pas de candidature
        rattachée au compte client : un même compte client et chauffeur n'est pas prévu
        (`_babana_role`). Un compte chauffeur, lui, se connecte depuis les deux apps comme avant."""
        self.ensure_one()
        if role == "driver" and self._babana_role() == "client":
            raise AccountIsClient("compte client : connexion chauffeur refusée")
        return self

    def _babana_role(self):
        """Rôle babana de ce compte -- dérivé, jamais stocké (L1-03R).

        Un `babana.driver` rattaché signale un compte chauffeur ; à défaut, un compte babana est
        toujours un compte client. Remplace le champ-pont `babana_role` de L1-01.
        """
        self.ensure_one()
        if self.env["babana.driver"].sudo().search_count([("user_id", "=", self.id)]):
            return "driver"
        return "client"

    def _babana_driver(self):
        """Fiche `babana.driver` rattachée à ce compte, vide si aucune (L1-03R)."""
        self.ensure_one()
        return self.env["babana.driver"].sudo().search([("user_id", "=", self.id)], limit=1)

    # Nom donné par le client (11 décembre) : bornes de `SetMyNameRequestSchema`
    # (packages/contracts/src/http/auth.ts), le même contrat des deux côtés.
    _BABANA_NAME_MIN_LENGTH = 2
    _BABANA_NAME_MAX_LENGTH = 60

    def _babana_name_required(self) -> bool:
        """Le client n'a pas encore donné son nom (11 décembre) : un compte créé par téléphone
        porte son numéro pour nom (`_babana_find_or_create_from_phone`). Jamais pour un chauffeur,
        dont le nom vient du dossier."""
        self.ensure_one()
        if self._babana_role() == "driver":
            return False
        name = (self.name or "").strip()
        phone = (self.partner_id.sudo().babana_phone or "").strip()
        return not name or (bool(phone) and name == phone)

    @classmethod
    def _babana_clean_name(cls, value):
        """Le nom tel qu'il sera gardé, ou None s'il n'en est pas un : coupé de ses espaces de
        bord, dans les bornes, au moins une lettre -- un numéro de téléphone n'est pas un nom."""
        if not isinstance(value, str):
            return None
        name = value.strip()
        if not cls._BABANA_NAME_MIN_LENGTH <= len(name) <= cls._BABANA_NAME_MAX_LENGTH:
            return None
        if not any(char.isalpha() for char in name):
            return None
        return name

    def _babana_set_client_name(self, name):
        """Le client donne son nom : une écriture, sur son geste (invariant 1)."""
        self.ensure_one()
        self.sudo().write({"name": name})

    def _babana_photo_url(self):
        """La photo du profil (13 décembre) : pour un chauffeur, la dernière validée par l'agence
        (celle que voient ses clients) ; pour un client, celle qu'il a donnée. `None` sinon."""
        self.ensure_one()
        if self._babana_role() == "driver":
            driver = self._babana_driver()
            return driver._babana_photo_url() if driver else None
        return self.partner_id._babana_photo_url()
