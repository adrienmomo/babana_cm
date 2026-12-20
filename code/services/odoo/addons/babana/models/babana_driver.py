# Chauffeur salarié (L1-03, D5). Rattaché à hr.employee : ce n'est pas un partenaire externe,
# c'est un employé de l'entreprise dont l'application est un outil de travail.
#
# employee_id est facultatif tant que state vaut 'pending' (L1-03R2, correction du 13 août --
# amoa/questions/REPONSES-2026-08-13.md) : un sign-in chauffeur crée une candidature, pas un
# employé. L'approbation (L1-06, hors de ce lot) est le seul endroit qui crée ou rattache la
# fiche hr.employee -- la contrainte ci-dessous rend l'obligation réelle à partir de 'approved'.
from __future__ import annotations

import uuid
from datetime import datetime, time, timedelta

import pytz

from odoo import api, fields, models
from odoo.exceptions import UserError, ValidationError

from ..services import i18n, priority, realtime_client, storage
from .res_users import DEFAULT_ACCOUNT_TZ_FALLBACK, DEFAULT_ACCOUNT_TZ_PARAM

# Durée de vie de l'URL signée de la photo de profil (15 novembre). Le service temps réel relit les
# profils toutes les 30 s (DRIVER_PROFILE_CACHE_TTL_SECONDS) ; une heure laisse au client le temps
# de charger l'image même après une coupure, sans en faire une adresse durable. Même durée pour la
# photo que le chauffeur voit sur son propre profil (13 décembre).
PHOTO_URL_TTL_SECONDS_PARAM = "babana.driver_photo_url_ttl_seconds"
PHOTO_URL_TTL_SECONDS_DEFAULT = 3600

# Nombre de barres de chaque vue de l'activité (GET /drivers/me/activity) : 7 jours, 7 semaines,
# 7 mois -- une constante d'affichage (« les sept derniers jours »), pas un réglage métier.
ACTIVITY_BUCKETS = 7
# Courses listées sous le graphique pour la période choisie (« Ma caisse », 29 novembre) : un mois
# chargé tient sous ce plafond ; au-delà, la liste dit qu'elle est tronquée (`truncated`).
ACTIVITY_RIDES_LIMIT = 200
ACTIVITY_VIEWS = ("day", "week", "month")

# L1-01, critère 10 : limitation de débit sur la création de candidature -- par adresse IP, le
# vecteur concret décrit par la spécification (« n'importe quel compte Google appelant
# /auth/google avec role=driver »). Valeurs paramétrables (invariant 5), jamais codées en dur
# dans la vérification elle-même.
DRIVER_CANDIDACY_RATE_LIMIT_MAX_PARAM = "babana.driver_candidacy_rate_limit_max"
DRIVER_CANDIDACY_RATE_LIMIT_MAX_FALLBACK = 5
DRIVER_CANDIDACY_RATE_LIMIT_WINDOW_MINUTES_PARAM = (
    "babana.driver_candidacy_rate_limit_window_minutes"
)
DRIVER_CANDIDACY_RATE_LIMIT_WINDOW_MINUTES_FALLBACK = 60


class DriverCandidacyRateLimited(UserError):
    """Trop de candidatures chauffeur depuis la même adresse (L1-01, critère 10) -- à traduire
    en RATE_LIMITED (catalogue C-01, 429) par le contrôleur."""


