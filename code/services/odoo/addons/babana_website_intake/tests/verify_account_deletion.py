"""Run via Odoo shell on an isolated copy. The three legal pages remain drafts."""
import json
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from odoo import Command
from odoo.exceptions import AccessError, ValidationError
from werkzeug.datastructures import MultiDict
from werkzeug.wrappers import Response

from odoo.addons.babana_website_intake.controllers import intake


site = env["website"].search([("theme_id.name", "=", "theme_babana_v18")])
site.ensure_one()
records = env["babana.account.deletion"]
public = site.user_id
before = records.search_count([])
counts = {name: env[name].search_count([]) for name in ("res.users", "babana.driver")}
form = {
    "app": "client", "contact_name": "Dossier fictif QA", "phone": "612 345 678", "confirm": "Yes",
}
context = SimpleNamespace(
    website=site, env=env(user=public),
    httprequest=SimpleNamespace(content_length=300, files={}, args={}, remote_addr="192.0.2.194"),
    not_found=lambda: Response(status=404),
)
controller = intake.BabanaIntake()
model = "babana.account.deletion"

def submit(values):
    context.httprequest.form = MultiDict(values)
    return json.loads(controller._submit(model, intake.DELETION, "website"))

with patch.object(intake, "request", context), patch.object(
    type(env["ir.http"]), "_verify_request_recaptcha_token", return_value=True
):
    draft_response = controller.account_deletion()
    assert getattr(draft_response, "status_code", None) == 404, repr(draft_response)
    assert records.search_count([]) == before
    assert submit(dict(form, user_id="1")).get("error")
    assert submit(dict(form, app="unknown", phone="123", confirm="No")).get("error_fields") == [
        "app", "confirm", "phone",
    ]
    assert submit(dict(form, email_from="invalid")).get("error_fields") == ["email_from"]
    assert submit(form) == {"id": True}
    assert submit(dict(form, app="driver", email_from="qa@example.test", description="Demande fictive")) == {"id": True}
    assert submit(form) == {"id": True}
    assert submit(form).get("error")

request = records.search([("full_name", "=", form["contact_name"]), ("app", "=", "client")], limit=1)
assert request.phone == "+237612345678" and not request.email and not request.description
assert records.search_count([]) == before + 3
assert all(env[name].search_count([]) == count for name, count in counts.items())
assert not env["ir.model"].search([("model", "=", model)]).website_form_access
for group in ("base.group_portal", "base.group_user", "babana.group_babana_supervisor", "babana.group_babana_manager"):
    user = env["res.users"].with_context(no_reset_password=True).create({
        "name": "QA suppression", "login": f"qa-deletion-{group}", "groups_id": [Command.set([env.ref(group).id])],
    })
    access = request.with_user(user)
    if group == "babana.group_babana_manager":
        assert access.read(["state"])[0]["state"] == "new"
        access.write({"state": "identity"})
        with TestCase().assertRaises(ValidationError), env.cr.savepoint():
            access.write({"state": "processing"})
        access.write({"identity_verified": True, "state": "processing"})
        with TestCase().assertRaises(ValidationError), env.cr.savepoint():
            access.write({"state": "done"})
        access.write({"decision_notes": "Traitement fictif documenté", "state": "done"})
        assert access.state == "done"
    else:
        for operation in (lambda: access.read(["state"]), lambda: access.write({"state": "identity"}),
                          lambda: access.unlink(), lambda: access.create({})):
            try:
                operation()
            except AccessError:
                continue
            raise AssertionError(group)
anonymous = request.with_user(public)
for operation in (lambda: anonymous.read(["state"]), lambda: anonymous.write({"state": "identity"}),
                  lambda: anonymous.unlink(), lambda: anonymous.create({})):
    with TestCase().assertRaises(AccessError):
        operation()
assert all(env[name].search_count([]) == count + (4 if name == "res.users" else 0)
           for name, count in counts.items())
env.cr.rollback()
print("Publication gate, submission validation, rate limit, ACLs and identity/decision workflow passed.")
