# -*- coding: utf-8 -*-
"""Jeu de données de démonstration babana (`make seed`).

Lancé par le `Makefile` dans un `odoo shell` (`env` est le seul global fourni). But : qu'une
base **fraîche** (`make reset && make up && make seed`) soit montrable sans rien créer à la main
-- des zones réelles de Douala avec leur grille tarifaire, une petite flotte de chauffeurs
approuvés, un client, un superviseur, et un historique de courses terminées (D21 :
valeurs plausibles, jamais aléatoires ; `test_driver_3` coûte plus cher que le temps qu'il fait
gagner).

**Rejouable** : chaque objet est gardé par une clé naturelle (`google_sub`, immatriculation,
nom de zone...). Deux exécutions consécutives ne produisent pas deux flottes -- la seconde ne
fait que vérifier que tout est en place.

**Ce que ce script NE fait PAS**, et ne peut pas faire : peupler le pool géo-indexé du service
temps réel (les positions « tenues à jour en direct » de l'étape 1 du scénario de
`amoa/07-demonstration.md`). Le pool n'a qu'un seul écrivain -- le script Lua d'éligibilité
(D26) -- alimenté par des `position.update` reçus sur une connexion WebSocket chauffeur
authentifiée. Aucun jeu de données Odoo ne peut y écrire. Le compagnon `make seed-drivers`
(`services/realtime/scripts/demo-drivers.mjs`) ouvre une connexion par chauffeur semé et les
tient en ligne à des positions dispersées, par le vrai chemin (`/auth/google` -> WS ->
`availability.set` + `position.update`). Voir `amoa/questions/L0-06.md`.

Contrat partagé avec `demo-drivers.mjs` : les `google_sub` des chauffeurs de démonstration sont
`babana-demo-driver-1` .. `babana-demo-driver-<N>` (N ci-dessous). C'est la seule chose que les
deux fichiers doivent garder d'accord.
"""

import json
import logging
import math
import os
import sys
from datetime import datetime, timedelta

_log = logging.getLogger("babana.seed")
_log.setLevel(logging.INFO)
if not _log.handlers:
    _h = logging.StreamHandler(sys.stdout)
    _h.setFormatter(logging.Formatter("seed | %(message)s"))
    _log.addHandler(_h)


def info(msg, *a):
    _log.info(msg, *a)


# --------------------------------------------------------------------------------------------
# Données -- quartiers réels de Douala (repris de services/mocks/maps/fixtures/douala.json,
# pas réinventés) et flotte plausible.
# --------------------------------------------------------------------------------------------

# Zones : un rectangle serré (~800 m) autour du centroïde du quartier, priorité 10 pour passer
# devant le rectangle englobant par défaut (data/babana_zone_default.xml, priorité 0, conservé
# comme repli toujours résolvable). Une grille tarifaire par zone, valeurs de l'ordre de ce qui
# se pratique pour une moto-taxi à Douala -- explicitement provisoires (D21), à confirmer en
# pilote (L10-05).
ZONES = [
    # name,        lat,     lng,     base, per_km, min,  surge, note
    ("Akwa",       4.0483,  9.6934,  300,  110,    400,  1.00,  "centre commerçant"),
    ("Bonapriso",  4.0270,  9.7040,  300,  120,    400,  1.00,  "résidentiel sud"),
    ("Deïdo",      4.0680,  9.7050,  250,  100,    350,  1.00,  "rive droite"),
    ("New-Bell",   4.0530,  9.7150,  250,  100,    350,  1.00,  "quartier populaire dense"),
    ("Bonabéri",   4.0850,  9.6600,  300,  130,    500,  1.15,  "rive gauche, passage du pont"),
    ("Makepe",     4.0730,  9.7550,  300,  115,    400,  1.00,  "est de la ville"),
]
ZONE_HALF_LAT = 0.0060  # ~0,66 km
ZONE_HALF_LNG = 0.0060  # ~0,66 km à cette latitude

N_DRIVERS = 5

# Noms plausibles (Douala : mélange sawa / beti / bamiléké), motos courantes en moto-taxi.
DRIVERS = [
    # sub_suffix, full name,           plate,          brand,     model,      class,      phone
    (1, "Emmanuel Ndoumbè", "LT 4821 AC", "Sanili",  "SL125-9",  "standard", "+237690110201"),
    (2, "Aristide Mbarga",  "LT 3907 BD", "Nanfang",  "NF125-8",  "premium",  "+237690110202"),
    (3, "Cédric Ewané",     "LT 5563 AE", "Haojin",   "HJ150-7",  "standard", "+237690110203"),
    (4, "Guy Njoya",        "LT 2288 CF", "Royal",    "RY125",    "standard", "+237690110204"),
    (5, "Roland Kotto",     "LT 6142 AG", "Kymco",    "GY6-125",  "standard", "+237690110205"),
]

CLIENT_SUB = "babana-demo-client-1"
CLIENT_NAME = "Nadège Eloundou"
CLIENT_EMAIL = "nadege.eloundou@example.cm"
CLIENT_PHONE = "+237699450102"
CLIENT_EMERGENCY = "+237699887766"

SUPERVISOR_LOGIN = "superviseur.demo"
SUPERVISOR_NAME = "Béatrice Manga"
SUPERVISOR_EMAIL = "beatrice.manga@example.cm"

# Historique : (jours dans le passé, indice chauffeur 0-based, quartier départ, quartier arrivée)
HISTORY = [
    (13, 0, "Akwa", "Bonapriso"),
    (11, 1, "Deïdo", "Akwa"),
    (9,  0, "New-Bell", "Makepe"),
    (8,  2, "Bonapriso", "Bonabéri"),
    (6,  1, "Akwa", "Deïdo"),
    (5,  3, "Bonabéri", "Akwa"),
    (3,  2, "New-Bell", "Bonapriso"),
    (1,  0, "Makepe", "Akwa"),
    # Activité du chauffeur 1 sur six mois : l'écran « Ma caisse » trace la recette encaissée par
    # jour, par semaine et par mois -- chaque vue doit avoir des barres à montrer (CLAUDE.md,
    # « peupler un écran, ce n'est pas peupler une liste »).
    (0,  0, "Akwa", "Deïdo"),
    (2,  0, "Deïdo", "Bonapriso"),
    (4,  0, "Bonapriso", "Akwa"),
    (4,  0, "Akwa", "New-Bell"),
    (17, 0, "New-Bell", "Akwa"),
    (24, 0, "Akwa", "Makepe"),
    (31, 0, "Makepe", "Deïdo"),
    (40, 0, "Deïdo", "Akwa"),
    (58, 0, "Bonabéri", "Akwa"),
    (75, 0, "Akwa", "Bonapriso"),
    (100, 0, "Bonapriso", "New-Bell"),
    (130, 0, "New-Bell", "Makepe"),
    (160, 0, "Makepe", "Akwa"),
]


# --------------------------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------------------------

def zone_polygon(lat, lng):
    d_lat, d_lng = ZONE_HALF_LAT, ZONE_HALF_LNG
    ring = [
        [lng - d_lng, lat - d_lat],
        [lng + d_lng, lat - d_lat],
        [lng + d_lng, lat + d_lat],
        [lng - d_lng, lat + d_lat],
        [lng - d_lng, lat - d_lat],
    ]
    return json.dumps({"type": "Polygon", "coordinates": [ring]})


def haversine_m(a_lat, a_lng, b_lat, b_lng):
    r = 6371000.0
    p1, p2 = math.radians(a_lat), math.radians(b_lat)
    dp = math.radians(b_lat - a_lat)
    dl = math.radians(b_lng - a_lng)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def get_or_create(model, domain, vals, label):
    rec = env[model].sudo().search(domain, limit=1)
    if rec:
        return rec, False
    rec = env[model].sudo().create(vals)
    info("+ %s : %s", label, vals.get("name") or vals.get("license_plate") or domain)
    return rec, True


