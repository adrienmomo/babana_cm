import json
import re

from odoo import _, http
from odoo.http import request
from odoo.tools import email_normalize

from ..models.intake import DRIVING_EXPERIENCE, PROFILES


APPLICATION = {
    "contact_name": (120, True), "email_from": (254, True), "phone": (40, True),
    "Ville / City": (20, True), "Expérience / Experience": (40, True),
    "description": (4000, False), "Accord de suivi / Follow-up agreement": (3, True),
}
CONTACT = {
    "contact_name": (120, True), "email_from": (254, True), "phone": (40, False),
    "Profil / Profile": (30, True), "name": (160, True), "description": (4000, True),
    "Accord de suivi / Follow-up agreement": (3, True),
}
DELETION = {
    "app": (6, True), "contact_name": (120, True), "phone": (40, True),
    "email_from": (254, False), "description": (2000, False), "confirm": (3, True),
}
STANDARD = {
    "name": (120, True), "email_from": (254, True), "phone": (40, False),
    "company": (120, False), "subject": (160, True), "description": (4000, True),
}
# Certain pages saved by Website Builder use the native opportunity variant.
STANDARD_OPPORTUNITY = {
    "contact_name": (120, True), "email_from": (254, True), "phone": (40, False),
    "partner_name": (120, False), "name": (160, True), "description": (4000, True),
}
CONSENT = "Accord de suivi / Follow-up agreement"
INVALID_CHARS = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")


class BabanaIntake(http.Controller):
    @http.route("/website/form/babana.driver.application", type="http", auth="public",
                methods=["POST"], website=True, csrf=True, multilang=False)
    def application(self, **_kwargs):
        return self._submit("babana.driver.application", APPLICATION, "website")

    @http.route("/website/form/babana.support.request", type="http", auth="public",
                methods=["POST"], website=True, csrf=True, multilang=False)
    def contact(self, **_kwargs):
        return self._submit("babana.support.request", CONTACT, "website")

    @http.route("/website/form/babana_contact_standard", type="http", auth="public",
                methods=["POST"], website=True, csrf=True, multilang=False)
    def standard_contact(self, **_kwargs):
        schema = STANDARD_OPPORTUNITY if "contact_name" in request.httprequest.form else STANDARD
        return self._submit("babana.support.request", schema, "standard_contact")

    @http.route("/website/form/babana.account.deletion", type="http", auth="public",
                methods=["POST"], website=True, csrf=True, multilang=False)
    def account_deletion(self, **_kwargs):
        page = request.env["website.page"].sudo().search([
            ("website_id", "=", request.website.id), ("url", "=", "/suppression-compte"),
            ("is_published", "=", True),
        ], limit=1)
        if not page:
            return request.not_found()
        return self._submit("babana.account.deletion", DELETION, "website")

    def _submit(self, model, schema, source):
        http_request = request.httprequest
        invalid = _("Please fill in the form correctly.")
        if (http_request.content_length or 0) > 32768 or http_request.files or http_request.args:
            return json.dumps({"error": invalid})

        raw = http_request.form
        technical = {"csrf_token", "recaptcha_token_response"}
        if set(raw) - schema.keys() - technical or any(len(items) != 1 for _, items in raw.lists()):
            return json.dumps({"error": invalid})

        website = request.website
        if not request.env["babana.website.submission.limit"]._consume(
            website.id, http_request.remote_addr or "unknown"
        ):
            return json.dumps({"error": _("Too many submissions. Please try again later.")})

        data = {key: raw.get(key, "").strip() for key in schema}
        errors = {
            key for key, (limit, required) in schema.items()
            if len(data[key]) > limit or (required and not data[key]) or INVALID_CHARS.search(data[key])
        }
        email = data["email_from"]
        if email and (not re.fullmatch(r"[^\s<>@,;]+@[^\s<>@,;]+", email) or not email_normalize(email)):
            errors.add("email_from")
        phone = data["phone"]
        if phone and (not re.fullmatch(r"\+?[0-9 ().-]+", phone)
                      or not 7 <= sum(char.isdigit() for char in phone) <= 15):
            errors.add("phone")
        if CONSENT in schema and data[CONSENT] != "Yes":
            errors.add(CONSENT)
        if schema is APPLICATION:
            if data["Ville / City"] != "Douala":
                errors.add("Ville / City")
            if data["Expérience / Experience"] not in dict(DRIVING_EXPERIENCE):
                errors.add("Expérience / Experience")
        if schema is CONTACT and data["Profil / Profile"] not in dict(PROFILES):
            errors.add("Profil / Profile")
        if schema is DELETION:
            digits = re.sub(r"[ ().-]", "", phone)
            if not re.fullmatch(r"(?:\+237)?[0-9]{9}", digits):
                errors.add("phone")
            if data["app"] not in ("client", "driver"):
                errors.add("app")
            if data["confirm"] != "Yes":
                errors.add("confirm")
        if errors:
            return json.dumps({"error_fields": sorted(errors)})
        if not request.env["ir.http"]._verify_request_recaptcha_token("website_form"):
            return json.dumps({"error": _("Suspicious activity detected by Google reCaptcha.")})

        values = {
            "full_name": data["name"] if schema is STANDARD else data["contact_name"],
            "email": email_normalize(email) if email else False,
            "phone": phone,
            "description": data["description"],
            "consent": data.get(CONSENT) == "Yes",
            "website_id": website.id,
            "source": source,
        }
        if schema is APPLICATION:
            values.update(city="Douala", experience=data["Expérience / Experience"])
        elif schema is DELETION:
            values.update(app=data["app"], phone=f"+237{digits[-9:]}", consent=True)
        else:
            values.update(
                subject=data["subject"] if schema is STANDARD else data["name"],
                profile=data.get("Profil / Profile") or False,
                company_name=data.get("company", data.get("partner_name", "")),
            )
        request.env[model].sudo().with_context(mail_create_nosubscribe=True).create(values)
        # Odoo's Website widget requires a truthy id for confirmation. Do not disclose record ids.
        return json.dumps({"id": True})
