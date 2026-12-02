from . import models


def activate_babana_french(env):
    env["res.lang"]._activate_and_install_lang("fr_FR")