# --------------------------------------------------------------------------------------------
# Pièces de démonstration (D63) : un PDF généré à la volée, jamais un binaire commité, jamais
# une pièce crédible -- « DOCUMENT DE DÉMONSTRATION » en toutes lettres, le nom du chauffeur, le
# type de pièce. Construit à la main (aucune dépendance nouvelle : pas de Pillow pour trois
# lignes de texte -- CLAUDE.md, "Pas de dépendance nouvelle sans nécessité"). Un PDF plutôt qu'un
# JPEG/PNG : `action_preview` (babana_driver_document.py) ouvre la pièce dans un nouvel onglet
# via une URL signée -- le navigateur rend un PDF directement, sans viewer dédié à écrire pour
# autant. Choix d'implémentation, pas un écart : à signaler si un usage futur exige un format
# raster (miniature intégrée, par exemple).
# --------------------------------------------------------------------------------------------

def _pdf_escape(text):
    data = text.encode("latin-1", errors="replace")
    return data.replace(b"\\", b"\\\\").replace(b"(", b"\\(").replace(b")", b"\\)")


def _pdf_content_stream(lines):
    parts = [b"BT"]
    for text, font, size, y in lines:
        parts.append(b"/%s %d Tf" % (font.encode("ascii"), size))
        parts.append(b"1 0 0 1 40 %d Tm" % y)
        parts.append(b"(%s) Tj" % _pdf_escape(text))
    parts.append(b"ET")
    return b"\n".join(parts)


def build_demo_profile_photo(driver_name):
    """Photo de profil de démonstration (15 novembre) : un portrait stylisé aux initiales, en JPEG
    -- D63, l'écran du client affiche une image réelle, pas une ligne qui pointe vers rien."""
    import io

    from PIL import Image, ImageDraw, ImageFont

    palette = [(26, 158, 92), (62, 123, 250), (229, 72, 77), (245, 158, 11), (124, 58, 237)]
    color = palette[sum(map(ord, driver_name)) % len(palette)]
    size = 512
    image = Image.new("RGB", (size, size), color)
    draw = ImageDraw.Draw(image)
    # Buste et tête, en clair sur le fond : on reconnaît un portrait même sans visage.
    draw.ellipse((156, 96, 356, 296), fill=(245, 245, 245))
    draw.ellipse((86, 320, 426, 660), fill=(245, 245, 245))
    initials = "".join(part[0] for part in driver_name.split()[:2]).upper()
    try:
        font = ImageFont.load_default(size=96)
    except TypeError:  # Pillow < 10.1
        font = ImageFont.load_default()
    box = draw.textbbox((0, 0), initials, font=font)
    draw.text(((size - (box[2] - box[0])) / 2, 150 + (100 - (box[3] - box[1])) / 2), initials, fill=color, font=font)
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG", quality=85)
    return buffer.getvalue()


def build_demo_document_pdf(driver_name, document_label):
    """PDF minimal, valide (xref explicite), une page, deux polices standard (aucune police à
    embarquer -- Helvetica/Helvetica-Bold font partie du jeu de 14 polices que tout lecteur PDF
    doit fournir). Encodage WinAnsi : couvre les accents des noms de chauffeurs (é, è)."""
    lines = [
        ("DOCUMENT DE DÉMONSTRATION", "F2", 22, 250),
        (driver_name, "F1", 16, 200),
        (document_label, "F1", 14, 170),
        ("babana.cm -- jeu de données de démonstration, aucune valeur réelle",
         "F1", 9, 40),
    ]
    content = _pdf_content_stream(lines)
    objects = [
        b"<< /Type /Catalog /Pages 2 0 R >>",
        b"<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
        b"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 320] "
        b"/Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> /Contents 4 0 R >>",
        b"<< /Length %d >>\nstream\n%s\nendstream" % (len(content), content),
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
        b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    ]

    buf = bytearray(b"%PDF-1.4\n")
    offsets = []
    for i, obj in enumerate(objects, start=1):
        offsets.append(len(buf))
        buf += b"%d 0 obj\n" % i
        buf += obj
        buf += b"\nendobj\n"
    xref_offset = len(buf)
    n = len(objects) + 1
    buf += b"xref\n0 %d\n" % n
    buf += b"0000000000 65535 f \n"
    for off in offsets:
        buf += b"%010d 00000 n \n" % off
    buf += b"trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF" % (n, xref_offset)
    return bytes(buf)


# --------------------------------------------------------------------------------------------
# 1. Devise : XAF est désormais EXIGÉE à l'installation du module (D53,
#    addons/babana/__init__.py::_require_xaf_currency). Ce n'est donc plus au seed de la poser
#    -- il ne fait plus que vérifier, et échoue bruyamment si quelque chose l'a défaite. Une
#    base qui arrive ici en USD a chargé des données de démonstration (without_demo doit valoir
#    `all`) ou n'est pas fraîche : autant le savoir avant de semer 700 « XAF » qui n'en sont pas.
# --------------------------------------------------------------------------------------------

def ensure_currency():
    xaf = env.ref("base.XAF", raise_if_not_found=False)
    if not xaf or env.company.currency_id != xaf:
        raise SystemExit(
            "seed : la devise de la société est %s, pas XAF -- le hook D53 aurait dû l'imposer "
            "à l'installation. Base non fraîche, ou données de démonstration chargées "
            "(services/odoo/config/odoo.conf : without_demo = all). `make reset` puis "
            "réinstaller." % (env.company.currency_id.name or "absente")
        )
    info("devise de la société : XAF (exigée par D53)")


# --------------------------------------------------------------------------------------------
# 2. Zones + grilles tarifaires
# --------------------------------------------------------------------------------------------

def ensure_zones():
    from odoo import fields as odoo_fields

    # Grilles valides « depuis toujours » pour le pilote : sans quoi l'historique de courses
    # (jusqu'à deux semaines en arrière) ne trouverait aucune règle applicable -- active_from
    # d'une règle fraîchement créée vaut aujourd'hui (babana_fare_rule.py).
    rule_active_from = odoo_fields.Date.to_string(
        odoo_fields.Date.today() - timedelta(days=730)
    )
    by_name = {}
    for name, lat, lng, base, per_km, minimum, surge, note in ZONES:
        zone, _ = get_or_create(
            "babana.zone",
            [("name", "=", name)],
            {
                "name": name,
                "priority": 10,
                "is_default": False,
                "polygon_geojson": zone_polygon(lat, lng),
            },
            "zone",
        )
        by_name[name] = (zone, (lat, lng))

        get_or_create(
            "babana.fare.rule",
            [("name", "=", "Grille %s" % name)],
            {
                "name": "Grille %s" % name,
                "zone_id": zone.id,
                "base_fare": float(base),
                "price_per_km": float(per_km),
                "minimum_fare": float(minimum),
                "surge_multiplier": float(surge),
                "priority": 10,
                "active_from": rule_active_from,
            },
            "grille",
        )
    return by_name


# --------------------------------------------------------------------------------------------
# 3. Client + superviseur
# --------------------------------------------------------------------------------------------

def verify_phone(partner, phone):
    """Numéro vérifié du compte de démonstration : c'est lui qui permet de se connecter par OTP
    (le numéro EST l'identité). Les deux champs s'écrivent ensemble (contrainte de cohérence)."""
    from odoo import fields as odoo_fields

    partner.sudo().write(
        {
            "babana_phone": phone,
            "babana_phone_verified": True,
            "babana_phone_verified_at": odoo_fields.Datetime.now(),
        }
    )