class BabanaDriver(models.Model):
    _name = "babana.driver"
    _inherit = ["mail.thread"]
    _description = "Chauffeur salarié (L1-03)"

    motorcycle_id = fields.Many2one(
        "babana.motorcycle",
        string="Moto affectée",
        compute="_compute_motorcycle_id",
        search="_search_motorcycle_id",
        help="Affectation courante (L1-07). Miroir calculé de babana.motorcycle.driver_id, seule "
        "source écrite de la relation, pour qu'une affectation ne puisse jamais diverger entre "
        "les deux sens. L'historique complet des affectations vit dans babana.assignment "
        "(L1-08). `search` : permet le filtre « sans moto affectée » de la vue back-office "
        "(L9-01), le champ n'étant pas stocké.",
    )

    employee_id = fields.Many2one(
        "hr.employee",
        string="Employé",
        index=True,
        ondelete="restrict",
        help="Rattachement salarié (D5) : le chauffeur est un employé, pas un partenaire. "
        "Facultatif tant que state vaut 'pending' -- une candidature n'est pas encore un "
        "employé (L1-03R2) ; obligatoire dès 'approved' (contrainte ci-dessous).",
    )
    user_id = fields.Many2one(
        "res.users",
        string="Compte de connexion",
        index=True,
        ondelete="restrict",
    )
    signup_ip_address = fields.Char(
        string="Adresse IP d'inscription",
        help="Capturée à la création de la candidature (L1-01, critère 10), pour la limitation "
        "de débit et l'investigation d'abus. Jamais utilisée à d'autres fins.",
    )
    public_id = fields.Char(
        string="Identifiant public",
        index=True,
        copy=False,
        default=lambda self: str(uuid.uuid4()),
        help="Identifiant exposé à l'API mobile (DriverIdSchema, C-01, L4-03) -- jamais "
        "l'identifiant Odoo interne. Même idée que res.users.babana_public_id (L1-01) et "
        "babana.ride.public_id (L4-03).",
    )
    # Un appareil par chauffeur (15 novembre) : la famille de jetons ouverte par la dernière
    # connexion. Un jeton d'accès d'une autre session est refusé (SESSION_REPLACED). Vide tant que
    # le chauffeur ne s'est pas reconnecté depuis ce changement : ses jetons restent acceptés.
    # Hors ligne imposé par le serveur (15 novembre : selfie refusé ou dû, solde, pièce expirée) :
    # retiré des propositions tout de suite, hors ligne dès qu'aucune course n'est en cours. Levé
    # quand le chauffeur repasse en ligne en remplissant de nouveau toutes les conditions.
    compliance_hold = fields.Boolean(readonly=True, copy=False)
    active_session_id = fields.Char(readonly=True, copy=False, groups="base.group_system")

    state = fields.Selection(
        [
            ("pending", "En attente"),
            ("approved", "Approuvé"),
            ("rejected", "Rejeté"),
            ("suspended", "Suspendu"),
        ],
        string="État",
        default="pending",
        required=True,
    )
    rejection_reason = fields.Text(
        string="Motif de rejet ou de suspension",
        help="Motif de la dernière décision négative sur le dossier (rejet L1-06, ou "
        "suspension). Voyage jusqu'à l'app dans la session "
        "(AuthenticatedUser.driverRejectionReason) pour que l'écran de suivi de dossier (L6-15) "
        "dise pourquoi. Effacé à l'approbation et à la réactivation.",
    )
    is_online = fields.Boolean(string="En ligne", default=False)
    # Suppression du compte (ACCOUNT-DELETION, 20 décembre) : le chauffeur la demande depuis l'app,
    # l'agence la fait (« Supprimer le compte ») une fois la moto rendue et le solde à zéro.
    deletion_requested_at = fields.Datetime(string="Suppression demandée le", readonly=True, copy=False, tracking=True)
    deleted_at = fields.Datetime(string="Compte supprimé le", readonly=True, copy=False)

    # Comptés depuis babana.rating (L4-09). rating_count est le nombre d'avis reçus ; c'est à
    # l'affichage (internal_profiles.py) que le seuil babana.rating_min_count décide si la
    # moyenne est montrée ou si le chauffeur reste « nouveau ».
    rating_avg = fields.Float(
        string="Note moyenne",
        compute="_compute_rating",
        help="Moyenne des notes reçues (1 à 5). 0 quand le chauffeur n'a encore aucun avis.",
    )
    rating_count = fields.Integer(
        string="Nombre d'avis",
        compute="_compute_rating",
    )
    # Priorité à l'affectation (19 novembre, services/priority.py). Les points de course sont le
    # seul élément stocké : la règle « +1 par course terminée sans dépasser le maximum » les rend
    # dépendants de l'ordre des événements. Écrits par les transitions d'expiration et de fin de
    # course seulement (_babana_adjust_ride_points), jamais à la main.
    ride_points = fields.Integer(
        string="Points de course",
        default=lambda self: priority.ride_points_max(self.env),
        readonly=True,
        copy=False,
        help="Un point perdu à chaque proposition expirée, cinq à chaque course acceptée puis annulée "
        "par le chauffeur, un regagné à chaque course terminée (barème par défaut), "
        "entre 0 et le maximum réglé (Paramètres > Babana > Priorité des chauffeurs).",
    )
    approved_at = fields.Datetime(
        string="Approuvé le",
        readonly=True,
        copy=False,
        help="Première approbation du dossier : début de la période « nouveau chauffeur ». Une "
        "réactivation après suspension ne la change pas.",
    )
    priority_movement_ids = fields.One2many(
        "babana.driver.priority.movement", "driver_id", string="Mouvements de points de course", readonly=True
    )
    priority_total = fields.Integer(string="Priorité", compute="_compute_priority")
    priority_max_total = fields.Integer(string="Priorité maximale", compute="_compute_priority")
    priority_new_driver_points = fields.Integer(string="Points « nouveau chauffeur »", compute="_compute_priority")
    priority_new_driver_until = fields.Datetime(string="Nouveau chauffeur jusqu'au", compute="_compute_priority")
    priority_star_points = fields.Integer(string="Points de note", compute="_compute_priority")
    priority_star_average = fields.Float(
        string="Note lissée",
        compute="_compute_priority",
        digits=(3, 2),
        help="Moyenne des avis clients, comptée avec les notes imaginaires de départ : c'est elle "
        "qui décide des points de note.",
    )
    ride_count = fields.Integer(
        string="Nombre de courses",
        compute="_compute_ride_count",
        help="Indicateur d'équité (C2c, L9-08) : détecte les chauffeurs jamais sélectionnés.",
    )
    currency_id = fields.Many2one(
        "res.currency",
        default=lambda self: self.env.company.currency_id.id,
        required=True,
    )
    # Solde (15 novembre) : recharges à l'agence moins commissions de course et retraits.
    # Calculé depuis son journal, jamais écrit directement. Depuis le 29 novembre, c'est le seul
    # compte du chauffeur : l'encaisse à remettre (D8) a été retirée.
    wallet_movement_ids = fields.One2many("babana.driver.wallet.movement", "driver_id", string="Mouvements du solde")
    wallet_balance = fields.Monetary(
        string="Solde",
        currency_field="currency_id",
        compute="_compute_wallet_balance",
        inverse="_inverse_wallet_balance",
        help="Recharges en espèces à l'agence moins commissions de course. À 0 FCFA ou moins "
        "(babana.wallet_min_balance), le chauffeur ne peut plus passer en ligne.",
    )
    phone_verified = fields.Boolean(
        string="Numéro vérifié",
        related="user_id.partner_id.babana_phone_verified",
        help="Lecture seule : le numéro est vérifié sur le partenaire du compte (L1-09), une seule "
        "vérité pour clients et chauffeurs.",
    )
    document_ids = fields.One2many(
        "babana.driver.document",
        "driver_id",
        string="Documents",
        help="Permis et pièce d'identité téléversés par le chauffeur (L1-05). L'inscription "
        "(L6-15) crée une ligne par téléversement -- un document renvoyé après rejet ajoute une "
        "ligne, l'ancienne reste pour l'audit. GET /api/v1/driver/documents ne renvoie que la "
        "plus récente par type.",
    )
    # L9-01 : affichés en lecture seule dans la fiche back-office (courses récentes, historique
    # d'affectations). Aucune écriture ne passe par ces One2many -- les courses par les
    # transitions (L4-02), les affectations par babana.motorcycle (L1-08).
    ride_ids = fields.One2many("babana.ride", "driver_id", string="Courses", readonly=True)
    assignment_ids = fields.One2many(
        "babana.assignment", "driver_id", string="Historique d'affectations", readonly=True
    )
    last_ride_at = fields.Datetime(
        string="Dernière activité",
        compute="_compute_last_ride_at",
        help="Date de la course la plus récente confiée à ce chauffeur (L9-01). Non stocké : "
        "recalculé à l'affichage -- suffisant à l'échelle du pilote, l'indicateur d'activité "
        "agrégé est L9-07.",
    )
    document_expired = fields.Boolean(
        string="Document expiré",
        compute="_compute_document_expired",
        help="Le permis le plus récent est expiré (L1-10). Code couleur de la liste (L9-01).",
    )
    _sql_constraints = [
        (
            "babana_driver_employee_unique",
            "unique(employee_id)",
            "Un employé n'a qu'une seule fiche chauffeur.",
        ),
        (
            "babana_driver_public_id_unique",
            "unique(public_id)",
            "Collision d'identifiant public chauffeur -- ne devrait jamais se produire (UUID).",
        ),
    ]

    def _babana_activity_rides(self, view: str, start) -> dict:
        """Les courses réglées d'une période du graphique d'activité (`view` : day/week/month,
        `start` : premier jour local de la période, tel que `_babana_activity` le donne), les plus
        récentes d'abord. Mêmes bornes locales que l'activité (D45) : la liste et la barre comptent
        exactement les mêmes courses. L'app n'a aucune date à calculer (invariant 3)."""
        self.ensure_one()
        tz_name = self.env.context.get("tz") or self.env.user.tz or "UTC"
        try:
            tz = pytz.timezone(tz_name)
        except pytz.UnknownTimeZoneError:
            tz = pytz.UTC
        if view == "day":
            end = start + timedelta(days=1)
        elif view == "week":
            end = start + timedelta(days=7)
        else:
            end = (start.replace(day=28) + timedelta(days=4)).replace(day=1)
        start_utc = tz.localize(datetime.combine(start, time.min)).astimezone(pytz.UTC).replace(tzinfo=None)
        end_utc = tz.localize(datetime.combine(end, time.min)).astimezone(pytz.UTC).replace(tzinfo=None)
        rides = self.env["babana.ride"].sudo().search(
            [
                ("driver_id", "=", self.id),
                ("state", "=", "settled"),
                ("settled_at", ">=", start_utc),
                ("settled_at", "<", end_utc),
            ],
            order="settled_at desc, id desc",
            limit=ACTIVITY_RIDES_LIMIT + 1,
        )
        return {
            "rides": [
                {
                    "id": ride.public_id,
                    "reference": ride.reference,
                    "settledAt": ride.settled_at,
                    "pickupLabel": ride.pickup_label or None,
                    "dropoffLabel": ride.dropoff_label or None,
                    "amount": round(ride.final_amount or 0),
                }
                for ride in rides[:ACTIVITY_RIDES_LIMIT]
            ],
            "truncated": len(rides) > ACTIVITY_RIDES_LIMIT,
        }

    def _babana_activity(self, buckets: int = ACTIVITY_BUCKETS) -> dict:
        """Recette encaissée par période (GET /drivers/me/activity) : les `buckets` derniers jours,
        semaines (du lundi) et mois, du plus ancien au plus récent, la période en cours en dernier.

        Source : les courses réglées du chauffeur (`settled_at`, `final_amount`) -- depuis le
        29 novembre, il n'y a plus de compte d'encaisse (D8 retiré au profit du solde) ; une
        course réglée est exactement l'argent que le client a remis au chauffeur.

        Bornes locales (D45) : `_read_group` regroupe `settled_at:day` dans le fuseau du contexte
        (celui du compte du chauffeur), une seule requête pour les trois vues, réparties ensuite
        par jour local -- une course réglée à 23 h 30 UTC compte le lendemain à Douala."""
        self.ensure_one()
        tz_name = self.env.context.get("tz") or self.env.user.tz or "UTC"
        try:
            pytz.timezone(tz_name)
        except pytz.UnknownTimeZoneError:
            tz_name = "UTC"
        tz = pytz.timezone(tz_name)
        today = fields.Date.context_today(self.with_context(tz=tz_name))

        day_starts = [today - timedelta(days=offset) for offset in range(buckets - 1, -1, -1)]
        this_monday = today - timedelta(days=today.weekday())
        week_starts = [this_monday - timedelta(weeks=offset) for offset in range(buckets - 1, -1, -1)]
        month_starts = []
        year, month = today.year, today.month
        for _ in range(buckets):
            month_starts.insert(0, today.replace(year=year, month=month, day=1))
            year, month = (year - 1, 12) if month == 1 else (year, month - 1)

        earliest = min(day_starts[0], week_starts[0], month_starts[0])
        start_utc = tz.localize(datetime.combine(earliest, time.min)).astimezone(pytz.UTC).replace(tzinfo=None)
        # Borne haute : la fin du jour local d'aujourd'hui (D45) -- une course réglée après minuit
        # local appartient au lendemain, jamais à la barre du jour en cours.
        end_utc = tz.localize(datetime.combine(today + timedelta(days=1), time.min)).astimezone(pytz.UTC).replace(
            tzinfo=None
        )
        groups = (
            self.env["babana.ride"]
            .sudo()
            .with_context(tz=tz_name)
            ._read_group(
                [
                    ("driver_id", "=", self.id),
                    ("state", "=", "settled"),
                    ("settled_at", ">=", start_utc),
                    ("settled_at", "<", end_utc),
                ],
                groupby=["settled_at:day"],
                aggregates=["__count", "final_amount:sum"],
            )
        )
        per_day = [(day.date() if isinstance(day, datetime) else day, count, amount) for day, count, amount in groups]

        def series(starts):
            ends = starts[1:] + [None]
            result = []
            for start, end in zip(starts, ends):
                rows = [row for row in per_day if row[0] >= start and (end is None or row[0] < end)]
                result.append(
                    {
                        "start": start.isoformat(),
                        "rides": sum(row[1] for row in rows),
                        "collected": round(sum(row[2] for row in rows)),
                    }
                )
            return result

        return {"day": series(day_starts), "week": series(week_starts), "month": series(month_starts)}

    @api.depends("employee_id.name", "user_id.name")
    def _compute_display_name(self):
        # Pas de champ `name` sur babana.driver : sans ceci, la liste back-office (L9-01)
        # afficherait « babana.driver,3 ». Priorité à la fiche employé (chauffeur approuvé),
        # repli sur le compte de connexion (candidature), puis un libellé neutre.
        for record in self:
            record.display_name = (
                record.employee_id.name
                or record.user_id.name
                or (f"Candidature #{record.id}" if record.id else "Nouvelle candidature")
            )

    def _compute_rating(self):
        groups = self.env["babana.rating"].sudo()._read_group(
            [("driver_id", "in", self.ids)], ["driver_id"], ["rating:avg", "__count"]
        )
        by_driver = {driver.id: (average, count) for driver, average, count in groups}
        for record in self:
            average, count = by_driver.get(record.id, (0.0, 0))
            record.rating_avg = average or 0.0
            record.rating_count = count

    def _compute_priority(self):
        breakdown = priority.compute(self.filtered("id"))
        for record in self:
            entry = breakdown.get(record.id)
            record.priority_total = entry.total if entry else 0
            record.priority_max_total = entry.max_total if entry else 0
            record.priority_new_driver_points = entry.new_driver_points if entry else 0
            record.priority_new_driver_until = entry.new_driver_until if entry else False
            record.priority_star_points = entry.star_points if entry else 0
            record.priority_star_average = entry.star_average if entry else 0.0

    def _babana_adjust_ride_points(self, delta, *, kind, ride=None, occurred_at=None):
        """Appelé par les transitions de course seulement (expiration : −pénalité, `kind`
        'missed' ; annulation par le chauffeur d'une course acceptée : −pénalité, 'cancelled' ;
        fin de course : +récompense, 'completed'), dans leur propre transaction -- le
        compteur et sa ligne de journal, aucune écriture de plus par événement (invariant 1).
        Le solde reste dans [0, maximum]."""
        Movement = self.env["babana.driver.priority.movement"].sudo()
        for record in self.sudo():
            balance = priority.clamp_ride_points(self.env, record.ride_points + delta)
            record.write({"ride_points": balance})
            Movement.create(
                {
                    "driver_id": record.id,
                    "ride_id": ride.id if ride else False,
                    "kind": kind,
                    "delta": delta,
                    "balance_after": balance,
                    "occurred_at": occurred_at or fields.Datetime.now(),
                }
            )

    def _babana_direct_points_left_today(self) -> int:
        """Points de course qu'une course directe peut encore rapporter aujourd'hui (27 novembre,
        `babana.priority_direct_daily_points_cap`) : le plafond moins ce que les courses directes
        terminées ont déjà rapporté depuis minuit, dans le fuseau du compte du chauffeur -- même
        construction des bornes que `_babana_activity` (D45)."""
        self.ensure_one()
        params = self.env["ir.config_parameter"].sudo()
        tz_name = self.user_id.tz or params.get_param(DEFAULT_ACCOUNT_TZ_PARAM) or DEFAULT_ACCOUNT_TZ_FALLBACK
        try:
            tz = pytz.timezone(tz_name)
        except pytz.UnknownTimeZoneError:
            tz = pytz.UTC
        today = datetime.now(pytz.UTC).astimezone(tz).date()
        start = tz.localize(datetime.combine(today, time.min)).astimezone(pytz.UTC).replace(tzinfo=None)
        end = tz.localize(datetime.combine(today + timedelta(days=1), time.min)).astimezone(pytz.UTC).replace(
            tzinfo=None
        )
        earned = sum(
            self.env["babana.driver.priority.movement"]
            .sudo()
            .search(
                [
                    ("driver_id", "=", self.id),
                    ("kind", "=", "completed"),
                    ("ride_id.origin", "=", "direct"),
                    ("occurred_at", ">=", start),
                    ("occurred_at", "<", end),
                ]
            )
            .mapped("delta")
        )
        return max(0, priority.direct_daily_points_cap(self.env) - earned)

    @api.model
    def _babana_rebuild_ride_points_once(self):
        """Une fois par base (data/driver_priority.xml, à chaque mise à jour du module) : les
        approuvés sans date d'approbation reçoivent leur date de création, et les points de course
        de chaque chauffeur -- compteur et journal -- sont reconstitués en rejouant son historique
        dans l'ordre : les propositions expirées et les courses terminées d'avant le 19 novembre
        comptent."""
        params = self.env["ir.config_parameter"].sudo()
        if params.get_param(priority.RIDE_POINTS_REBUILT_PARAM):
            return
        drivers = self.sudo().with_context(active_test=False).search([])
        for driver in drivers.filtered(lambda d: d.state in ("approved", "suspended") and not d.approved_at):
            driver.approved_at = driver.create_date
        Movement = self.env["babana.driver.priority.movement"].sudo()
        Movement.search([("driver_id", "in", drivers.ids)]).unlink()
        penalty, reward = priority.miss_penalty(self.env), priority.completion_reward(self.env)
        for driver in drivers:
            events = [
                (rejection.rejected_at, -penalty, "missed", rejection.ride_id)
                for rejection in self.env["babana.ride.rejection"].sudo().search([("driver_id", "=", driver.id)])
            ]
            events += [
                (ride.completed_at, reward, "completed", ride)
                for ride in self.env["babana.ride"].sudo().search(
                    [("driver_id", "=", driver.id), ("completed_at", "!=", False)]
                )
            ]
            driver.ride_points = priority.ride_points_max(self.env)
            for occurred_at, delta, kind, ride in sorted(events, key=lambda event: event[0]):
                driver._babana_adjust_ride_points(delta, kind=kind, ride=ride, occurred_at=occurred_at)
        params.set_param(priority.RIDE_POINTS_REBUILT_PARAM, "1")

    def _compute_ride_count(self):
        for record in self:
            record.ride_count = self.env["babana.ride"].search_count(
                [("driver_id", "=", record.id)]
            )

    def _compute_last_ride_at(self):
        for record in self:
            last_ride = self.env["babana.ride"].search(
                [("driver_id", "=", record.id)], order="create_date desc", limit=1
            )
            record.last_ride_at = last_ride.create_date if last_ride else False

    def _compute_document_expired(self):
        today = fields.Date.today()
        for record in self:
            expires_on = record._current_license_expires_on()
            record.document_expired = bool(expires_on) and expires_on < today

    def _compute_motorcycle_id(self):
        for record in self:
            record.motorcycle_id = self.env["babana.motorcycle"].search(
                [("driver_id", "=", record.id)], limit=1
            )

    def _search_motorcycle_id(self, operator, value):
        # Utilisé par le filtre « sans moto affectée » de L9-01 : uniquement les formes
        # motorcycle_id = / != False. Toute autre forme (moto précise) retombe sur la relation
        # inverse babana.motorcycle.driver_id.
        assigned_driver_ids = (
            self.env["babana.motorcycle"]
            .search([("driver_id", "!=", False)])
            .mapped("driver_id")
            .ids
        )
        if not value and operator in ("=", "!=", "in", "not in"):
            has_no_moto = operator in ("=", "in")
            return [("id", "not in" if has_no_moto else "in", assigned_driver_ids)]
        matching = self.env["babana.motorcycle"].search(
            [("driver_id", "!=", False), ("id", operator, value)]
        )
        return [("id", "in", matching.mapped("driver_id").ids)]

    @api.depends("wallet_movement_ids.amount")
    def _compute_wallet_balance(self):
        for record in self:
            record.wallet_balance = sum(record.wallet_movement_ids.mapped("amount"))

    def _inverse_wallet_balance(self):
        raise UserError("Le solde ne s'écrit jamais directement : il se calcule depuis son journal (recharges, commissions).")

    def action_open_wallet_topup(self):
        self.ensure_one()
        return {
            "type": "ir.actions.act_window",
            "name": "Recharger le solde",
            "res_model": "babana.driver.wallet.topup.wizard",
            "view_mode": "form",
            "target": "new",
            "context": {"default_driver_id": self.id},
        }

    @api.constrains("state", "employee_id")
    def _check_employee_required_once_approved(self):
        # L1-03R2 (correction du 13 août -- amoa/questions/REPONSES-2026-08-13.md) : un chauffeur
        # approuvé est un salarié, une candidature ne l'est pas encore. La contrainte porte sur
        # l'état, pas sur la création -- employee_id peut donc rester vide de 'pending' jusqu'à
        # ce que L1-06 (validation du dossier, hors de ce lot) le rattache ou le crée.
        for record in self:
            if record.state == "approved" and not record.employee_id:
                raise ValidationError(
                    "Un chauffeur approuvé doit être rattaché à une fiche employé (D5, L1-06)."
                )

    @api.model
    def _check_candidacy_rate_limit(self, ip_address):
        # L1-01, critère 10 : appelé avant la création d'une candidature, jamais après --
        # limiter un abus déjà commis ne protège rien.
        if not ip_address:
            return
        max_per_window = int(
            self.env["ir.config_parameter"]
            .sudo()
            .get_param(
                DRIVER_CANDIDACY_RATE_LIMIT_MAX_PARAM,
                DRIVER_CANDIDACY_RATE_LIMIT_MAX_FALLBACK,
            )
        )
        window_minutes = int(
            self.env["ir.config_parameter"]
            .sudo()
            .get_param(
                DRIVER_CANDIDACY_RATE_LIMIT_WINDOW_MINUTES_PARAM,
                DRIVER_CANDIDACY_RATE_LIMIT_WINDOW_MINUTES_FALLBACK,
            )
        )
        window_start = fields.Datetime.now() - timedelta(minutes=window_minutes)
        recent_count = self.sudo().search_count(
            [
                ("signup_ip_address", "=", ip_address),
                ("create_date", ">=", window_start),
            ]
        )
        if recent_count >= max_per_window:
            raise DriverCandidacyRateLimited(
                "Trop de candidatures chauffeur depuis cette adresse récemment -- réessayer "
                "plus tard."
            )

    @api.constrains("is_online", "state")
    def _check_online_requires_approved(self):
        for record in self:
            if record.is_online and record.state != "approved":
                raise ValidationError(
                    "Un chauffeur ne peut passer en ligne que si son dossier est approuvé."
                )

    @api.constrains("is_online")
    def _check_online_requires_valid_insurance(self):
        # Critère d'acceptation 3 de L1-07 : un chauffeur dont la moto n'est plus assurée ne peut
        # pas passer en ligne -- même blocage, même raison, que côté moto (L1-07, critère 2).
        for record in self:
            if (
                record.is_online
                and record.motorcycle_id
                and record.motorcycle_id._insurance_is_expired()
            ):
                raise ValidationError(
                    "Ce chauffeur ne peut pas passer en ligne : l'assurance de sa moto a expiré "
                    "(L1-07)."
                )

    def _current_license_expires_on(self):
        # L1-05 (correction du 13 août) : license_expires_on n'est plus un champ plat sur
        # babana.driver -- lu depuis le permis le plus récemment téléversé (babana.driver.
        # document, type 'license'). False si aucun permis n'a jamais été téléversé.
        self.ensure_one()
        document = self.env["babana.driver.document"].sudo().search(
            [("driver_id", "=", self.id), ("document_type", "=", "license")],
            order="create_date desc",
            limit=1,
        )
        return document.expires_on if document else False

    def _has_active_ride(self) -> bool:
        # DRIVER_ACTIVE_STATES (babana_ride.py, L4-01) : la même définition d'« en course » que
        # l'index unique partiel qui empêche une deuxième course active pour ce chauffeur --
        # réutilisée plutôt que réinventée (L3-04).
        self.ensure_one()
        from .babana_ride import DRIVER_ACTIVE_STATES  # import tardif : évite un cycle (babana_ride importe déjà babana_driver via Many2one)

        return bool(
            self.env["babana.ride"].sudo().search_count(
                [("driver_id", "=", self.id), ("state", "in", list(DRIVER_ACTIVE_STATES))]
            )
        )

    def _online_blockers(self):
        """Tous les motifs qui empêchent le passage en ligne, dans l'ordre où le chauffeur doit les
        traiter -- liste vide si rien ne bloque (1er décembre : l'app les affiche tous d'un coup,
        chacun avec son action, au lieu de les découvrir un par un en glissant). Un code distinct
        par condition (L3-04, critère 1). Les mêmes conditions sont aussi protégées par les
        contraintes ci-dessus (défense en profondeur contre une écriture directe qui
        contournerait le contrôleur)."""
        self.ensure_one()
        # I18N-EN : dans la langue du chauffeur, qui lit ces motifs dans son app.
        language = i18n.language_of_user(self.user_id)
        blockers = []
        if self.state != "approved":
            blockers.append(("DRIVER_NOT_APPROVED", i18n.tr(language, "Le dossier n'est pas approuvé.")))
        if not self.motorcycle_id:
            blockers.append(("MOTORCYCLE_NOT_ASSIGNED", i18n.tr(language, "Aucune moto n'est affectée à ce chauffeur.")))
        elif self.motorcycle_id._insurance_is_expired():
            blockers.append(("INSURANCE_EXPIRED", i18n.tr(language, "L'assurance de la moto a expiré.")))
        expires_on = self._current_license_expires_on()
        if expires_on and expires_on < fields.Date.today():
            blockers.append(("LICENSE_EXPIRED", i18n.tr(language, "Le permis a expiré.")))
        # 13 décembre (maître d'ouvrage) : pas de course sans photo de profil -- le client voit celle
        # de son chauffeur pendant la course, et seule une photo validée lui est montrée. Une
        # nouvelle photo en attente ne retire pas la précédente, déjà validée.
        if not self._babana_verified_profile_photo():
            pending = self.env["babana.driver.document"].sudo().search_count(
                [("driver_id", "=", self.id), ("document_type", "=", "profile_photo"), ("verification_status", "=", "pending")]
            )
            blockers.append(
                (
                    "PROFILE_PHOTO_REQUIRED",
                    i18n.tr(language, "Votre photo de profil attend sa validation par l'agence.")
                    if pending
                    else i18n.tr(language, "Ajoutez votre photo de profil : le client la voit pendant la course."),
                )
            )
        # 15 novembre : solde prépayé épuisé (recharge en espèces à l'agence).
        if self.wallet_balance <= self.env["babana.driver.wallet.movement"]._min_balance():
            blockers.append(("INSUFFICIENT_BALANCE", i18n.tr(language, "Votre solde est épuisé : rechargez-le à l'agence.")))
        # 15 novembre : un selfie récent (en attente ou validé) ; le dernier refusé en exige un autre.
        selfie = self.env["babana.driver.selfie"]._status_for(self)
        if selfie["due"]:
            # HELMET (20 décembre) : casque sur la tête ; un refus dit son motif (« casque absent »),
            # sans quoi le chauffeur reprendrait la même photo.
            message = i18n.tr(language, "Prenez un selfie avec votre casque pour passer en ligne.")
            if selfie["lastState"] == "rejected" and selfie["rejectionReason"]:
                message = i18n.tr(
                    language,
                    "Selfie refusé — {reason}. {message}",
                    reason=selfie["rejectionReason"].strip().rstrip("."),
                    message=message,
                )
            blockers.append(("SELFIE_REQUIRED", message))
        return blockers

    def _check_online_eligibility(self):
        """Le premier motif de refus (code, message), ou None si le chauffeur peut passer en
        ligne -- vérifié AVANT l'écriture pour renvoyer un code d'erreur distinct plutôt qu'une
        ValidationError générique. Une seule règle : celle de `_online_blockers`."""
        blockers = self._online_blockers()
        return blockers[0] if blockers else None

    def _babana_enforce_compliance(self):
        """Un chauffeur en ligne qui ne remplit plus une condition (15 novembre : selfie refusé ou
        dû, solde prépayé épuisé, permis ou assurance expiré, dossier suspendu) : plus aucune
        proposition dès maintenant ; hors ligne dès qu'aucune course n'est en cours -- jamais
        au milieu d'une course (réponse du maître d'ouvrage). Sans effet sur un chauffeur en règle
        ou déjà hors ligne. Appelée par la revue d'un selfie, la fin d'une course et la tâche
        planifiée de conformité."""
        for driver in self:
            if not driver.is_online or driver._check_online_eligibility() is None:
                continue
            if not driver.compliance_hold:
                driver.write({"compliance_hold": True})
                realtime_client.notify_driver_unavailable(driver.env, driver_public_id=driver.public_id)
            if not driver._has_active_ride():
                driver.write({"is_online": False})
                realtime_client.notify_driver_forced_offline(driver.env, driver_public_id=driver.public_id)

    def _babana_release_compliance_hold(self):
        """Repassé en ligne en règle : la retenue côté temps réel est levée."""
        for driver in self:
            if driver.compliance_hold:
                driver.write({"compliance_hold": False})
                realtime_client.notify_driver_available(driver.env, driver_public_id=driver.public_id)

    @api.model
    def _cron_enforce_compliance(self):
        """Tâche planifiée (15 novembre) : une condition qui se rompt en ligne -- selfie arrivé à
        échéance, pièce expirée à minuit -- n'attend pas que le chauffeur réessaie de passer en
        ligne. Une écriture seulement pour un chauffeur qui change d'état (invariant 1 : jamais par
        tick, jamais par position)."""
        self.sudo().search([("is_online", "=", True)])._babana_enforce_compliance()

    def _check_offline_allowed(self):
        """None si le chauffeur peut se mettre hors ligne, sinon un motif (L3-04, critère 2) :
        seul le cas "en course" bloque -- le passage hors ligne est sinon immédiat et
        inconditionnel (spécification L3-04)."""
        self.ensure_one()
        if self._has_active_ride():
            return "DRIVER_HAS_ACTIVE_RIDE", "Impossible de se mettre hors ligne pendant une course."
        return None

    @api.constrains("is_online")
    def _check_online_requires_valid_license(self):
        # Même raisonnement que l'assurance (L1-07) : un permis expiré est un risque juridique,
        # bloqué plutôt que signalé (L1-10). fields.Date.today(), pas context_today() -- voir
        # code/docs/odoo-pitfalls.md.
        for record in self:
            expires_on = record._current_license_expires_on()
            if record.is_online and expires_on and expires_on < fields.Date.today():
                raise ValidationError(
                    "Ce chauffeur ne peut pas passer en ligne : son permis a expiré (L1-10)."
                )

    def write(self, vals):
        # Critère d'acceptation 2 : un chauffeur suspendu (ou rejeté, ou repassé en attente)
        # passe automatiquement hors ligne -- pas seulement rejeté s'il tentait de repasser en
        # ligne après coup. Forcé indépendamment de ce que l'appelant a fourni pour is_online
        # dans le même appel : être en ligne hors de l'état approuvé n'est jamais permis.
        if "state" in vals and vals["state"] != "approved":
            vals = dict(vals, is_online=False)
        # L8-09 : "chaque changement d'état de chauffeur" -- capturé AVANT super().write(), le
        # seul moment où self.state porte encore la valeur d'avant. Couvre toute écriture de
        # `state`, pas seulement action_approve/reject/suspend/reactivate (défense en profondeur,
        # même raison que le forçage is_online juste au-dessus).
        previous_states = {record.id: record.state for record in self} if "state" in vals else {}
        result = super().write(vals)

        # Câblage suspension/rejet/réactivation -> service temps réel (J33). Le forçage
        # is_online=False ci-dessus n'agit QUE côté Odoo : le service temps réel garde son propre
        # vivier géo-indexé (Redis), qui ne dépend pas d'is_online. Sans ce signal, un chauffeur
        # suspendu reste sélectionnable et continue de recevoir des propositions jusqu'à
        # l'expiration de sa dernière position. Même patron que l'ancien signalement de plafond
        # d'encaisse (L5-02, retiré le 29 novembre), appliqué au cas voisin.
        #
        # Toute entrée dans 'approved' lève la non-habilitation (réactivation, ou approbation
        # d'une candidature) ; toute sortie la pose (suspension, rejet). Placé ici plutôt que
        # dans chaque action_* pour couvrir aussi une écriture directe de state (défense en
        # profondeur, même raison que le forçage is_online ci-dessus). D32/D33 : ces appels
        # s'accrochent au commit et ne sont dans aucun savepoint (realtime_client.py).
        if "state" in vals:
            for record in self:
                if vals["state"] == "approved":
                    realtime_client.notify_driver_available(
                        self.env, driver_public_id=record.public_id
                    )
                else:
                    realtime_client.notify_driver_unavailable(
                        self.env, driver_public_id=record.public_id
                    )
                self.env["babana.audit.log"]._babana_record(
                    event="driver.state_change",
                    model_name="babana.driver",
                    res_id=record.id,
                    record_reference=record.display_name,
                    before={"state": previous_states.get(record.id)},
                    after={"state": record.state},
                    reason=vals.get("rejection_reason"),
                )
        return result

    # --- L1-10 : alertes d'échéance (permis) ----------------------------------------------

    def _cron_alert_and_block_drivers(self):
        # fields.Date.today(), pas context_today() -- un cron n'a pas d'utilisateur réel
        # connecté ; voir code/docs/odoo-pitfalls.md. Lit désormais babana.driver.document
        # (L1-05) plutôt que les champs-pont license_expires_on/license_alert_sent_on, résolus
        # par cette même tâche (code/docs/bridge-fields.md).
        today = fields.Date.today()
        window_end = today + timedelta(
            days=self.env["babana.motorcycle"]._expiry_alert_window_days()
        )

        Document = self.env["babana.driver.document"]
        upcoming = Document.search(
            [
                ("document_type", "=", "license"),
                ("expires_on", ">=", today),
                ("expires_on", "<=", window_end),
                ("alert_sent_on", "!=", today),
            ]
        )
        for document in upcoming:
            driver = document.driver_id
            driver.message_post(
                body=(
                    f"Permis du chauffeur {driver.employee_id.name or driver.user_id.name} "
                    f"expirant le {document.expires_on} (L1-10)."
                )
            )
            document.alert_sent_on = today

        online_drivers = self.search([("is_online", "=", True)])
        for driver in online_drivers:
            expires_on = driver._current_license_expires_on()
            if expires_on and expires_on < today:
                # Critère 3 : mise hors ligne automatique, pas laissée à la vigilance d'un
                # gestionnaire.
                driver.write({"is_online": False})


    # --- L1-06 : validation du dossier chauffeur --------------------------------------------
    # Actions réservées à group_babana_manager -- appliqué par les droits d'accès (security/
    # ir.model.access.csv : babana.driver n'est ouvert en écriture qu'aux groupes manager et
    # admin), pas par un contrôle explicite ici : ces méthodes appellent write() sans sudo(),
    # donc un utilisateur sans ce droit échoue déjà à ce niveau (AccessError), avant même
    # d'atteindre la logique métier.

    # Photo de profil requise depuis le 15 novembre : le client voit son chauffeur avant de monter.
    _REQUIRED_DOCUMENT_TYPES = ("license", "id_card", "profile_photo")

    def _babana_verified_profile_photo(self):
        """La dernière photo de profil VALIDÉE au back-office, vide si aucune : celle que voient
        les clients (fiche du chauffeur affecté), le chauffeur lui-même (son profil) et l'agence
        (comparaison des selfies). Une photo en attente ou refusée ne la remplace jamais."""
        self.ensure_one()
        return self.env["babana.driver.document"].sudo().search(
            [
                ("driver_id", "=", self.id),
                ("document_type", "=", "profile_photo"),
                ("verification_status", "=", "verified"),
            ],
            order="create_date desc, id desc",
            limit=1,
        )

    def _babana_photo_url(self):
        """URL signée à durée limitée de la photo validée, `None` sans photo validée -- ou si le
        stockage ne répond pas : une photo absente dégrade l'affichage, jamais l'affectation (D30)."""
        self.ensure_one()
        photo = self._babana_verified_profile_photo()
        if not photo:
            return None
        ttl = int(self.env["ir.config_parameter"].sudo().get_param(PHOTO_URL_TTL_SECONDS_PARAM, PHOTO_URL_TTL_SECONDS_DEFAULT))
        try:
            return storage.generate_signed_url(photo.storage_key, ttl_seconds=ttl)
        except Exception:  # noqa: BLE001 -- voir la docstring
            return None

    def _required_documents_are_verified(self) -> bool:
        self.ensure_one()
        Document = self.env["babana.driver.document"].sudo()
        return all(
            Document.search_count(
                [
                    ("driver_id", "=", self.id),
                    ("document_type", "=", document_type),
                    ("verification_status", "=", "verified"),
                ]
            )
            for document_type in self._REQUIRED_DOCUMENT_TYPES
        )

    def action_approve(self, *, employee_id=None, new_employee_name=None):
        """Approuve le dossier (L1-06). Le gestionnaire choisit : employee_id (fiche existante,
        cas normal d'un chauffeur déjà embauché) ou new_employee_name (nouvelle fiche) --
        exactement un des deux, jamais aucun, jamais ce choix fait à sa place."""
        self.ensure_one()
        if not self._required_documents_are_verified():
            raise UserError(
                "Impossible d'approuver : le permis, la pièce d'identité et la photo de profil "
                "doivent être téléversés et vérifiés (L1-06, critère d'acceptation 1)."
            )
        if not self.motorcycle_id:
            raise UserError(
                "Impossible d'approuver : aucune moto n'est affectée à ce chauffeur -- un "
                "chauffeur approuvé sans moto ne peut pas travailler (L1-06, critère 2)."
            )
        if bool(employee_id) == bool(new_employee_name):
            raise UserError(
                "Choisir soit une fiche employé existante (employee_id), soit un nom pour en "
                "créer une (new_employee_name) -- pas les deux, pas aucun (L1-06, critère 1 "
                "bis)."
            )

        if employee_id:
            employee = self.env["hr.employee"].browse(employee_id)
            if not employee.exists():
                raise UserError("Fiche employé introuvable.")
        else:
            # Seul endroit du système qui écrit dans hr (critère 1 bis), et seulement ici, à la
            # décision explicite d'un gestionnaire -- jamais à l'inscription (L1-01R).
            employee = self.env["hr.employee"].create({"name": new_employee_name})

        # rejection_reason effacé : un dossier d'abord rejeté puis approuvé ne doit pas continuer
        # de porter son ancien motif jusqu'à l'app (AuthenticatedUser.driverRejectionReason).
        vals = {"employee_id": employee.id, "state": "approved", "rejection_reason": False}
        # Début de la période « nouveau chauffeur » (priorité, 19 novembre) : la première
        # approbation seulement -- un dossier rejeté puis approuvé n'en a eu qu'une.
        if not self.approved_at:
            vals["approved_at"] = fields.Datetime.now()
        self.write(vals)
        self.message_post(body=f"Dossier approuvé, rattaché à l'employé « {employee.name} ».")
        return self

    def action_reject(self, *, reason):
        self.ensure_one()
        if not reason:
            raise UserError(
                "Un motif est obligatoire pour rejeter un dossier (L1-06, critère 3)."
            )
        self.write({"state": "rejected", "rejection_reason": reason})
        self.message_post(body=f"Dossier rejeté : {reason}")
        return self

    def _babana_start_session(self, session_id):
        """Nouvelle session courante (15 novembre) : retenue ici, puis annoncée au service temps
        réel après le commit, qui ferme la connexion de l'appareil précédent."""
        self.ensure_one()
        self.sudo().write({"active_session_id": session_id})
        realtime_client.notify_driver_session(self.env, driver_public_id=self.public_id, session_id=session_id)

    def action_suspend(self, *, reason):
        """is_online passe à faux mécaniquement (write() ci-dessus force is_online=False dès
        que state != 'approved') -- pas une conséquence recalculée ici (critère 4). Une course
        en cours n'est pas interrompue (critère 5) : rien ici ne touche babana.ride, la
        machine à états (L4-02) continue son cours indépendamment de l'état du chauffeur.

        Le motif est persisté sur `rejection_reason` (et non seulement posté au fil) : c'est lui
        que la session porte jusqu'à l'app (AuthenticatedUser.driverRejectionReason,
        amoa/questions/REPONSES-2026-09-04.md §2) pour qu'un chauffeur suspendu lise « votre
        compte est suspendu : <motif> » au lieu de « déposez vos pièces ».

        Le retrait du vivier temps réel n'est pas fait ici mais dans `write()` (J33) : toute
        sortie de l'état 'approved' -- suspension, rejet -- y déclenche
        `realtime_client.notify_driver_unavailable` au commit."""
        self.ensure_one()
        if not reason:
            raise UserError(
                "Un motif est obligatoire pour suspendre un chauffeur (L1-06, critère 3, même "
                "règle que le rejet)."
            )
        self.write({"state": "suspended", "rejection_reason": reason})
        if self.user_id:
            # Point d'entrée construit par L1-02 précisément pour cet appel (critère 4).
            self.env["babana.token"].sudo()._revoke_all_for_user(self.user_id)
        self.message_post(body=f"Chauffeur suspendu : {reason}")
        return self

    def action_reactivate(self):
        """Repasse un chauffeur suspendu en 'approved'. Le `write()` lève la non-habilitation
        côté temps réel (`realtime_client.notify_driver_available`, J33) mais NE réintègre PAS le
        chauffeur au vivier : il se redéclare en ligne lui-même (D7). C'est le cas symétrique de
        la suspension, pas son inverse exact."""
        self.ensure_one()
        if self.state != "suspended":
            raise UserError(
                "Seul un chauffeur suspendu peut être réactivé (L1-06)."
            )
        self.write({"state": "approved", "rejection_reason": False})
        self.message_post(body="Chauffeur réactivé.")
        return self

    # --- Suppression du compte (ACCOUNT-DELETION, 20 décembre) ---------------------------------

    def _babana_request_deletion(self):
        """Demande du chauffeur, depuis l'app. Idempotente : une seconde demande garde la date de
        la première. L'agence est prévenue au fil du dossier (et dans la file des demandes du site,
        si le module du site est installé : `_babana_on_deletion_requested`)."""
        self.ensure_one()
        if self.deletion_requested_at:
            return self.deletion_requested_at
        self.sudo().write({"deletion_requested_at": fields.Datetime.now()})
        self.sudo().message_post(body="Le chauffeur demande la suppression de son compte, depuis l'application.")
        self.sudo()._babana_on_deletion_requested()
        return self.deletion_requested_at

    def _babana_on_deletion_requested(self):
        """Point d'extension : le module du site y range la demande dans sa file
        (`babana.account.deletion`). Rien ici."""

    def _babana_deletion_blockers(self) -> list[str]:
        """Ce qui empêche encore la suppression -- une phrase par motif, pour l'agence."""
        self.ensure_one()
        blockers = []
        if self.motorcycle_id:
            blockers.append(f"La moto {self.motorcycle_id.license_plate} lui est encore affectée.")
        if self.wallet_balance:
            blockers.append(f"Son solde n'est pas à zéro ({self.wallet_balance:,.0f} FCFA).".replace(",", " "))
        if self.user_id and self.user_id._babana_active_ride_count():
            blockers.append("Une course est en cours.")
        return blockers

    def action_babana_delete_account(self):
        """« Supprimer le compte » (agence) : anonymise le compte de connexion, efface pièces,
        selfies et tracés, archive le compte ; le dossier reste, marqué supprimé, pour les courses
        et le journal de caisse qui le référencent."""
        self.ensure_one()
        if self.deleted_at:
            raise UserError("Ce compte est déjà supprimé.")
        blockers = self._babana_deletion_blockers()
        if blockers:
            raise UserError("Suppression impossible pour l'instant :\n- " + "\n- ".join(blockers))
        user = self.user_id
        self.write(
            {
                "state": "rejected",
                "rejection_reason": "Compte supprimé à la demande du chauffeur.",
                "deleted_at": fields.Datetime.now(),
            }
        )
        if user:
            user._babana_delete_account(actor=self.env.user, reason="agency")
        self.message_post(body="Compte supprimé : identité anonymisée, pièces, selfies et tracés effacés.")
        return True
