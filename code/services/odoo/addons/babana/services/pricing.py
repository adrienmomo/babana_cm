# Moteur de cotation (L2-03). Fonction pure : aucune lecture de l'horloge ni de la base à
# l'intérieur du calcul -- c'est ce qui permet de rejouer un litige tarifaire à l'identique six
# mois plus tard (amoa/specs/L2-tarification.md, L2-03). Toutes les entrées, y compris la
# promotion déjà résolue et le pas d'arrondi, sont passées en paramètre par l'appelant (L2-04,
# hors de ce lot) -- ce module ne connaît ni l'ORM ni babana.fare.rule.
from __future__ import annotations

import math
from dataclasses import dataclass


@dataclass(frozen=True)
class FareRuleInput:
    """Vue en lecture seule des champs de babana.fare.rule utiles au calcul -- pas le
    recordset Odoo lui-même, pour que cette fonction reste indépendante de l'ORM."""

    base_fare: float
    price_per_km: float
    minimum_fare: float
    surge_multiplier: float = 1.0
    # Prix au km de la distance d'approche moyenne (prise en charge, D-suivant proposée le 26
    # octobre) -- plus léger que price_per_km : la distance de la course pèse davantage.
    approach_price_per_km: float = 0.0
    # Forfait par arrêt intermédiaire (L2-08, amoa/questions/MULTISTOP-2026-11-17.md) -- ajouté
    # après le coefficient de pointe : un forfait n'est pas majoré.
    stop_flat_fee: float = 0.0


@dataclass(frozen=True)
class PromotionInput:
    """Vue en lecture seule d'une promotion déjà résolue et validée par l'appelant (L2-06,
    absente ce soir). `type` vaut 'percentage' ou 'fixed_amount'."""

    code: str
    type: str
    value: float
    max_discount: float | None = None


@dataclass(frozen=True)
class FareBreakdown:
    """Détail décomposé (critère d'acceptation 4) : chaque composante est additive, la somme de
    toutes reconstruit exactement `total` (voir `sum_matches_total`) -- un montant sans
    décomposition vérifiable est indéfendable en cas de contestation."""

    base_fare: float
    distance_fare: float
    surge_amount: float
    discount_amount: float
    floor_amount: float
    rounding_amount: float
    minimum_fare_applied: bool
    total: float
    # Défaut 0.0 et en dernier : les détails gelés avant la prise en charge par approche
    # (fare_rule_snapshot des courses et estimations anciennes) se relisent sans ce champ.
    approach_fare: float = 0.0
    # Même raison : les détails gelés avant L2-08 se relisent sans ce champ.
    stop_fare: float = 0.0
    # Attente facturée à la fin (L4-15) -- 0 sur un devis, connue seulement après la course.
    wait_fare: float = 0.0

    def sum_matches_total(self) -> bool:
        return math.isclose(
            self.base_fare
            + self.approach_fare
            + self.distance_fare
            + self.surge_amount
            + self.stop_fare
            + self.wait_fare
            - self.discount_amount
            + self.floor_amount
            + self.rounding_amount,
            self.total,
            abs_tol=1e-6,
        )


def compute_fare(
    rule: FareRuleInput,
    distance_m: float,
    *,
    rounding_step: float,
    approach_distance_m: float = 0.0,
    stop_count: int = 0,
    promotion: PromotionInput | None = None,
) -> FareBreakdown:
    """Calcule le montant d'une course (L2-03), dans l'ordre imposé par la spécification :
    1. base + approche moyenne x prix au km d'approche + distance x prix au km ; 2. coefficient
    d'heure de pointe ; 2 bis. forfait par arrêt (L2-08), non majoré ; 3. promotion éventuelle ; 4. plancher, après la promotion ; 5. arrondi
    FCFA au pas configuré.

    `approach_distance_m` est la distance routière MOYENNE des chauffeurs disponibles jusqu'au
    point de prise en charge, mesurée par l'appelant au moment de l'estimation
    (services/approach.py) et gelée avec elle -- jamais celle du chauffeur finalement affecté,
    inconnue au moment où le prix est montré."""
    distance_km = distance_m / 1000.0
    distance_fare = distance_km * rule.price_per_km
    approach_fare = (approach_distance_m / 1000.0) * rule.approach_price_per_km
    before_surge = rule.base_fare + approach_fare + distance_fare
    subtotal = before_surge * rule.surge_multiplier
    surge_amount = subtotal - before_surge
    if stop_count < 0:
        raise ValueError(f"Nombre d'arrêts négatif : {stop_count}")
    stop_fare = stop_count * rule.stop_flat_fee
    subtotal += stop_fare

    discount_amount = _compute_discount(subtotal, promotion) if promotion is not None else 0.0
    after_discount = subtotal - discount_amount

    # Critère 3 : le plancher s'applique après la promotion, pas avant -- une promotion ne fait
    # jamais descendre une course sous son minimum.
    minimum_fare_applied = after_discount < rule.minimum_fare
    floored = max(after_discount, rule.minimum_fare)
    floor_amount = floored - after_discount

    total = _round_up_to_step(floored, rounding_step)
    rounding_amount = total - floored

    return FareBreakdown(
        base_fare=rule.base_fare,
        distance_fare=distance_fare,
        surge_amount=surge_amount,
        discount_amount=discount_amount,
        floor_amount=floor_amount,
        rounding_amount=rounding_amount,
        minimum_fare_applied=minimum_fare_applied,
        total=total,
        approach_fare=approach_fare,
        stop_fare=stop_fare,
    )