def ensure_client():
    user = env["res.users"].sudo().search([("google_sub", "=", CLIENT_SUB)], limit=1)
    if not user:
        user = env["res.users"].sudo()._babana_find_or_create_from_google(
            sub=CLIENT_SUB, email=CLIENT_EMAIL, name=CLIENT_NAME, role="client"
        )
        info("+ client : %s", CLIENT_NAME)
    user.partner_id.sudo().write(
        {
            "phone": CLIENT_PHONE,
            "babana_emergency_contact": CLIENT_EMERGENCY,
        }
    )
    verify_phone(user.partner_id, CLIENT_PHONE)
    # Photo de profil (13 décembre) : le chauffeur de sa course la voit sur son panneau, elle
    # s'affiche sur son profil -- une image réelle, par le même chemin que l'app (D63).
    if not user.partner_id.sudo().babana_photo_key:
        user.partner_id._babana_set_photo(build_demo_profile_photo(CLIENT_NAME), "image/jpeg", "profile_photo.jpg")
        info("+ photo de profil : %s", CLIENT_NAME)
    return user


def ensure_supervisor():
    user = env["res.users"].sudo().search([("login", "=", SUPERVISOR_LOGIN)], limit=1)
    if user:
        return user
    groups = [
        env.ref("base.group_user").id,
        env.ref("babana.group_babana_supervisor").id,
    ]
    user = env["res.users"].sudo().create(
        {
            "name": SUPERVISOR_NAME,
            "login": SUPERVISOR_LOGIN,
            "email": SUPERVISOR_EMAIL,
            "groups_id": [(6, 0, groups)],
        }
    )
    info("+ superviseur : %s (%s)", SUPERVISOR_NAME, SUPERVISOR_LOGIN)
    return user


# --------------------------------------------------------------------------------------------
# 4. Flotte : chauffeurs approuvés, motos, documents, affectations
# --------------------------------------------------------------------------------------------

def ensure_fleet():
    from odoo import fields as odoo_fields
    from odoo.addons.babana.models.babana_driver_document import DOCUMENT_TYPES
    from odoo.addons.babana.services import storage

    document_labels = dict(DOCUMENT_TYPES)
    drivers = []
    for suffix, name, plate, brand, model, vclass, phone in DRIVERS:
        sub = "babana-demo-driver-%d" % suffix
        user = env["res.users"].sudo().search([("google_sub", "=", sub)], limit=1)
        if not user:
            user = env["res.users"].sudo()._babana_find_or_create_from_google(
                sub=sub, email="%s@drivers.example.cm" % sub, name=name, role="driver"
            )
        driver = user._babana_driver()
        if user.partner_id:
            user.partner_id.sudo().write({"phone": phone})
            verify_phone(user.partner_id, phone)

        # a ter. solde prépayé (15 novembre) : une recharge de démonstration, sans quoi aucun
        #    chauffeur de démonstration ne peut passer en ligne.
        if not env["babana.driver.wallet.movement"].sudo().search_count([("driver_id", "=", driver.id)]):
            env["babana.driver.wallet.movement"].sudo().create(
                {"driver_id": driver.id, "movement_type": "topup", "amount": 10000, "reference": "DEMO-%d" % suffix}
            )

        # a bis. photo de profil validée (15 novembre), y compris pour un chauffeur déjà approuvé
        #    par un seed antérieur : c'est elle que le client voit sur la fiche de son chauffeur.
        if not env["babana.driver.document"].sudo().search_count(
            [("driver_id", "=", driver.id), ("document_type", "=", "profile_photo")]
        ):
            key = "seed/%s/profile_photo.jpg" % sub
            storage.upload(key, build_demo_profile_photo(name), "image/jpeg")
            env["babana.driver.document"].sudo().create(
                {
                    "driver_id": driver.id,
                    "document_type": "profile_photo",
                    "storage_key": key,
                    "mime_type": "image/jpeg",
                    "verification_status": "verified",
                }
            )

        if driver.state != "approved":
            # a. documents vérifiés (permis daté, pièce d'identité), avec un fichier réel
            #    téléversé derrière -- D63 : un enregistrement qui pointe vers rien remplit une
            #    ligne, pas un écran. Même chemin que l'application (storage.upload()), jamais un
            #    appel direct au client S3.
            for dtype in ("license", "id_card"):
                exists = env["babana.driver.document"].sudo().search_count(
                    [("driver_id", "=", driver.id), ("document_type", "=", dtype)]
                )
                if not exists:
                    key = "seed/%s/%s.pdf" % (sub, dtype)
                    pdf_bytes = build_demo_document_pdf(name, document_labels[dtype])
                    storage.upload(key, pdf_bytes, "application/pdf")
                    vals = {
                        "driver_id": driver.id,
                        "document_type": dtype,
                        "storage_key": key,
                        "mime_type": "application/pdf",
                        "verification_status": "verified",
                    }
                    if dtype == "license":
                        vals["expires_on"] = odoo_fields.Date.to_string(
                            odoo_fields.Date.today() + timedelta(days=520)
                        )
                    env["babana.driver.document"].sudo().create(vals)

            # b. moto
            moto, _ = get_or_create(
                "babana.motorcycle",
                [("license_plate", "=", plate)],
                {
                    "license_plate": plate,
                    "brand": brand,
                    "model": model,
                    "year": 2022,
                    "vehicle_class": vclass,
                    "insurer": "Activa Assurances",
                    "insurance_policy_number": "AC-2026-%05d" % (7000 + suffix),
                    "insurance_expires_on": odoo_fields.Date.to_string(
                        odoo_fields.Date.today() + timedelta(days=260)
                    ),
                    "registration_reference": "CG-DLA-%05d" % (4000 + suffix),
                },
                "moto",
            )

            # c. affectation durable (écrit moto.driver_id via son create())
            open_assign = env["babana.assignment"].sudo().search_count(
                [("driver_id", "=", driver.id), ("end_date", "=", False)]
            )
            if not open_assign:
                env["babana.assignment"].sudo().create(
                    {"motorcycle_id": moto.id, "driver_id": driver.id}
                )
            driver.invalidate_recordset()

            # d. approbation (crée la fiche hr.employee -- seule écriture RH du système)
            driver.sudo().action_approve(new_employee_name=name)
            info("+ chauffeur approuvé : %s [%s, %s]", name, plate, vclass)

        # Le numéro que le client appelle (D42) est celui de la fiche employé, pas du partenaire :
        # sans lui, le bouton « Appeler » n'apparaît pas sur l'écran de suivi (vu le 30 octobre).
        if driver.employee_id and driver.employee_id.mobile_phone != phone:
            driver.employee_id.sudo().write({"mobile_phone": phone})

        if not driver.is_online:
            driver.sudo().write({"is_online": True})

        drivers.append(driver)
    return drivers


# --------------------------------------------------------------------------------------------
# 5. Historique de courses terminées
# --------------------------------------------------------------------------------------------

def reference_route(origin, destination):
    """Distance/durée de référence : la vraie doublure mock-maps si elle répond (comme une
    estimation réelle), sinon un repli local plausible pour que le seed n'échoue jamais sur un
    hoquet réseau. Renvoie (distance_m, duration_s, polyline)."""
    from odoo.addons.babana.services import routing

    try:
        r = routing.get_reference_route(
            env,
            origin=origin,
            destination=destination,
            vehicle_class="standard",
            at_datetime=datetime.now(),
        )
        return int(r.distance_meters), int(r.duration_seconds), r.polyline or ""
    except Exception as exc:  # noqa: BLE001 -- routing.RouteUnavailable et cie
        crow = haversine_m(origin[0], origin[1], destination[0], destination[1])
        dist = int(crow * 1.35)  # facteur route/vol d'oiseau, ordre de grandeur urbain
        dur = int(dist / 6.5)  # ~23 km/h moyen en ville
        info("mock-maps indisponible (%s) -- repli local : %d m", exc, dist)
        return dist, dur, ""


