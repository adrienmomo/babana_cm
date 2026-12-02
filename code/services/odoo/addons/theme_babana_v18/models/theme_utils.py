from odoo import Command, models


class ThemeUtils(models.AbstractModel):
    _inherit = "theme.utils"

    def _theme_babana_v18_post_copy(self, mod):
        website = self.env["website"].get_current_website()
        website._babana_set_homepage()
        website._babana_configure_languages()


class Website(models.Model):
    _inherit = "website"

    def _babana_configure_languages(self):
        if not self:
            return
        french = self.env.ref("base.lang_fr")
        english = self.env.ref("base.lang_en")
        self.write({
            "language_ids": [Command.link(french.id), Command.link(english.id)],
            "default_lang_id": french.id,
            "auto_redirect_lang": False,
        })

    def _babana_set_homepage(self):
        # Odoo serves this Website page internally at /, without replacing
        # either the shared default page or a site's existing root record.
        for website in self.filtered(lambda site: site.homepage_url != "/babana"):
            website.homepage_url = "/babana"
