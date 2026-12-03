"""Run migrate_crm from an Odoo shell as superuser, then explicitly commit if verified."""
from collections import Counter, defaultdict
import re

from odoo import Command, SUPERUSER_ID
from odoo.osv import expression
from odoo.tools import html2plaintext

from odoo.addons.babana_website_intake.models.intake import DRIVING_EXPERIENCE, PROFILES


DRIVER = "babana.driver.application"
SUPPORT = "babana.support.request"
DRIVER_SUBJECT = "[Babana] Driver application"
CITY = "Ville / City"
EXPERIENCE = "Expérience / Experience"
PROFILE = "Profil / Profile"
CONSENT = "Accord de suivi / Follow-up agreement"
LABELS = (CITY, EXPERIENCE, PROFILE, CONSENT)


def _custom_values(lead):
    lines = html2plaintext(lead.description or "").splitlines()
    values = defaultdict(list)
    for line in lines:
        label, separator, value = line.strip().partition(" : ")
        if separator and label in LABELS:
            values[label].append(value.strip())
    return {label: items[0] for label, items in values.items() if len(items) == 1}


def _signature(lead, values):
    if (lead.name == DRIVER_SUBJECT and values.get(CITY)
            and values.get(EXPERIENCE) in dict(DRIVING_EXPERIENCE)
            and values.get(CONSENT) == "Yes"):
        return DRIVER
    if (lead.name != DRIVER_SUBJECT and values.get(PROFILE) in dict(PROFILES)
            and values.get(CONSENT) == "Yes" and CITY not in values and EXPERIENCE not in values):
        return SUPPORT
    return None


def _copy_history(env, lead, target):
    Attachment = env["ir.attachment"].with_context(active_test=False)
    messages = lead.message_ids.sorted(lambda message: (message.date, message.id))
    attachments = Attachment.search([("res_model", "=", "crm.lead"), ("res_id", "=", lead.id)])
    attachments |= messages.mapped("attachment_ids")
    copies = {}
    for attachment in attachments:
        if attachment.type == "binary" and attachment.file_size and not attachment.raw:
            raise ValueError(f"Fichier source introuvable pour la pièce {attachment.id}.")
        copied = attachment.copy({
            "res_model": target._name,
            "res_id": target.id,
            "res_field": False,
            "public": False,
            "access_token": False,
        })
        # Odoo excludes log-access fields from write(). Only the newly copied row is touched.
        env.cr.execute("UPDATE ir_attachment SET create_date = %s WHERE id = %s",
                       (attachment.create_date, copied.id))
        copied.invalidate_recordset(["create_date"])
        copies[attachment.id] = copied.id

    def relink(body):
        def replace(match):
            old_id = int(match[2])
            return match[1] + str(copies.get(old_id, old_id))
        return re.sub(r"(/web/(?:image|content)/)(\d+)(?=[/?#\s\"']|$)", replace, str(body or ""))

    for message in messages:
        values = {
            "model": target._name,
            "res_id": target.id,
            "date": message.date,
            "author_id": message.author_id.id,
            "email_from": message.email_from,
            "subject": message.subject,
            "body": relink(message.body),
            "message_type": "comment" if message.message_type in ("comment", "email") else "notification",
            "subtype_id": env.ref("mail.mt_note").id,
            "attachment_ids": [Command.set([copies[attachment.id] for attachment in message.attachment_ids])],
        }
        env["mail.message"].create(values)
    return len(attachments), len(messages)