def make_history(client_user, drivers, zones_by_name):
    from odoo import fields as odoo_fields
    from odoo.addons.babana.services import pricing

    partner = client_user.partner_id
    rounding_step = env["babana.fare.rule"].sudo()._default_rounding_step()
    made = 0
    # D57 : `action_settle` enregistre l'envoi automatique de la facture au commit
    # (`_babana_settle_send_invoice_email_async`) -- ce script tourne sous `odoo shell`, un
    # processus qui se termine par `os._exit(0)` juste après (voir le bas de ce fichier), sans
    # laisser aux fils démons le temps de finir. `_wait_for_pending_invoice_emails` (main(),
    # ci-dessous) a besoin de savoir PRÉCISÉMENT quelles factures attendre.
    new_invoice_ids = []

    # Rejouabilité (docstring de tête) : la clé naturelle d'une entrée HISTORY ne peut pas être
    # un champ métier -- ni la date (calculée depuis datetime.now(), donc différente à chaque
    # nuit) ni la paire de zones (deux entrées distinctes de HISTORY peuvent la partager). Gardée
    # à part, dans ir.config_parameter, plutôt que dans pickup_label : jusqu'au 2 septembre ce
    # marqueur technique ("seed-history:1:0:Makepe>Akwa") était affiché tel quel comme adresse de
    # départ dans "Courses récentes" -- constaté en revue visuelle du back-office, jamais vu avant
    # faute d'identifiant admin (amoa/questions/REPONSES-2026-09-11.md §1).
    Param = env["ir.config_parameter"].sudo()
    seen_markers = set(json.loads(Param.get_param("babana.seed_history_markers") or "[]"))

    for days_ago, driver_ix, from_name, to_name in HISTORY:
        driver = drivers[driver_ix]
        _, (o_lat, o_lng) = zones_by_name[from_name]
        _, (d_lat, d_lng) = zones_by_name[to_name]
        # léger décalage pour ne pas empiler tous les départs sur le centroïde exact
        o_lat += 0.0011 * ((days_ago % 3) - 1)
        d_lng += 0.0011 * ((driver_ix % 3) - 1)

        when = datetime.now() - timedelta(days=days_ago, hours=(driver_ix + 1))

        marker = "seed-history:%d:%d:%s>%s" % (days_ago, driver_ix, from_name, to_name)
        if marker in seen_markers:
            continue

        pickup_zone = env["babana.zone"].sudo().resolve_point(latitude=o_lat, longitude=o_lng)
        dropoff_zone = env["babana.zone"].sudo().resolve_point(latitude=d_lat, longitude=d_lng)
        rule = env["babana.fare.rule"].sudo()._find_applicable_rule(
            zone=pickup_zone, vehicle_class="standard", at_datetime=when
        )
        dist_m, dur_s, polyline = reference_route((o_lat, o_lng), (d_lat, d_lng))

        # Approche moyenne au moment de l'estimation : inconnaissable après coup (les positions
        # ne sont pas conservées, invariant 1) -- une valeur plausible et déterministe.
        approach_m = 700 + 150 * (days_ago % 5)
        breakdown = pricing.compute_fare(
            rule._pricing_input(),
            dist_m,
            rounding_step=rounding_step,
            approach_distance_m=approach_m,
        )
        snapshot = json.dumps(_breakdown_dict(breakdown))

        quote = env["babana.quote"].sudo().create(
            {
                "client_id": partner.id,
                "pickup_latitude": o_lat,
                "pickup_longitude": o_lng,
                "dropoff_latitude": d_lat,
                "dropoff_longitude": d_lng,
                "pickup_zone_id": pickup_zone.id,
                "dropoff_zone_id": dropoff_zone.id,
                "vehicle_class": "standard",
                "distance_meters": dist_m,
                "duration_seconds": dur_s,
                "eta_seconds": dur_s,
                "approach_distance_meters": approach_m,
                "approach_driver_count": 1,
                "fare_rule_id": rule.id,
                "fare_rule_snapshot": snapshot,
                "amount": breakdown.total,
                "promo_applied": False,
                "discount_amount": breakdown.discount_amount,
                "expires_at": odoo_fields.Datetime.to_string(when + timedelta(minutes=5)),
            }
        )

        ride = env["babana.ride"].sudo().action_request(
            {
                "client_id": partner.id,
                "pickup_latitude": o_lat,
                "pickup_longitude": o_lng,
                # Le nom du quartier seul, comme un lieu désigné dans l'app : ces libellés sont
                # montrés tels quels dans « Mes courses », sur la facture et dans les destinations
                # récentes -- un suffixe « (démo) » s'y lisait pendant la démonstration.
                "pickup_label": from_name,
                "dropoff_latitude": d_lat,
                "dropoff_longitude": d_lng,
                "dropoff_label": to_name,
                "pickup_zone_id": pickup_zone.id,
                "dropoff_zone_id": dropoff_zone.id,
                "quote_id": quote.id,
                "currency_id": quote.currency_id.id,
                "estimated_amount": quote.amount,
                "reference_distance_km": dist_m / 1000.0,
                "estimated_duration_minutes": dur_s / 60.0,
                "fare_rule_id": rule.id,
                "fare_rule_snapshot": snapshot,
                "discount_amount": breakdown.discount_amount,
            }
        )
        ride.sudo().action_propose(by_partner=partner, driver=driver)
        ride.sudo().action_accept(by_driver=driver)
        ride.sudo().action_start(by_driver=driver)
        ride.sudo().action_complete(
            by_driver=driver, final_amount=ride.estimated_amount, measurement=None
        )
        ride.sudo().action_settle(by_driver=driver, amount_collected=ride.final_amount)
        new_invoice_ids.append(ride.invoice_id.id)

        # Antidater pour que l'historique s'étale sur deux semaines plutôt que de s'empiler à
        # la seconde du seed. create_date est une colonne technique : SQL direct, seul cas où
        # ce script contourne l'ORM, et seulement pour des horodatages (jamais `state`).
        env.cr.execute(
            """
            UPDATE babana_ride
               SET create_date = %s, write_date = %s,
                   requested_at = %s, proposed_at = %s, assigned_at = %s,
                   started_at = %s, completed_at = %s, settled_at = %s
             WHERE id = %s
            """,
            (when, when, when, when, when,
             when + timedelta(minutes=2), when + timedelta(minutes=17),
             when + timedelta(minutes=18), ride.id),
        )
        # Le +1 de la fin de course (priorité, 19 novembre) date de la fin de course, pas du seed.
        env.cr.execute(
            "UPDATE babana_driver_priority_movement SET occurred_at = %s WHERE ride_id = %s",
            (when + timedelta(minutes=17), ride.id),
        )
        seen_markers.add(marker)
        made += 1
        info("+ course %s : %s -> %s, %d FCFA (%s)", ride.reference, from_name, to_name,
             round(ride.final_amount), driver.employee_id.name)

    Param.set_param("babana.seed_history_markers", json.dumps(sorted(seen_markers)))
    return made, new_invoice_ids


# Notes données par la cliente de démonstration à ses courses encaissées, dans l'ordre.
DEMO_RATINGS = [5, 4, 5, 3, 5, 4, 5, 5, 4, 2, 5, 4]
# Propositions laissées sans réponse par Cédric Ewané (index 2), il y a autant de jours.
DEMO_MISSED_DAYS_AGO = [6, 4, 1]
# Aristide Mbarga (index 1) : approuvé il y a plus de 30 jours, son bonus « nouveau » est verrouillé.
DEMO_VETERAN_DAYS = 45


