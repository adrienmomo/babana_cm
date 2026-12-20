# Extension de res.partner pour le client (L1-04). Pas de modèle séparé : la facturation Odoo
# (account.move, L4-06) attend un res.partner ; un modèle parallèle imposerait une
# synchronisation qui dérivera.
from __future__ import annotations

from odoo import api, fields, models
from odoo.exceptions import ValidationError

from ..services import i18n, storage

# États d'une course où client et chauffeur sont réellement réunis -- doit rester aligné sur
# babana_ride.py::TOGETHER_STATES (le chauffeur joint son passager pendant la course, plus
# après). Recopié plutôt qu'importé : ce module est chargé avant babana_ride, et la règle
# d'enregistrement L8-01 qui s'appuie sur ce champ doit pouvoir être relue seule.
_RIDE_TOGETHER_STATES = ("assigned", "in_progress")

# Durée de vie de l'URL signée de la photo du client (13 décembre) : son profil, et le chauffeur de
# sa course. Même durée par défaut que celle de la photo du chauffeur
# (babana.driver_photo_url_ttl_seconds) -- une course tient dans l'heure, l'app relit l'adresse
# après une coupure.
CLIENT_PHOTO_URL_TTL_SECONDS_PARAM = "babana.client_photo_url_ttl_seconds"
CLIENT_PHOTO_URL_TTL_SECONDS_DEFAULT = 3600


