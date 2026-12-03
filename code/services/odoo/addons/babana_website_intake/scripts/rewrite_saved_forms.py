"""Audit and switch literal legacy forms stored in Website Builder views."""
from collections import Counter

from lxml import etree
from odoo import SUPERUSER_ID

from odoo.addons.babana_website_intake.controllers.intake import (
    APPLICATION, CONTACT, STANDARD, STANDARD_OPPORTUNITY,
)
from odoo.addons.babana_website_intake.scripts.migrate_crm import DRIVER_SUBJECT


def _target(form):
    if form.get("action") != "/website/form/":
        return None
    fields = {node.get("name") for node in form.xpath(".//input | .//select | .//textarea")
              if node.get("name")}
    endpoint = form.get("data-force_action") or form.get("data-model_name")
    if endpoint == "crm.lead" and fields == APPLICATION.keys() | {"name"} and form.xpath(
        ".//input[@name='name' and @type='hidden' and @value=$title]", title=DRIVER_SUBJECT
    ):
        return "babana.driver.application", {"name"}
    if endpoint == "crm.lead" and fields == CONTACT.keys():
        return "babana.support.request", set()
    if form.get("id") == "contactus_form":
        hidden = {"email_to", "website_form_signature", "team_id", "user_id"}
        schema = STANDARD if endpoint == "mail.mail" else STANDARD_OPPORTUNITY
        if fields - hidden == schema.keys() and all(
            node.get("type") == "hidden" for node in form.xpath(".//input")
            if node.get("name") in hidden
        ):
            return "babana_contact_standard", hidden
    return None


def _inspect_arch(arch, *, rewrite=False):
    root = etree.fromstring(arch.encode())
    changes, unknown = [], set()
    for form in root.xpath("self::form | .//form"):
        model = form.get("data-force_action") or form.get("data-model_name")
        if model != "crm.lead" and not (model == "mail.mail" and form.get("id") == "contactus_form"):
            continue
        target = _target(form)
        if not target:
            unknown.add(model)
            continue
        endpoint, excluded = target
        changes.append(endpoint)
        if not rewrite:
            continue
        form.set("data-model_name", endpoint)
        form.attrib.pop("data-force_action", None)
        for node in form.xpath(".//input"):
            if node.get("name") in excluded:
                node.getparent().remove(node)
        if endpoint == "babana.driver.application":
            for option in form.xpath(".//select[@name='Ville / City']/option"):
                if option.get("value") not in ("", "Douala"):
                    option.getparent().remove(option)
    if not changes and "crm.lead" in arch and not unknown:
        # An inherited xpath or a dynamic action requires review of the combined view.
        unknown.add("crm.lead")
    return etree.tostring(root, encoding="unicode") if rewrite and changes else arch, changes, unknown


def rewrite_saved_forms(env, website_id, *, apply=False):
    if env.uid != SUPERUSER_ID:
        raise PermissionError("Utiliser le shell Odoo en superutilisateur.")
    site = env["website"].browse(website_id).exists()
    if not site:
        raise ValueError("Site Odoo inconnu.")
    View = env["ir.ui.view"].with_context(active_test=False, lang="en_US")
    views = View.search([
        ("type", "=", "qweb"), ("website_id", "in", [False, site.id]),
        "|", ("arch_db", "ilike", "crm.lead"), ("arch_db", "ilike", "contactus_form"),
    ], order="id")
    rows = []
    for view in views:
        if not view.arch_db:
            continue
        arch, targets, unknown = _inspect_arch(view.arch_db, rewrite=bool(view.website_id))
        row = {"id": view.id, "key": view.key, "active": view.active, "targets": targets}
        if view.key == "website.contactus" and not view.website_id and targets and not unknown:
            row["status"] = "standard_inheritance"
        elif unknown or (targets and not view.website_id):
            row["status"] = "review_required"
        elif targets:
            row["status"] = "rewritten" if apply else "ready"
            if apply:
                view.write({"arch_db": arch})
        else:
            continue
        rows.append(row)
    return {"website_id": site.id, "rows": rows, "totals": dict(Counter(row["status"] for row in rows))}