def make_priority_demo(client_user, drivers, zones_by_name):
    """« Ma priorité » (19 novembre) peuplée dans chacun de ses états : des avis réels (détail de
    la note), des −1 dans le journal (propositions expirées, par les vraies transitions), et un
    chauffeur dont la période « nouveau » est passée (piste verrouillée). Rejouable."""
    partner = client_user.partner_id
    Rating = env["babana.rating"].sudo()
    settled = env["babana.ride"].sudo().search(
        [("client_id", "=", partner.id), ("state", "=", "settled")], order="requested_at asc, id asc"
    )
    rated = 0
    for ride, value in zip(settled, DEMO_RATINGS):
        if not Rating.search_count([("ride_id", "=", ride.id)]):
            Rating._rate_ride(ride, partner, value)
            rated += 1

    veteran = drivers[1]
    veteran.sudo().write({"approved_at": datetime.now() - timedelta(days=DEMO_VETERAN_DAYS)})

    Param = env["ir.config_parameter"].sudo()
    if not Param.get_param("babana.seed_priority_missed"):
        driver = drivers[2]
        _, (o_lat, o_lng) = zones_by_name["Akwa"]
        _, (d_lat, d_lng) = zones_by_name["Bonapriso"]
        for days_ago in DEMO_MISSED_DAYS_AGO:
            ride = env["babana.ride"].sudo().action_request(
                {
                    "client_id": partner.id,
                    "pickup_latitude": o_lat, "pickup_longitude": o_lng, "pickup_label": "Akwa",
                    "dropoff_latitude": d_lat, "dropoff_longitude": d_lng, "dropoff_label": "Bonapriso",
                }
            )
            ride.action_propose(by_partner=partner, driver=driver)
            ride.action_reject(by_driver=None, expired=True)
            # La cliente abandonne : sa course ouverte ne doit pas bloquer la commande suivante.
            ride.action_cancel(actor_role="client", actor_record=partner)
            when = datetime.now() - timedelta(days=days_ago, hours=3)
            env.cr.execute(
                "UPDATE babana_ride SET create_date = %s, requested_at = %s, proposed_at = %s, cancelled_at = %s WHERE id = %s",
                (when, when, when, when + timedelta(minutes=1), ride.id),
            )
            env.cr.execute(
                "UPDATE babana_ride_rejection SET rejected_at = %s WHERE ride_id = %s", (when, ride.id)
            )
            env.cr.execute(
                "UPDATE babana_driver_priority_movement SET occurred_at = %s WHERE ride_id = %s", (when, ride.id)
            )
        Param.set_param("babana.seed_priority_missed", "1")
        info("+ priorité : %d propositions expirées pour %s", len(DEMO_MISSED_DAYS_AGO), driver.employee_id.name)
    info("+ priorité : %d avis posés, %s hors de sa période « nouveau »", rated, veteran.employee_id.name)


def make_ride_with_stops(client_user, drivers, zones_by_name):
    """Une course réglée qui peuple l'onglet « Arrêts » de la fiche de course (L4-14) : un
    arrêt prévu à la commande, un arrêt ajouté en cours de course (sa cotation acceptée
    conservée), un « Arrêt client » imprévu. Passe par les vraies méthodes du modèle, puis
    antidate les horodatages comme make_history. Rejouable (marqueur)."""
    from odoo.addons.babana.services import pricing

    Param = env["ir.config_parameter"].sudo()
    marker = "babana.seed_stops_ride"
    if Param.get_param(marker):
        return []
    partner = client_user.partner_id
    driver = drivers[0]
    _, (o_lat, o_lng) = zones_by_name["Akwa"]
    _, (d_lat, d_lng) = zones_by_name["Bonapriso"]
    stop_lat, stop_lng = (o_lat + d_lat) / 2 + 0.004, (o_lng + d_lng) / 2
    pickup_zone = env["babana.zone"].sudo().resolve_point(latitude=o_lat, longitude=o_lng)
    dropoff_zone = env["babana.zone"].sudo().resolve_point(latitude=d_lat, longitude=d_lng)
    now = datetime.now()
    rule = env["babana.fare.rule"].sudo()._find_applicable_rule(
        zone=pickup_zone, vehicle_class="standard", at_datetime=now
    )
    first_leg = reference_route((o_lat, o_lng), (stop_lat, stop_lng))
    second_leg = reference_route((stop_lat, stop_lng), (d_lat, d_lng))
    dist_m = first_leg[0] + second_leg[0]
    breakdown = pricing.compute_fare(
        rule._pricing_input(), dist_m,
        rounding_step=rule._default_rounding_step(), approach_distance_m=800, stop_count=1,
    )
    snapshot = json.dumps(_breakdown_dict(breakdown))
    quote = env["babana.quote"].sudo().create({
        "client_id": partner.id,
        "pickup_latitude": o_lat, "pickup_longitude": o_lng,
        "dropoff_latitude": d_lat, "dropoff_longitude": d_lng,
        "pickup_zone_id": pickup_zone.id, "dropoff_zone_id": dropoff_zone.id,
        "vehicle_class": "standard",
        "stops_json": json.dumps([{"latitude": stop_lat, "longitude": stop_lng}]),
        "stop_count": 1,
        "stop_wait_snapshot": json.dumps(rule._quote_pricing_snapshot(rule._default_rounding_step())),
        "distance_meters": dist_m,
        "duration_seconds": first_leg[1] + second_leg[1],
        "eta_seconds": first_leg[1] + second_leg[1],
        "approach_distance_meters": 800, "approach_driver_count": 1,
        "fare_rule_id": rule.id, "fare_rule_snapshot": snapshot,
        "amount": breakdown.total, "discount_amount": breakdown.discount_amount,
        "expires_at": now + timedelta(minutes=5),
    })
    ride = env["babana.ride"].sudo().action_request({
        "client_id": partner.id,
        "pickup_latitude": o_lat, "pickup_longitude": o_lng, "pickup_label": "Akwa",
        "dropoff_latitude": d_lat, "dropoff_longitude": d_lng, "dropoff_label": "Bonapriso",
        "pickup_zone_id": pickup_zone.id, "dropoff_zone_id": dropoff_zone.id,
        "quote_id": quote.id, "currency_id": quote.currency_id.id,
        "estimated_amount": quote.amount, "reference_distance_km": dist_m / 1000.0,
        "estimated_duration_minutes": quote.eta_seconds / 60.0,
        "fare_rule_id": rule.id, "fare_rule_snapshot": snapshot,
        "stop_wait_snapshot": quote.stop_wait_snapshot,
        "stop_ids": [(0, 0, {
            "sequence": 1, "latitude": stop_lat, "longitude": stop_lng,
            "label": "Marché Deïdo", "kind": "planned",
        })],
    })
    ride.action_propose(by_partner=partner, driver=driver)
    ride.action_accept(by_driver=driver)
    ride.action_mark_arrived(by_driver=driver)
    ride.action_stop_departed(by_driver=driver)  # départ de la prise en charge
    ride.action_start(by_driver=driver)
    planned = ride.stop_ids
    ride.action_stop_arrived(by_driver=driver, stop_public_id=planned.public_id)
    ride.action_stop_departed(by_driver=driver, stop_public_id=planned.public_id)
    added_quote = ride.action_quote_added_stop(
        by_partner=partner, latitude=d_lat + 0.003, longitude=d_lng - 0.003, label="Pharmacie Bonapriso"
    )
    added = ride.action_confirm_added_stop(by_partner=partner, quote=added_quote)
    ride.action_stop_arrived(by_driver=driver, stop_public_id=added.public_id)
    ride.action_stop_departed(by_driver=driver, stop_public_id=added.public_id)
    unplanned = ride.action_stop_unplanned(by_driver=driver, latitude=d_lat + 0.001, longitude=d_lng)
    ride.action_stop_departed(by_driver=driver, stop_public_id=unplanned.public_id)
    # Horodatages plausibles AVANT la fin de course, pour que le prix final (L4-15) facture une
    # vraie attente : 6 min à la prise en charge (3 facturées), 5 min au premier arrêt (3), 2 min
    # 30 au second (0, gratuité), 4 min à l'« Arrêt client » (2) -- 8 minutes en tout. Même
    # exception à l'ORM que make_history : des horodatages seulement, jamais `state`.
    when = datetime.now() - timedelta(minutes=40)
    env.cr.execute(
        """
        UPDATE babana_ride
           SET create_date = %s, requested_at = %s, proposed_at = %s, assigned_at = %s,
               arrived_at = %s, pickup_departed_at = %s, started_at = %s
         WHERE id = %s
        """,
        (when - timedelta(minutes=8), when - timedelta(minutes=8), when - timedelta(minutes=8),
         when - timedelta(minutes=7), when, when + timedelta(minutes=6),
         when + timedelta(minutes=6), ride.id),
    )
    for stop, arrived, departed in ((planned, 12, 17), (added, 24, 26.5), (unplanned, 30, 34)):
        env.cr.execute(
            "UPDATE babana_ride_stop SET arrived_at = %s, departed_at = %s WHERE id = %s",
            (when + timedelta(minutes=arrived), when + timedelta(minutes=departed), stop.id),
        )
    env.cr.execute(
        "UPDATE babana_quote SET confirmed_at = %s WHERE id = %s",
        (when + timedelta(minutes=20), added_quote.id),
    )
    env.invalidate_all()
    ride.action_complete(by_driver=driver, measurement=None)
    ride.action_settle(by_driver=driver, amount_collected=ride.final_amount)

    # L4-16 : le trajet enregistré, pour que « Rejouer le trajet » montre une vraie trace. Pas de
    # mesure temps réel ici : c'est la copie du téléphone qui est retenue, comme en vrai quand le
    # service temps réel n'a rien laissé. Un point toutes les 30 s, le long des tronçons, immobile
    # pendant les attentes.
    legs = [
        ((o_lat, o_lng), (planned.latitude, planned.longitude), 6, 12, 17),
        ((planned.latitude, planned.longitude), (added.latitude, added.longitude), 17, 24, 26.5),
        ((added.latitude, added.longitude), (unplanned.latitude, unplanned.longitude), 26.5, 30, 34),
        ((unplanned.latitude, unplanned.longitude), (d_lat, d_lng), 34, 40, 40),
    ]
    phone_points = []
    for (a_lat, a_lng), (b_lat, b_lng), leave, arrive, depart in legs:
        minute = leave
        while minute <= depart:
            ratio = 1.0 if minute >= arrive else (minute - leave) / max(arrive - leave, 0.5)
            phone_points.append({
                "latitude": a_lat + (b_lat - a_lat) * ratio,
                "longitude": a_lng + (b_lng - a_lng) * ratio,
                "capturedAt": (when + timedelta(minutes=minute)).isoformat() + "Z",
                "accuracyMeters": 6,
            })
            minute += 0.5
    ride._babana_store_phone_track(phone_points)
    Param.set_param(marker, ride.reference)
    info("+ course avec arrêts %s : Akwa -> Bonapriso, %d FCFA dont %d d'attente",
         ride.reference, round(ride.final_amount), round(ride.wait_fare_amount))
    return [ride.invoice_id.id]