class ResPartner(models.Model):
    _inherit = "res.partner"

    babana_is_customer = fields.Boolean(
        string="Client babana",
        default=False,
        copy=False,
        help="Vrai pour un partenaire créé via /auth/google avec role=client (L1-01).",
    )
    babana_direct_client = fields.Boolean(
        string="Client direct",
        default=False,
        copy=False,
        index=True,
        help="Personne prise en charge dans la rue par un chauffeur, sans l'application (course "
        "directe, 27 novembre) : un partenaire par course, au nom que le chauffeur a saisi. "
        "Jamais un compte : ni téléphone, ni connexion, ni note.",
    )
    babana_google_sub = fields.Char(
        string="Identifiant Google (sub)",
        index=True,
        copy=False,
        help="Miroir de res.users.google_sub côté partenaire, pour retrouver le client sans "
        "passer par le compte de connexion (facturation, back-office).",
    )
    babana_photo_key = fields.Char(
        string="Photo de profil (clé de stockage)",
        readonly=True,
        copy=False,
        help="Photo de profil donnée par le client depuis l'app (13 décembre, POST /me/photo) : "
        "clé de l'objet dans le compartiment privé, jamais exposée telle quelle -- l'app et le "
        "chauffeur de sa course n'en reçoivent qu'une URL signée à durée limitée "
        "(babana.client_photo_url_ttl_seconds).",
    )
    babana_phone = fields.Char(
        string="Numéro vérifié (E.164)",
        index=True,
        copy=False,
        readonly=True,
        help="Numéro de téléphone au format international (+237...), renseigné UNIQUEMENT par une "
        "vérification OTP réussie (L1-09). Un numéro en cours de vérification vit dans "
        "babana.phone.verification, jamais ici : c'est ce qui permet une unicité simple, deux "
        "comptes ne partageant jamais un numéro vérifié (PHONE_ALREADY_VERIFIED).",
    )
    babana_phone_verified = fields.Boolean(
        string="Numéro vérifié",
        default=False,
        copy=False,
        help="Vrai si et seulement si babana_phone est renseigné (L1-09, OTP unique dans la vie "
        "du compte). Seule porte d'écriture : babana.phone.verification.",
    )
    babana_language = fields.Selection(
        i18n.LANGUAGE_SELECTION,
        string="Langue de l'app",
        default=i18n.DEFAULT_LANGUAGE,
        copy=False,
        help="Langue choisie dans l'app (I18N-EN) : celle de ses écrans, de ses notifications et de "
        "ses SMS. Le back-office reste en français.",
    )
    babana_phone_verified_at = fields.Datetime(
        string="Numéro vérifié le",
        copy=False,
        readonly=True,
    )
    babana_rides_count = fields.Integer(
        string="Nombre de courses",
        compute="_compute_babana_rides_count",
    )
    # babana_emergency_contact : défini avec les contacts de confiance (babana_trusted_contact.py,
    # 20 décembre) -- le premier d'entre eux.

    # Notes reçues de ses chauffeurs (babana.client.rating, 2 novembre) -- même lecture que
    # babana.driver.rating_avg/rating_count : le seuil « nouveau » s'applique à l'affichage.
    babana_client_rating_avg = fields.Float(
        string="Note moyenne (client)",
        compute="_compute_babana_client_rating",
        help="Moyenne des notes données par les chauffeurs (1 à 5). 0 sans aucun avis.",
    )
    babana_client_rating_count = fields.Integer(
        string="Nombre d'avis (client)",
        compute="_compute_babana_client_rating",
    )

    _sql_constraints = [
        (
            "babana_partner_google_sub_unique",
            "unique(babana_google_sub)",
            "Ce compte Google est déjà rattaché à un autre client babana.",
        ),
        (
            "babana_partner_phone_unique",
            "unique(babana_phone)",
            "Ce numéro est déjà vérifié sur un autre compte babana.",
        ),
    ]

    @api.constrains("babana_phone", "babana_phone_verified")
    def _check_babana_phone_consistency(self):
        for record in self:
            if bool(record.babana_phone) != bool(record.babana_phone_verified):
                raise ValidationError(
                    "babana_phone_verified doit valoir vrai exactement quand babana_phone est "
                    "renseigné."
                )

    def _compute_babana_client_rating(self):
        groups = self.env["babana.client.rating"].sudo()._read_group(
            [("client_id", "in", self.ids)], ["client_id"], ["rating:avg", "__count"]
        )
        by_client = {client.id: (average, count) for client, average, count in groups}
        for record in self:
            average, count = by_client.get(record.id, (0.0, 0))
            record.babana_client_rating_avg = average or 0.0
            record.babana_client_rating_count = count

    def _compute_babana_rides_count(self):
        for record in self:
            record.babana_rides_count = self.env["babana.ride"].search_count(
                [("client_id", "=", record.id)]
            )

    # --- L8-01, la règle la plus délicate : le chauffeur joint son passager pendant la course,
    #     jamais après ------------------------------------------------------------------------
    babana_reachable_by_current_driver = fields.Boolean(
        string="Joignable par le chauffeur courant",
        compute="_compute_babana_reachable_by_current_driver",
        search="_search_babana_reachable_by_current_driver",
        help="Vrai si l'utilisateur connecté est le chauffeur d'une course ACTIVE "
        "(assigned/in_progress) dont ce partenaire est le client. Sert uniquement de domaine à "
        "la règle d'enregistrement res.partner de L8-01 -- jamais affiché. Le calcul est lié à "
        "une seule et même course : un chauffeur qui a terminé une course avec ce client, puis "
        "en a une autre active avec un client différent, ne rend pas ce premier client "
        "joignable (le piège d'une règle écrite en deux conditions indépendantes).",
    )

    @api.depends_context("uid")
    def _compute_babana_reachable_by_current_driver(self):
        reachable = self.env["res.partner"].browse(
            self._babana_partners_reachable_by_driver_user(self.env.uid)
        )
        for record in self:
            record.babana_reachable_by_current_driver = record in reachable

    def _search_babana_reachable_by_current_driver(self, operator, value):
        if operator not in ("=", "!=") or not isinstance(value, bool):
            raise ValueError("babana_reachable_by_current_driver : seul `= True/False` est géré")
        ids = self._babana_partners_reachable_by_driver_user(self.env.uid)
        positive = (operator == "=") == bool(value)
        return [("id", "in" if positive else "not in", ids)]

    @api.model
    def _babana_partners_reachable_by_driver_user(self, user_id):
        """Partenaires clients d'une course active conduite par `user_id`. `sudo()` : ce lookup
        alimente la règle d'enregistrement, il ne doit pas être filtré par elle.

        Aucune condition sur `driver_id.state` (D55, amoa/questions/REPONSES-2026-09-08.md §3) :
        un chauffeur suspendu en plein trajet doit pouvoir joindre son passager -- « sa course
        en cours » reste lisible, la suspension n'agit que sur la disponibilité future. La
        fenêtre temporelle tient déjà entièrement à `state in (assigned, in_progress)`."""
        rides = self.env["babana.ride"].sudo().search(
            [
                ("state", "in", list(_RIDE_TOGETHER_STATES)),
                ("driver_id.user_id", "=", user_id),
            ]
        )
        return rides.client_id.ids

    def _babana_photo_url(self):
        """URL signée à durée limitée de la photo du client, `None` s'il n'en a pas donné -- ou si
        le stockage ne répond pas : une photo absente dégrade l'affichage, jamais la course."""
        self.ensure_one()
        key = self.sudo().babana_photo_key
        if not key:
            return None
        ttl = int(
            self.env["ir.config_parameter"].sudo().get_param(CLIENT_PHOTO_URL_TTL_SECONDS_PARAM, CLIENT_PHOTO_URL_TTL_SECONDS_DEFAULT)
        )
        try:
            return storage.generate_signed_url(key, ttl_seconds=ttl)
        except Exception:  # noqa: BLE001 -- voir la docstring
            return None

    def _babana_set_photo(self, data: bytes, mime_type: str, filename: str):
        """Le client change sa photo (13 décembre) : le fichier sur le stockage privé, puis une
        écriture, sur son geste (invariant 1). Elle vaut tout de suite -- la photo d'un client n'est
        montrée qu'à lui et au chauffeur de sa course. L'ancien objet reste sur le stockage, comme
        les pièces remplacées d'un chauffeur ; plus rien ne le désigne."""
        self.ensure_one()
        key = storage.build_client_photo_key(self.id, filename)
        storage.upload(key, data, mime_type)
        self.sudo().write({"babana_photo_key": key})
