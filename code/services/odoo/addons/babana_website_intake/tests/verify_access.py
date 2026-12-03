"""Run in Odoo shell on a disposable database after the HTTP test."""
from uuid import uuid4

from odoo import Command
from odoo.exceptions import AccessError


def test_user(group):
    return env["res.users"].with_context(no_reset_password=True).create({
        "login": f"intake-acl-{uuid4().hex}",
        "name": "Utilisateur fictif pour les droits",
        "groups_id": [Command.set([env.ref(group).id])],
    })


def access_is_denied(operation):
    try:
        operation()
    except AccessError:
        return
    raise AssertionError("Une opération interdite a été autorisée.")


manager = test_user("babana.group_babana_manager")
supervisor = test_user("babana.group_babana_supervisor")
public = env.ref("base.public_user")
portal = test_user("base.group_portal")
internal = test_user("base.group_user")
admin = env.ref("base.user_admin")
for suffix, model in (("driver_application", "babana.driver.application"),
                      ("support_request", "babana.support.request")):
    record = env[model].search([("source", "in", ["website", "standard_contact"])], limit=1)
    assert record
    marker = record.message_post(body="Note fictive à préserver")
    for user in (public, portal, internal):
        target = record.with_user(user)
        access_is_denied(lambda: target.read(["state"]))
        access_is_denied(lambda: target.write({"state": "review"}))
        access_is_denied(lambda: target.unlink())
        access_is_denied(lambda: target.create({"source": "website"}))
    for user in (manager, admin):
        target = record.with_user(user)
        assert target.read(["reference"])[0]["reference"]
        assert target.write({"state": "review", "user_id": manager.id})
        menu = env.ref(f"babana_website_intake.{suffix}_menu")
        assert menu.id in menu.with_user(user)._visible_menu_ids()
        for view_type in ("list", "form", "kanban", "search"):
            view = env.ref(f"babana_website_intake.{suffix}_{view_type}")
            assert target.get_view(view_id=view.id, view_type=view_type)["arch"]
        access_is_denied(lambda: target.unlink())
        access_is_denied(lambda: target.create({"source": "website"}))
    target = record.with_user(supervisor)
    if suffix == "support_request":
        assert target.read(["reference"])
    else:
        access_is_denied(lambda: target.read(["reference"]))
    access_is_denied(lambda: target.write({"state": "review"}))
    metadata = env["ir.model"].search([("model", "=", model)], limit=1)
    assert not metadata.website_form_access
    assert marker.exists(), "Un refus de suppression a touché le fil de discussion."
print("PUBLIC + PORTAL + INTERNE : CRUD refusé ; GESTION + ADMIN : vues et traitement ; SUPERVISEUR : lecture assistance")
env.cr.rollback()