def _wait_for_pending_invoice_emails(invoice_ids, *, timeout_seconds=120.0):
    """D57 : l'envoi automatique de la facture part en fil démon APRÈS le commit
    (`babana_ride_invoice.py::_babana_settle_send_invoice_email_async`, même patron que
    `services/push.py::notify_users_async`). Ce script se termine par `os._exit(0)` -- un fil
    démon encore en vol à cet instant est tué net, sans avoir eu la chance de poser
    `babana_mail_id`/`babana_mail_error`. Sans cette attente, chaque course semée afficherait
    « Non envoyée » indéfiniment : un écran jamais peuplé, exactement ce que le corollaire sur
    les données de CLAUDE.md interdit (« un écran ouvert sur un état vide n'a pas été vu, il a
    été effleuré »).

    Attente BORNÉE et déterministe -- on interroge l'état réel de chaque facture, jamais un
    délai fixe (même politique que test_realtime_commit_hook.py, corrigée ce soir même pour la
    raison inverse : un délai fixe ne prouve ni ne borne rien).

    Le plafond est volontairement large (120 s) : vérifié en conditions réelles (`workers = 0`,
    services/odoo/config/odoo.conf -- un seul processus multi-fils, sans le pool de travailleurs
    d'une vraie mise en production) qu'un fil démon peut mettre plus de 30 s à obtenir du temps
    CPU derrière une suite de tests qui vient de tourner, même pour un échec de précondition qui
    ne fait ni rendu PDF ni appel SMTP -- pas une latence réseau, une latence d'ordonnancement.
    Écrit dans code/docs/odoo-pitfalls.md."""
    if not invoice_ids:
        return
    import time

    AccountMove = env["account.move"].sudo()
    deadline = time.monotonic() + timeout_seconds
    remaining = set(invoice_ids)
    while remaining and time.monotonic() < deadline:
        done = AccountMove.browse(list(remaining)).filtered(
            lambda m: m.babana_mail_id or m.babana_mail_error
        )
        remaining -= set(done.ids)
        if remaining:
            time.sleep(0.25)
    if remaining:
        info(
            "attention : %d envoi(s) automatique(s) de facture encore en vol après %.0fs -- "
            "ces courses semées afficheront 'Non envoyée' (invoice_email_state) tant qu'un "
            "envoi (automatique ou le bouton manuel) n'aura pas abouti.",
            len(remaining), timeout_seconds,
        )


def _breakdown_dict(b):
    # Tous les champs du détail, comme controllers/quote.py -- une liste recopiée ici avait perdu
    # `stop_fare` (L2-08) : le détail gelé d'une course à arrêts ne sommait plus à son total.
    import dataclasses

    return dataclasses.asdict(b)


# --------------------------------------------------------------------------------------------
# Point d'entrée
# --------------------------------------------------------------------------------------------

def make_direct_ride(drivers, zones_by_name):
    """Une course directe réglée (27 novembre) : un client pris dans la rue par son seul nom --
    peuple le filtre « Courses directes », la colonne « Origine » de la liste des courses et
    l'historique du chauffeur (sans note du client). Passe par la vraie transition
    (`action_create_direct`), depuis une estimation directe sans prise en charge. Rejouable
    (marqueur)."""
    from odoo.addons.babana.services import pricing

    Param = env["ir.config_parameter"].sudo()
    marker = "babana.seed_direct_ride"
    if Param.get_param(marker):
        return []
    driver = drivers[1] if len(drivers) > 1 else drivers[0]
    _, (o_lat, o_lng) = zones_by_name["Bonapriso"]
    _, (d_lat, d_lng) = zones_by_name["Akwa"]
    pickup_zone = env["babana.zone"].sudo().resolve_point(latitude=o_lat, longitude=o_lng)
    dropoff_zone = env["babana.zone"].sudo().resolve_point(latitude=d_lat, longitude=d_lng)
    now = datetime.now()
    rule = env["babana.fare.rule"].sudo()._find_applicable_rule(
        zone=pickup_zone, vehicle_class="standard", at_datetime=now
    )
    dist_m, duration_s, _ = reference_route((o_lat, o_lng), (d_lat, d_lng))
    breakdown = pricing.compute_fare(
        rule._pricing_input(), dist_m, rounding_step=rule._default_rounding_step(), approach_distance_m=0
    )
    snapshot = json.dumps(_breakdown_dict(breakdown))
    quote = env["babana.quote"].sudo().create({
        "client_id": driver.user_id.partner_id.id,
        "direct": True,
        "pickup_latitude": o_lat, "pickup_longitude": o_lng,
        "dropoff_latitude": d_lat, "dropoff_longitude": d_lng,
        "pickup_zone_id": pickup_zone.id, "dropoff_zone_id": dropoff_zone.id,
        "vehicle_class": "standard",
        "stop_wait_snapshot": json.dumps(rule._quote_pricing_snapshot(rule._default_rounding_step())),
        "distance_meters": dist_m, "duration_seconds": duration_s, "eta_seconds": duration_s,
        "approach_distance_meters": 0, "approach_driver_count": 0,
        "fare_rule_id": rule.id, "fare_rule_snapshot": snapshot,
        "amount": breakdown.total, "discount_amount": breakdown.discount_amount,
        "expires_at": now + timedelta(minutes=5),
    })
    client = env["res.partner"].sudo().create({"name": "Mama Rose", "babana_direct_client": True})
    ride = env["babana.ride"].sudo().action_create_direct({
        "client_id": client.id,
        "pickup_latitude": o_lat, "pickup_longitude": o_lng, "pickup_label": "Bonapriso",
        "dropoff_latitude": d_lat, "dropoff_longitude": d_lng, "dropoff_label": "vers Marché Sandaga",
        "pickup_zone_id": pickup_zone.id, "dropoff_zone_id": dropoff_zone.id,
        "quote_id": quote.id, "currency_id": quote.currency_id.id,
        "estimated_amount": quote.amount, "reference_distance_km": dist_m / 1000.0,
        "estimated_duration_minutes": duration_s / 60.0,
        "fare_rule_id": rule.id, "fare_rule_snapshot": snapshot,
        "stop_wait_snapshot": quote.stop_wait_snapshot,
    }, driver=driver)
    ride.action_start(by_driver=driver)
    ride.action_complete(by_driver=driver, measurement=None)
    ride.action_settle(by_driver=driver, amount_collected=ride.final_amount)
    Param.set_param(marker, ride.reference)
    info("+ course directe %s : %s, Bonapriso -> Akwa, %d FCFA", ride.reference, client.name, round(ride.final_amount))
    return [ride.invoice_id.id] if ride.invoice_id else []