def round_breakdown_for_wire(breakdown: FareBreakdown) -> dict:
    """XAF n'a pas de sous-unité (packages/contracts/src/http/common.ts, MoneyAmountSchema) :
    chaque composante doit voyager en entier. Arrondir composante par composante indépendamment
    casserait l'identité « la somme des composantes égale le total » (L2-03, critère 4) dès que
    l'une d'elles porte une partie fractionnaire de FCFA (ex. distance_km non entier) -- rounding
    (déjà chargé d'absorber l'arrondi au pas configuré côté pur) absorbe ici en plus l'arrondi
    entier d'affichage, pour que l'identité reste exacte sur ce qui est effectivement montré au
    client. Le détail brut (float), lui, reste stocké tel quel dans fare_rule_snapshot.

    Déplacé de controllers/quote.py (L3-19) : `ride.completed` (C-02, D41) doit porter le même
    détail décomposé que POST /quote, gelé à la création de la course (fare_rule_snapshot) et
    jamais recalculé -- une fonction pure ici, importable par le contrôleur de cotation ET par
    le modèle babana.ride, sans faire dépendre un modèle d'un contrôleur (mauvais sens de
    dépendance)."""
    base = round(breakdown.base_fare)
    approach = round(breakdown.approach_fare)
    distance = round(breakdown.distance_fare)
    surge = round(breakdown.surge_amount)
    stops = round(breakdown.stop_fare)
    wait = round(breakdown.wait_fare)
    discount = round(breakdown.discount_amount)
    floor = round(breakdown.floor_amount)
    total = round(breakdown.total)
    rounding = total - (base + approach + distance + surge + stops + wait - discount + floor)
    return {
        "baseFare": base,
        "approachFare": approach,
        "distanceFare": distance,
        "surgeAmount": surge,
        "stopFare": stops,
        "waitFare": wait,
        "discountAmount": discount,
        "floorAmount": floor,
        "roundingAmount": rounding,
        "minimumFareApplied": breakdown.minimum_fare_applied,
    }


def _compute_discount(subtotal: float, promotion: PromotionInput) -> float:
    if promotion.type == "percentage":
        discount = subtotal * (promotion.value / 100.0)
    elif promotion.type == "fixed_amount":
        discount = promotion.value
    else:
        raise ValueError(f"Type de promotion inconnu : {promotion.type!r}")
    if promotion.max_discount is not None:
        discount = min(discount, promotion.max_discount)
    # Une remise ne peut pas rendre le sous-total négatif avant même le plancher.
    return min(discount, subtotal)


def _round_up_to_step(amount: float, step: float) -> float:
    """Arrondi au multiple supérieur du pas (critère 5) -- 25 ou 50 FCFA typiquement, jamais à
    l'unité (le FCFA n'a pas de subdivision en circulation). `round(..., 9)` avant `ceil` : sans
    ça, un montant déjà exactement multiple du pas peut se retrouver légèrement au-dessus à
    cause de l'imprécision binaire des flottants, et se faire arrondir un cran plus haut qu'il
    ne devrait."""
    if step <= 0:
        return amount
    return math.ceil(round(amount / step, 9)) * step



# --- Prix final (L4-15) ------------------------------------------------------------------------
# Même règle que compute_fare : fonction pure, toutes les entrées en paramètre. L'appelant
# (babana.ride._babana_final_fare_inputs) les rassemble depuis des champs STOCKÉS seulement --
# c'est ce qui rend une course rejouable un an plus tard, grille modifiée et cache de routage vidé.

DISTANCE_PLANNED = "planned"
DISTANCE_MEASURED = "measured"
DISTANCE_UNMEASURED = "planned_unmeasured"
DISTANCE_QUOTED = "quoted"

# Règle du prix final, gelée avec chaque estimation (17 décembre, maître d'ouvrage) :
# - `quoted` : le client paie le dernier prix qu'il a validé -- le devis à la commande, ou la
#   cotation qu'il a confirmée en ajoutant un arrêt une fois la course commencée ;
# - `measured` : le recalcul de L4-15 (bande de distance, attente). Règle d'une course gelée
#   sans cette clé (antérieure au 17 décembre), donc aussi celle du rejeu des courses passées.
FINAL_FARE_QUOTED = "quoted"
FINAL_FARE_MEASURED = "measured"