def migrate_crm(env, website_id, *, apply=False, reviewed=None):
    """Auto-select exact Babana signatures linked to a visitor of this website.

    reviewed maps individually verified CRM IDs to DRIVER or SUPPORT. It covers records
    whose visitor link or form signature is unavailable. It does not override a conflicting site.
    """
    if env.uid != SUPERUSER_ID:
        raise PermissionError("Utiliser le shell Odoo en superutilisateur.")
    website = env["website"].browse(website_id).exists()
    if not website:
        raise ValueError("Site Odoo inconnu.")
    if "crm.lead" not in env:
        return {"mode": "apply" if apply else "simulation", "crm_installed": False}
    reviewed = reviewed or {}
    if any(model not in (DRIVER, SUPPORT) for model in reviewed.values()):
        raise ValueError("Type de demande historique inconnu.")
    if apply:
        env.cr.execute("SELECT pg_try_advisory_xact_lock(%s)", (735611820,))
        if not env.cr.fetchone()[0]:
            raise RuntimeError("Une reprise CRM est déjà en cours.")

    Lead = env["crm.lead"].with_context(active_test=False)
    has_visitors = "visitor_ids" in Lead._fields
    website_field = Lead._fields.get("website_id")
    has_website = getattr(website_field, "comodel_name", None) == "website"
    domains = [[("name", "=", DRIVER_SUBJECT)], [("description", "ilike", PROFILE)],
               [("id", "in", list(reviewed))]]
    if has_visitors:
        domains.append([("visitor_ids.website_id", "=", website.id)])
    if has_website:
        domains.append([("website_id", "=", website.id)])
    candidates = Lead.search(expression.OR(domains), order="id")
    missing = sorted(set(reviewed) - set(candidates.ids))
    if missing:
        raise ValueError(f"Identifiants CRM introuvables : {missing}")
    report = {"mode": "apply" if apply else "simulation", "website_id": website.id,
              "crm_total": Lead.search_count([]), "candidates": len(candidates), "records": []}
    existing = defaultdict(list)
    for model in (DRIVER, SUPPORT):
        for record in env[model].with_context(active_test=False).search([
            ("legacy_crm_id", "in", [str(lead_id) for lead_id in candidates.ids])
        ]):
            existing[record.legacy_crm_id].append(record)

    for lead in candidates:
        parsed = _custom_values(lead)
        signature = _signature(lead, parsed)
        model = reviewed.get(lead.id, signature)
        sites = set(lead.visitor_ids.website_id.ids) if has_visitors else set()
        if has_website and lead.website_id:
            sites.add(lead.website_id.id)
        row = {"crm_id": lead.id, "archived": not lead.active, "model": model}
        report["records"].append(row)
        if (sites and sites != {website.id}) or (signature and model != signature):
            row["status"] = "conflict"
            continue
        if not model or (lead.id not in reviewed and sites != {website.id}):
            row["status"] = "review_required"
            continue
        previous = existing[str(lead.id)]
        if previous:
            row["status"] = (
                "already_imported" if len(previous) == 1 and previous[0]._name == model
                and previous[0].website_id == website else "conflict"
            )
            continue
        if not apply:
            row["status"] = "ready"
            continue

        values = {
            "legacy_crm_id": str(lead.id),
            "source": "crm",
            "website_id": website.id,
            "submitted_at": lead.create_date,
            "active": lead.active,
            "full_name": lead.contact_name,
            "phone": lead.phone or lead.mobile,
            "email": lead.email_from,
            "description": html2plaintext(lead.description or ""),
            "legacy_description": lead.description,
            "consent": parsed.get(CONSENT) == "Yes",
        }
        if model == DRIVER:
            values.update(city=parsed.get(CITY) or "Non renseignée",
                          experience=parsed.get(EXPERIENCE) if parsed.get(EXPERIENCE) in dict(DRIVING_EXPERIENCE) else False)
        else:
            values.update(subject=lead.name, company_name=lead.partner_name,
                          profile=parsed.get(PROFILE) if parsed.get(PROFILE) in dict(PROFILES) else False)
        with env.cr.savepoint():
            target = env[model].with_context(tracking_disable=True, mail_create_nosubscribe=True).create(values)
            attachments, messages = _copy_history(env, lead, target)
        row.update(status="imported", attachments=attachments, messages=messages)

    report["totals"] = dict(Counter(row["status"] for row in report["records"]))
    report["archives"] = dict(Counter(row["status"] for row in report["records"] if row["archived"]))
    return report