# Parrainage (28 novembre) : clients inscrits par Emmanuel Ndoumbè (index 0). Nom, numéro, issue.
# Le deuxième n'a pas donné de nom : le chauffeur voit son numéro masqué.
REFERRED_CLIENTS = [
    ("Aïcha Ndongo", "+237690220301", "rewarded"),
    (None, "+237690220302", "pending"),
    ("Boris Tchoupo", "+237690220303", "pending"),
    ("Compte en double", "+237690220304", "cancelled"),
]


def make_referral_demo(drivers, zones_by_name):
    """Parrainage (28 novembre) : quatre clients rattachés au code d'Emmanuel Ndoumbè -- une prime
    versée (première course réglée avec Aristide Mbarga, par la vraie transition), deux en attente,
    un annulé au back-office. Peuple l'écran « Parrainer un client » de l'app Chauffeur, le menu
    Parrainage et l'onglet de la fiche chauffeur. Rejouable (marqueur)."""
    from odoo.addons.babana.services import pricing

    Param = env["ir.config_parameter"].sudo()
    marker = "babana.seed_referrals"
    if Param.get_param(marker):
        return []
    sponsor, other = drivers[0], drivers[1]
    Referral = env["babana.referral"].sudo()
    new_invoice_ids = []
    for name, phone, outcome in REFERRED_CLIENTS:
        user = env["res.users"].sudo()._babana_find_or_create_from_phone(phone=phone, role="client")
        if name:
            user.sudo().write({"name": name})
        referral = Referral._babana_link(user, sponsor.referral_code)
        if outcome == "cancelled":
            referral.write({"cancel_reason": "Deuxième compte du même client (démonstration)."})
            referral.action_cancel()
        elif outcome == "rewarded":
            _, (o_lat, o_lng) = zones_by_name["Deïdo"]
            _, (d_lat, d_lng) = zones_by_name["Akwa"]
            pickup_zone = env["babana.zone"].sudo().resolve_point(latitude=o_lat, longitude=o_lng)
            dropoff_zone = env["babana.zone"].sudo().resolve_point(latitude=d_lat, longitude=d_lng)
            now = datetime.now()
            rule = env["babana.fare.rule"].sudo()._find_applicable_rule(
                zone=pickup_zone, vehicle_class="standard", at_datetime=now
            )
            dist_m, duration_s, _ = reference_route((o_lat, o_lng), (d_lat, d_lng))
            breakdown = pricing.compute_fare(
                rule._pricing_input(), dist_m, rounding_step=rule._default_rounding_step(), approach_distance_m=800
            )
            snapshot = json.dumps(_breakdown_dict(breakdown))
            quote = env["babana.quote"].sudo().create({
                "client_id": user.partner_id.id,
                "pickup_latitude": o_lat, "pickup_longitude": o_lng,
                "dropoff_latitude": d_lat, "dropoff_longitude": d_lng,
                "pickup_zone_id": pickup_zone.id, "dropoff_zone_id": dropoff_zone.id,
                "vehicle_class": "standard",
                "distance_meters": dist_m, "duration_seconds": duration_s, "eta_seconds": duration_s,
                "approach_distance_meters": 800, "approach_driver_count": 1,
                "fare_rule_id": rule.id, "fare_rule_snapshot": snapshot,
                "amount": breakdown.total, "discount_amount": breakdown.discount_amount,
                "expires_at": now + timedelta(minutes=5),
            })
            ride = env["babana.ride"].sudo().action_request({
                "client_id": user.partner_id.id,
                "pickup_latitude": o_lat, "pickup_longitude": o_lng, "pickup_label": "Deïdo",
                "dropoff_latitude": d_lat, "dropoff_longitude": d_lng, "dropoff_label": "Akwa",
                "pickup_zone_id": pickup_zone.id, "dropoff_zone_id": dropoff_zone.id,
                "quote_id": quote.id, "currency_id": quote.currency_id.id,
                "estimated_amount": quote.amount, "reference_distance_km": dist_m / 1000.0,
                "estimated_duration_minutes": duration_s / 60.0,
                "fare_rule_id": rule.id, "fare_rule_snapshot": snapshot,
                "discount_amount": breakdown.discount_amount,
            })
            ride.action_propose(by_partner=user.partner_id, driver=other)
            ride.action_accept(by_driver=other)
            ride.action_start(by_driver=other)
            ride.action_complete(by_driver=other, final_amount=ride.estimated_amount, measurement=None)
            ride.action_settle(by_driver=other, amount_collected=ride.final_amount)
            if ride.invoice_id:
                new_invoice_ids.append(ride.invoice_id.id)
        info("+ parrainage : %s -> %s (%s)", sponsor.employee_id.name, name or phone, referral.state)
    Param.set_param(marker, sponsor.referral_code)
    return new_invoice_ids


def make_wallet_requests_demo(drivers):
    """Demandes de solde (28 novembre) pour Emmanuel Ndoumbè : une recharge effectuée à l'agence
    (reçu), un retrait refusé (motif), une recharge en attente. Peuple l'historique de l'écran
    « Solde » de l'app Chauffeur et le menu « Demandes de solde » (une demande à valider). Rejouable
    (marqueur) ; passe par les vraies méthodes, jamais par une écriture directe."""
    Param = env["ir.config_parameter"].sudo()
    marker = "babana.seed_wallet_requests"
    if Param.get_param(marker):
        return
    driver = drivers[0]
    Request = env["babana.driver.wallet.request"].sudo()

    def pending(kind):
        return Request.search_count([("driver_id", "=", driver.id), ("request_type", "=", kind), ("state", "=", "pending")])

    # Chaque étape vérifie la place libre : une base de développement peut déjà avoir une demande
    # en attente (une par type), sans que les autres étapes en pâtissent.
    if not pending("withdrawal"):
        Request._babana_request(driver, "withdrawal", 1000)._babana_reject(
            "Le chauffeur ne s'est pas présenté à l'agence (démonstration)."
        )
    if not pending("topup"):
        Request._babana_request(driver, "topup", 3000)._babana_complete("R-DEMO-0101")
    if not pending("topup"):
        Request._babana_request(driver, "topup", 5000)
    Param.set_param(marker, "1")
    info("demandes de solde de %s : %s" % (driver.display_name, ", ".join(
        "%s %s" % (r.request_type, r.state) for r in Request.search([("driver_id", "=", driver.id)])
    )))


def make_audio_recording_demo(drivers):
    """Enregistrement audio (28 novembre) : un vrai fichier .m4a (voix de synthèse, 4 s), reçu
    d'Emmanuel Ndoumbè par le même chemin que l'application -- le menu « Enregistrements audio »
    a une ligne, et « Écouter » joue un son (D63 : une ligne qui pointe vers rien n'est pas un
    écran vu). Rejouable : le `clientId` fixe le rend idempotent."""
    import os

    path = "/mnt/extra-addons/babana/tests/fixtures/demo-recording.m4a"
    if not os.path.exists(path):
        info("enregistrement audio de démonstration : fichier absent (%s)" % path)
        return
    with open(path, "rb") as handle:
        data = handle.read()
    record = env["babana.driver.audio.recording"].sudo()._babana_receive(
        drivers[0],
        client_id="seed-demo-recording",
        data=data,
        declared_type="audio/mp4",
        recorded_at=datetime.now() - timedelta(hours=2),
        duration_seconds=4,
        ride_public_id=None,
    )
    info("enregistrement audio de démonstration : #%s pour %s" % (record.id, drivers[0].display_name))