@dataclass(frozen=True)
class WaitPoint:
    """Une attente : à la prise en charge (`pickup`) ou à un arrêt (`stop`), en secondes
    écoulées entre l'arrivée et le départ."""

    key: str
    kind: str
    seconds: float


@dataclass(frozen=True)
class WaitParams:
    rate_per_minute: float
    pickup_free_minutes: int
    stop_free_minutes: int
    max_billable_minutes: int


@dataclass(frozen=True)
class FinalFareInputs:
    rule: FareRuleInput
    planned_distance_m: float
    actual_distance_m: float | None
    approach_distance_m: float
    stop_count: int
    wait_points: tuple[WaitPoint, ...]
    wait: WaitParams
    band_min_ratio: float
    band_max_ratio: float
    rounding_step: float
    mode: str = FINAL_FARE_MEASURED
    # Le détail du dernier prix validé par le client (`fare_rule_snapshot` de la course) --
    # obligatoire en mode `quoted`.
    validated: FareBreakdown | None = None


@dataclass(frozen=True)
class FinalFare:
    breakdown: FareBreakdown
    distance_source: str
    billed_distance_m: float
    band_ratio: float | None
    wait_minutes: tuple[tuple[str, int], ...]


def billable_wait_minutes(seconds: float, *, free_minutes: int, cap_minutes: int) -> int:
    """Minutes COMPLÈTES au-delà de la gratuité, plafonnées (MULTISTOP §2, réponses 5 et 11) :
    2 min 59 s facturables -> 2. Jamais négatif."""
    beyond = seconds - free_minutes * 60
    if beyond <= 0:
        return 0
    return min(int(beyond // 60), cap_minutes)


def compute_final_fare(inputs: FinalFareInputs) -> FinalFare:
    """Prix final d'une course (L4-15), dans cet ordre :

    1. Distance facturée : la distance prévue si la distance mesurée est dans la bande
       [band_min, band_max] de la prévue, ou absente ; sinon la distance mesurée.
    2. compute_fare sur cette distance, avec l'approche gelée et les forfaits d'arrêt, SANS
       arrondi -- base, approche, distance, pointe, forfaits, plancher : exactement le devis
       quand la distance est la prévue.
    3. Attente : Σ minutes facturables × tarif. Jamais réduite par une remise (étape 2 la
       précède), jamais soumise au plancher.
    4. Arrondi au pas, une seule fois, sur le total.

    Sans attente et dans la bande, le total est donc celui du devis au franc près.

    En mode `quoted`, rien de tout cela : le prix final est le dernier prix validé, tel quel.
    Le rapport distance parcourue / prévue reste calculé, pour le back-office seulement."""
    planned = inputs.planned_distance_m
    actual = inputs.actual_distance_m
    if inputs.mode == FINAL_FARE_QUOTED:
        if inputs.validated is None:
            raise ValueError("Règle du prix validé sans prix validé : rien à facturer.")
        return FinalFare(
            breakdown=inputs.validated,
            distance_source=DISTANCE_QUOTED,
            billed_distance_m=planned,
            band_ratio=(actual / planned) if actual is not None and planned > 0 else None,
            wait_minutes=(),
        )
    if actual is None:
        source, billed, ratio = DISTANCE_UNMEASURED, planned, None
    elif planned <= 0:
        source, billed, ratio = DISTANCE_PLANNED, planned, None
    else:
        ratio = actual / planned
        if inputs.band_min_ratio <= ratio <= inputs.band_max_ratio:
            source, billed = DISTANCE_PLANNED, planned
        else:
            source, billed = DISTANCE_MEASURED, actual

    route = compute_fare(
        inputs.rule,
        billed,
        rounding_step=0,
        approach_distance_m=inputs.approach_distance_m,
        stop_count=inputs.stop_count,
    )

    minutes = []
    for point in inputs.wait_points:
        free = (
            inputs.wait.pickup_free_minutes if point.kind == "pickup" else inputs.wait.stop_free_minutes
        )
        minutes.append(
            (point.key, billable_wait_minutes(
                point.seconds, free_minutes=free, cap_minutes=inputs.wait.max_billable_minutes
            ))
        )
    wait_fare = sum(m for _key, m in minutes) * inputs.wait.rate_per_minute

    before_rounding = route.total + wait_fare
    total = _round_up_to_step(before_rounding, inputs.rounding_step)
    breakdown = FareBreakdown(
        base_fare=route.base_fare,
        distance_fare=route.distance_fare,
        surge_amount=route.surge_amount,
        discount_amount=route.discount_amount,
        floor_amount=route.floor_amount,
        rounding_amount=total - before_rounding,
        minimum_fare_applied=route.minimum_fare_applied,
        total=total,
        approach_fare=route.approach_fare,
        stop_fare=route.stop_fare,
        wait_fare=wait_fare,
    )
    return FinalFare(
        breakdown=breakdown,
        distance_source=source,
        billed_distance_m=billed,
        band_ratio=ratio,
        wait_minutes=tuple(minutes),
    )
