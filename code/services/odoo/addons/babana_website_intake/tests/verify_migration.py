"""Seed and exercise the migration in Odoo shell on an isolated copy with website_crm."""
from datetime import datetime
from uuid import uuid4

from odoo import Command
from odoo.addons.babana_website_intake.scripts.migrate_crm import DRIVER, SUPPORT, migrate_crm


site = env["website"].search([("theme_id.name", "=", "theme_babana_v18")], limit=1)
assert site and "crm.lead" in env
Lead = env["crm.lead"].with_context(active_test=False, tracking_disable=True)
origin = datetime(2025, 1, 3, 9, 30)
visitor = env["website.visitor"].create({"website_id": site.id, "access_token": uuid4().hex})
application = Lead.create({
    "name": "[Babana] Driver application", "contact_name": "Candidat fictif",
    "email_from": "migration-candidate@example.test", "phone": "+237612345678",
    "description": "<p>Ancienne candidature</p><p>Ville / City : Yaoundé<br/>"
                   "Expérience / Experience : One to three years<br/>"
                   "Accord de suivi / Follow-up agreement : Yes</p>",
    "active": False, "visitor_ids": [Command.link(visitor.id)],
})
env.cr.execute("UPDATE crm_lead SET create_date = %s WHERE id = %s", (origin, application.id))
application.invalidate_recordset(["create_date"])
contact = Lead.create({
    "name": "Demande fictive", "email_from": "migration-contact@example.test",
    "description": "<p>Profil / Profile : Passenger<br/>Accord de suivi / Follow-up agreement : Yes</p>",
    "visitor_ids": [Command.link(visitor.id)],
})
ambiguous = Lead.create({"name": "Demande de provenance à vérifier", "visitor_ids": [Command.link(visitor.id)]})
unrelated = Lead.create({"name": "Prospection commerciale fictive"})
attachment = env["ir.attachment"].create({
    "name": "justificatif.txt", "raw": b"piece historique fictive", "res_model": "crm.lead",
    "res_id": application.id, "public": True,
})
message = env["mail.message"].create({
    "model": "crm.lead", "res_id": application.id, "message_type": "comment",
    "date": origin, "body": "<p>Échange historique fictif</p>",
    "attachment_ids": [Command.link(attachment.id)],
})
snapshot = (application.write_date, application.description, attachment.res_model, attachment.res_id)
before = {model: env[model].with_context(active_test=False).search_count([]) for model in (DRIVER, SUPPORT)}

def rows(report):
    return {row["crm_id"]: row for row in report["records"]}

simulation = migrate_crm(env, site.id)
first = rows(simulation)
assert first[application.id]["status"] == first[contact.id]["status"] == "ready", first
assert first[ambiguous.id]["status"] == "review_required" and unrelated.id not in first
assert all(env[model].with_context(active_test=False).search_count([]) == count for model, count in before.items())
applied = migrate_crm(env, site.id, apply=True)
assert rows(applied)[application.id]["status"] == rows(applied)[contact.id]["status"] == "imported", applied
repeated = migrate_crm(env, site.id, apply=True)
assert rows(repeated)[application.id]["status"] == rows(repeated)[contact.id]["status"] == "already_imported"
assert not repeated["totals"].get("imported"), repeated
target = env[DRIVER].with_context(active_test=False).search([("legacy_crm_id", "=", str(application.id))])
assert len(target) == 1 and not target.active and target.submitted_at == origin
assert target.email == "migration-candidate@example.test" and target.phone == "+237612345678"
assert target.consent and target.city == "Yaoundé" and target.experience == "One to three years"
assert "Ancienne candidature" in target.legacy_description
copied_message = target.message_ids.filtered(lambda item: "Échange historique fictif" in item.body)
assert len(copied_message) == 1 and copied_message.date == origin and message.exists()
copied_file = copied_message.attachment_ids
assert len(copied_file) == 1 and copied_file.raw == b"piece historique fictive" and not copied_file.public
assert copied_file.res_model == DRIVER and copied_file.res_id == target.id
assert copied_file.create_date == attachment.create_date
assert application.exists() and contact.exists() and attachment.exists() and unrelated.exists()
assert snapshot == (application.write_date, application.description, attachment.res_model, attachment.res_id)
assert not env[SUPPORT].search([("legacy_crm_id", "in", [str(ambiguous.id), str(unrelated.id)])])
print("CRM simulation:", simulation["totals"], "archives:", simulation["archives"])
print("CRM first run:", applied["totals"], "archives:", applied["archives"])
print("CRM second run:", repeated["totals"], "archives:", repeated["archives"])
print("DATES + COORDONNÉES + CONSENTEMENT + PIÈCE PRIVÉE + ÉCHANGE + SOURCES PRÉSERVÉS")
env.cr.rollback()