def make_ride_reports_demo(client):
    """Signalements de course (RIDE-REPORT, 20 décembre) : de quoi peupler la liste « Signalements »
    du back-office -- un objet oublié par le client de démonstration, un paiement non reçu signalé
    par le chauffeur de la même course. Idempotent."""
    Report = env["babana.ride.report"].sudo()
    ride = env["babana.ride"].sudo().search(
        [("client_id", "=", client.partner_id.id), ("state", "=", "settled"), ("driver_id", "!=", False)],
        order="id desc", limit=1,
    )
    if not ride or Report.search_count([("ride_id", "=", ride.id)]):
        return
    Report._babana_report(ride=ride, user=client, role="client", kind="lost_item", note="Un sac noir oublié sous le siège.")
    if ride.driver_id.user_id:
        Report._babana_report(ride=ride, user=ride.driver_id.user_id, role="driver", kind="payment", note="Le client devait revenir payer.")
    info("+ signalements de course : %s", ride.public_id)


def make_no_helmet_report_demo(client):
    """Un « pas de casque » du client de démonstration (HELMET, 20 décembre), sur une autre course
    réglée que celle des signalements ci-dessus -- de quoi peupler le filtre « Sans casque
    passager ». Idempotent."""
    Report = env["babana.ride.report"].sudo()
    if Report.search_count([("kind", "=", "no_helmet"), ("reporter_id", "=", client.id)]):
        return
    ride = env["babana.ride"].sudo().search(
        [("client_id", "=", client.partner_id.id), ("state", "=", "settled"), ("driver_id", "!=", False), ("report_ids", "=", False)],
        order="id desc", limit=1,
    )
    if ride:
        Report._babana_report(ride=ride, user=client, role="client", kind="no_helmet")
        info("+ signalement sans casque : %s", ride.public_id)


def make_trusted_contacts_demo(client):
    """Contacts de confiance du client de démonstration (TRUSTED-CONTACTS, 20 décembre) : deux
    proches en tout, numéros fictifs ; le premier est son contact d'urgence. Idempotent."""
    Contact = env["babana.trusted.contact"].sudo()
    existing = Contact.search_count([("partner_id", "=", client.partner_id.id)])
    # Le contact d'urgence posé plus haut est déjà le premier : compléter jusqu'à deux.
    for name, phone in (("Maman (démo)", "+237690000501"), ("Paul (démo)", "+237690000502"))[: max(0, 2 - existing)]:
        Contact._babana_add(client.partner_id, name=name, phone=phone)
        info("+ contact de confiance du client : %s", name)


def make_client_places_demo(client):
    """Adresses enregistrées du client de démonstration (FAVORITE-PLACES, 20 décembre) : Maison avec
    son repère et un lieu nommé -- Travail reste à ajouter, pour que l'accueil montre aussi la
    pastille « Ajouter Travail ». Idempotent : rien si le client a déjà des adresses."""
    Place = env["babana.client.place"].sudo()
    if Place.search_count([("partner_id", "=", client.partner_id.id)]):
        return
    Place._babana_save(client.partner_id, kind="home", name=None, label="Bonamoussadi, Douala",
                       latitude=4.0921, longitude=9.7455, landmark="Portail bleu après la boulangerie")
    Place._babana_save(client.partner_id, kind="other", name="Marché Sandaga", label="Marché Sandaga, Douala",
                       latitude=4.0476, longitude=9.7059, landmark="Entrée côté pharmacie")
    info("+ adresses du client : Maison, Marché Sandaga")


def ensure_support_contact_demo():
    """Contacts de l'agence pour l'aide des apps (HELP, 20 décembre) -- valeurs de démonstration,
    posées seulement si l'agence n'en a pas mis : jamais d'écrasement d'un vrai numéro."""
    Param = env["ir.config_parameter"].sudo()
    for key, value in (
        ("babana.support_phone", "+237690000999"),
        ("babana.support_whatsapp", "+237690000999"),
        ("babana.support_hours", "Tous les jours, 6 h – 22 h (démonstration)"),
    ):
        if not Param.get_param(key):
            Param.set_param(key, value)
            info("+ assistance : %s", key)


def make_motorcycle_reports_demo(drivers):
    """Problèmes signalés sur les motos (BIKE-REPORT, 20 décembre) : de quoi peupler « Ma moto »
    (derniers signalements) et la liste « Flotte > Problèmes signalés » -- un résolu, un pris en
    charge, un ouvert « ne peut plus rouler ». Idempotent : un signalement de ce type existe déjà
    pour ce chauffeur, rien n'est recréé."""
    Report = env["babana.motorcycle.report"].sudo()
    plans = [
        (0, "flat_tyre", "Pneu arrière à plat, devant la pharmacie de Bonamoussadi.", False, "resolved"),
        (0, "other", "Le rétroviseur gauche est desserré.", False, "in_progress"),
        (1, "breakdown", "Le moteur cale au ralenti, impossible de redémarrer.", True, "open"),
    ]
    for index, kind, note, cannot_ride, status in plans:
        if index >= len(drivers) or not drivers[index].motorcycle_id:
            continue
        driver = drivers[index]
        if Report.search_count([("driver_id", "=", driver.id), ("kind", "=", kind)]):
            continue
        report = Report._babana_report(driver=driver, kind=kind, note=note, cannot_ride=cannot_ride)
        if status == "in_progress":
            report.action_take_charge()
        elif status == "resolved":
            report.write({"status": "resolved", "resolution_notes": "Pneu remplacé à l'agence."})
        info("+ signalement moto : %s [%s, %s]", driver.motorcycle_id.license_plate, kind, status)


def main():
    info("== seed babana : début ==")
    ensure_currency()
    zones_by_name = ensure_zones()
    client = ensure_client()
    ensure_supervisor()
    drivers = ensure_fleet()
    n_hist, new_invoice_ids = make_history(client, drivers, zones_by_name)
    new_invoice_ids += make_ride_with_stops(client, drivers, zones_by_name)
    new_invoice_ids += make_direct_ride(drivers, zones_by_name)
    new_invoice_ids += make_referral_demo(drivers, zones_by_name)
    make_wallet_requests_demo(drivers)
    make_audio_recording_demo(drivers)
    make_priority_demo(client, drivers, zones_by_name)
    make_motorcycle_reports_demo(drivers)
    ensure_support_contact_demo()
    make_ride_reports_demo(client)
    make_client_places_demo(client)
    make_no_helmet_report_demo(client)
    make_trusted_contacts_demo(client)

    env["ir.config_parameter"].sudo().set_param(
        "babana.seed_done", datetime.now().isoformat(timespec="seconds")
    )
    env.cr.commit()
    _wait_for_pending_invoice_emails(new_invoice_ids)

    n_online = env["babana.driver"].sudo().search_count(
        [("state", "=", "approved"), ("is_online", "=", True)]
    )
    n_rides = env["babana.ride"].sudo().search_count([("state", "=", "settled")])
    info("== seed babana : OK ==")
    info("   zones=%d  chauffeurs en ligne=%d  courses réglées=%d  (+%d cette exécution)",
         len(ZONES), n_online, n_rides, n_hist)
    info("   étape suivante pour la carte en direct :  make seed-drivers")


try:
    main()
except Exception:  # noqa: BLE001
    import traceback
    sys.stdout.write("\n== seed babana : ÉCHEC ==\n")
    traceback.print_exc(file=sys.stdout)
    sys.stdout.flush()
    env.cr.rollback()
    os._exit(1)

os._exit(0)
