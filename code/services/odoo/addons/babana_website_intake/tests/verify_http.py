"""Run from the Odoo container against a disposable loopback instance."""
import json
import os
import re
import sys
from http.cookiejar import CookieJar
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import HTTPCookieProcessor, HTTPRedirectHandler, Request, build_opener
from uuid import uuid4

from lxml import html

BASE, DATABASE = sys.argv[1:3]
assert urlsplit(BASE).hostname == "127.0.0.1"
ADMIN_PASSWORD = os.environ["ADMIN_PASSWORD"]
RUN = uuid4().hex[:12]
EMAIL = f"intake-{RUN}@example.test"
DRIVER = "babana.driver.application"
SUPPORT = "babana.support.request"


class LoopbackRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        assert urlsplit(newurl).netloc == urlsplit(BASE).netloc, newurl
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def client():
    return build_opener(HTTPCookieProcessor(CookieJar()), LoopbackRedirect())


def call(session, path, data=None, *, rpc=False):
    headers = {"Accept-Language": "fr-FR,fr;q=0.9", "User-Agent": "Mozilla/5.0"}
    if rpc:
        data = json.dumps({"jsonrpc": "2.0", "method": "call", "params": data, "id": 1}).encode()
        headers["Content-Type"] = "application/json"
    elif data is not None:
        boundary = uuid4().hex
        parts = [
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'
            for name, value in data.items()
        ]
        data = ("".join(parts) + f"--{boundary}--\r\n").encode()
        headers["Content-Type"] = f"multipart/form-data; boundary={boundary}"
    try:
        with session.open(Request(BASE + path, data=data, headers=headers), timeout=60) as response:
            return response.status, response.read().decode()
    except HTTPError as exc:
        return exc.code, exc.read().decode()


def rpc(session, path, params):
    status, body = call(session, path, params, rpc=True)
    assert status == 200, status
    return json.loads(body)


def model_call(session, model, method, args, **kwargs):
    result = rpc(session, "/web/dataset/call_kw", {
        "model": model, "method": method, "args": args, "kwargs": kwargs,
    })
    assert "error" not in result, result.get("error", {}).get("message")
    return result["result"]


public = client()
admin = client()
status, login = call(admin, "/web/login")
assert status == 200 and html.fromstring(login).xpath("//input[@name='password']")
auth = rpc(admin, "/web/session/authenticate", {
    "db": DATABASE, "login": "admin", "password": ADMIN_PASSWORD,
})
assert auth.get("result", {}).get("uid"), "Connexion Odoo admin locale refusée"
before = {model: model_call(admin, model, "search_count", [[]])
          for model in ("res.users", "babana.driver")}
pages = ["/", "/nos-services", "/passagers", "/devenir-conducteur", "/securite",
         "/a-propos", "/contact-assistance", "/faq"]
fr = {}
for prefix in ("", "/en"):
    for path in pages:
        status, body = call(public, prefix + path)
        assert status == 200, (prefix, path, status)
        doc = html.fromstring(body)
        assert doc.get("lang").startswith("en" if prefix else "fr"), (prefix, path, doc.get("lang"))
        assert not re.search(r"yaound|bafous|intercity|interurban", body, flags=re.I), (prefix, path)
        assert not doc.xpath("//a[contains(@href, '/web/login') or contains(@href, '/web/signup')]")
        assert doc.xpath("//meta[@name='description']/@content")
        if path in ("/devenir-conducteur", "/contact-assistance"):
            model = DRIVER if path == "/devenir-conducteur" else SUPPORT
            assert doc.xpath(f"//form[@data-model_name='{model}']")
            assert doc.xpath("//*[contains(@class, 's_website_form_end_message')]")
        if not prefix:
            fr[path] = body
print("8 pages FR + 8 pages EN et confirmation des deux formulaires")
# Pages juridiques publiées le 5 décembre 2026 (liens de la fiche Google Play) : en ligne dans les
# deux langues, sans mention de brouillon, et liées depuis le pied de page.
for path in ("/cgu", "/politique-de-confidentialite", "/suppression-compte"):
    for prefix in ("", "/en"):
        status, body = call(public, prefix + path)
        assert status == 200, (prefix, path, status)
        assert not re.search(r"draft|brouillon|pending|en attente de validation", body, flags=re.I), (prefix, path)
    assert html.fromstring(fr["/"]).xpath(f"//footer//a[@href='{path}']"), path

status, standard = call(public, "/contactus")
assert status == 200
standard_form, = html.fromstring(standard).xpath("//form[@id='contactus_form']")
assert standard_form.get("data-model_name") == "babana_contact_standard"
assert not standard_form.xpath(".//input[@name='email_to']")
token = re.search(r'csrf_token:\s*"([^"]+)"', fr["/devenir-conducteur"])[1]
common = {"contact_name": "Dossier fictif", "email_from": EMAIL, "phone": "+237612345678",
          "description": "<script>texte de test</script>", "Accord de suivi / Follow-up agreement": "Yes"}
driver = dict(common, **{"Ville / City": "Douala", "Expérience / Experience": "One to three years"})
contact = dict(common, **{"Profil / Profile": "Passenger", "name": "Question fictive"})
native = {"name": common["contact_name"], "email_from": EMAIL,
          "subject": "Standard fictif", "description": "Demande standard"}

def post(model, payload, *, use_token=True):
    params = dict(payload, csrf_token=token) if use_token else payload
    status, body = call(public, "/website/form/" + model, params)
    return status, json.loads(body) if body.startswith("{") else None

assert post(DRIVER, driver, use_token=False)[0] == 400
assert post(DRIVER, dict(driver, user_id="1"))[1].get("error")
assert post(DRIVER, dict(driver, **{"Ville / City": "Autre"}))[1]["error_fields"] == ["Ville / City"]
assert post(DRIVER, driver) == (200, {"id": True})
assert post(SUPPORT, contact) == (200, {"id": True})
assert post("babana_contact_standard", native) == (200, {"id": True})
if len(sys.argv) > 3:
    status, copied = call(public, sys.argv[3])
    assert status == 200 and html.fromstring(copied).xpath(f"//form[@data-model_name='{SUPPORT}']")
    assert post(SUPPORT, dict(contact, name="Composant enregistré fictif")) == (200, {"id": True})
    assert post(DRIVER, driver)[1].get("error")

apps = model_call(admin, DRIVER, "search_read", [[["email", "=", EMAIL]]],
                  fields=["state", "city", "driver_id", "consent", "description"])
assert len(apps) == 1 and apps[0]["city"] == "Douala" and apps[0]["consent"]
assert not apps[0]["driver_id"] and apps[0]["description"] == common["description"]
assert model_call(admin, DRIVER, "write", [[apps[0]["id"]], {"state": "review"}])
assert model_call(admin, DRIVER, "read", [[apps[0]["id"]], ["state"]])[0]["state"] == "review"
contacts = model_call(admin, SUPPORT, "search_read", [[["email", "=", EMAIL]]],
                      fields=["source", "consent", "subject"])
assert len(contacts) == (3 if len(sys.argv) > 3 else 2), contacts
assert any(row["source"] == "standard_contact" and not row["consent"] for row in contacts)
for model, count in before.items():
    assert model_call(admin, model, "search_count", [[]]) == count, model
print("CSRF, injection de champ, validation, envois réels, connexion admin, lecture et statut : OK")
print("Aucun utilisateur ni chauffeur opérationnel créé")
