"""Builds the apps' launcher icons and splash images from the supplied logo.

    python3 branding/generate.py driver|client      (from code/, needs Pillow)

Source: `babana-logo.png` (the full logo, supplied by the product owner on 29 November). The app
icon uses the B alone, in white on the logo's teal gradient; the splash screens use the full
logo. The client also gets its web favicon. Everything this script writes is committed: the
build never runs it.
"""
import sys
from collections import deque
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

HERE = Path(__file__).resolve().parent
APPS = {'driver': 'BabanaDriver', 'client': 'BabanaClient'}
APP_NAME = sys.argv[1] if len(sys.argv) > 1 else ''
if APP_NAME not in APPS:
    sys.exit('usage: python3 branding/generate.py driver|client')
APP = HERE.parent / 'apps' / APP_NAME
RES = APP / 'android' / 'app' / 'src' / 'main' / 'res'
IOS_ASSETS = APP / 'ios' / APPS[APP_NAME] / 'Images.xcassets'
JS_ASSETS = APP / 'src' / 'assets'

# The two ends of the gradient drawn on the logo's B (sampled from the file).
TEAL_LIGHT = (23, 174, 175)
TEAL_DARK = (5, 139, 140)

DENSITIES = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}
# Splash logo width, in dp/pt: fits the 192 dp circle of the Android 12+ system splash, and is
# reused as-is by the pre-12 launch drawable, iOS and the in-app splash, so the hand-off between
# them never moves the logo.
SPLASH_LOGO_DP = 170


def load_logo() -> Image.Image:
    logo = Image.open(HERE / 'babana-logo.png').convert('RGBA')
    return logo.crop(logo.getbbox())


def extract_b(logo: Image.Image) -> Image.Image:
    """The B is the first connected shape from the left; the letters after it are separate."""
    w, h = logo.size
    px = logo.load()
    start = next((x, y) for x in range(w) for y in range(h) if px[x, y][3] > 40)
    mask = Image.new('L', (w, h), 0)
    mpx = mask.load()
    queue = deque([start])
    mpx[start] = 255
    while queue:
        x, y = queue.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and mpx[nx, ny] == 0 and px[nx, ny][3] > 40:
                mpx[nx, ny] = 255
                queue.append((nx, ny))
    # Grow the mask by a couple of pixels so the anti-aliased edge comes along.
    mask = mask.filter(ImageFilter.MaxFilter(5))
    b = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    b.paste(logo, (0, 0), mask)
    return b.crop(b.getbbox())


def gradient(size: int) -> Image.Image:
    """Diagonal teal gradient, light at the top left, as on the logo."""
    img = Image.new('RGB', (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x + y) / (2 * (size - 1))
            px[x, y] = tuple(round(a + (b - a) * t) for a, b in zip(TEAL_LIGHT, TEAL_DARK))
    return img


def whiten(shape: Image.Image) -> Image.Image:
    white = Image.new('RGBA', shape.size, (255, 255, 255, 255))
    white.putalpha(shape.getchannel('A'))
    return white


def fit(img: Image.Image, box_w: int, box_h: int) -> Image.Image:
    scale = min(box_w / img.width, box_h / img.height)
    return img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)


def centered(canvas_size: tuple[int, int], art: Image.Image, background=(0, 0, 0, 0), dy: float = 0) -> Image.Image:
    canvas = Image.new('RGBA', canvas_size, background)
    x = (canvas_size[0] - art.width) // 2
    y = (canvas_size[1] - art.height) // 2 + round(dy)
    canvas.alpha_composite(art, (x, y))
    return canvas


# Fond des icônes : Chauffeur, le B blanc sur le dégradé teal ; Client (demande du 30 novembre),
# le B dans ses couleurs sur fond blanc.
ICON_ON_WHITE = APP_NAME == 'client'


def background(size: int) -> Image.Image:
    return Image.new('RGB', (size, size), (255, 255, 255)) if ICON_ON_WHITE else gradient(size)


def icon_square(size: int, b_white: Image.Image, b_share: float) -> Image.Image:
    """Full-bleed icon: gradient, white B centred (optically nudged up a little)."""
    bg = background(size).convert('RGBA')
    art = fit(b_white, round(size * b_share), round(size * b_share))
    bg.alpha_composite(centered((size, size), art, dy=-size * 0.01))
    return bg


def legacy_icons(b_white: Image.Image) -> None:
    for name, d in DENSITIES.items():
        size = round(48 * d)
        art = icon_square(size * 4, b_white, 0.56).resize((size, size), Image.LANCZOS)
        mask = Image.new('L', art.size, 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, size - 1, size - 1), radius=round(size * 0.22), fill=255)
        square = Image.new('RGBA', art.size, (0, 0, 0, 0))
        square.paste(art, (0, 0), mask)
        folder = RES / f'mipmap-{name}'
        folder.mkdir(parents=True, exist_ok=True)
        square.save(folder / 'ic_launcher.png')
        round_mask = Image.new('L', art.size, 0)
        ImageDraw.Draw(round_mask).ellipse((0, 0, size - 1, size - 1), fill=255)
        circle = Image.new('RGBA', art.size, (0, 0, 0, 0))
        circle.paste(art, (0, 0), round_mask)
        circle.save(folder / 'ic_launcher_round.png')


def adaptive_icons(b_white: Image.Image) -> None:
    """Android 8+: 108 dp layers, the B kept inside the 66 dp safe zone."""
    for name, d in DENSITIES.items():
        size = round(108 * d)
        folder = RES / f'mipmap-{name}'
        background(size).save(folder / 'ic_launcher_background.png')
        art = fit(b_white, round(size * 0.5), round(size * 0.5))
        fg = centered((size, size), art, dy=-size * 0.005)
        fg.save(folder / 'ic_launcher_foreground.png')
        # Themed icons (Android 13): the system tints this layer; only its alpha counts.
        fg.save(folder / 'ic_launcher_monochrome.png')
    anydpi = RES / 'mipmap-anydpi-v26'
    anydpi.mkdir(exist_ok=True)
    xml = (
        '<?xml version="1.0" encoding="utf-8"?>\n'
        '<!-- Generated by branding/generate.py: the B of the logo, white on the logo\'s teal. -->\n'
        '<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n'
        '    <background android:drawable="@mipmap/ic_launcher_background" />\n'
        '    <foreground android:drawable="@mipmap/ic_launcher_foreground" />\n'
        '    <monochrome android:drawable="@mipmap/ic_launcher_monochrome" />\n'
        '</adaptive-icon>\n'
    )
    (anydpi / 'ic_launcher.xml').write_text(xml)
    (anydpi / 'ic_launcher_round.xml').write_text(xml)


def splash_images(logo: Image.Image) -> None:
    for name, d in DENSITIES.items():
        width = round(SPLASH_LOGO_DP * d)
        art = fit(logo, width, width)
        folder = RES / f'drawable-{name}'
        folder.mkdir(exist_ok=True)
        art.save(folder / 'splash_logo.png')
        # Android 12+ system splash: a 288 dp canvas whose centre 192 dp circle is shown.
        canvas = round(288 * d)
        centered((canvas, canvas), art).save(folder / 'splash_icon.png')
    # In-app splash and headers (React Native picks @2x/@3x by itself).
    for suffix, scale in (('', 1), ('@2x', 2), ('@3x', 3)):
        fit(logo, SPLASH_LOGO_DP * scale, SPLASH_LOGO_DP * scale).save(JS_ASSETS / f'logo{suffix}.png')
    # iOS launch screen image set.
    imageset = IOS_ASSETS / 'SplashLogo.imageset'
    imageset.mkdir(exist_ok=True)
    entries = []
    for suffix, scale in (('', 1), ('@2x', 2), ('@3x', 3)):
        filename = f'splash_logo{suffix}.png'
        fit(logo, SPLASH_LOGO_DP * scale, SPLASH_LOGO_DP * scale).save(imageset / filename)
        entries.append(f'    {{ "idiom" : "universal", "filename" : "{filename}", "scale" : "{scale}x" }}')
    (imageset / 'Contents.json').write_text(
        '{\n  "images" : [\n' + ',\n'.join(entries) + '\n  ],\n  "info" : { "author" : "xcode", "version" : 1 }\n}\n'
    )


def b_mark(b: Image.Image) -> None:
    """The B in its own colours, for headers (small, next to a screen title)."""
    for suffix, scale in (('', 1), ('@2x', 2), ('@3x', 3)):
        fit(b, 28 * scale, 28 * scale).save(JS_ASSETS / f'b-mark{suffix}.png')


def ios_icon(b_white: Image.Image) -> None:
    folder = IOS_ASSETS / 'AppIcon.appiconset'
    icon = icon_square(1024, b_white, 0.56).convert('RGB')  # App Store icons carry no alpha.
    icon.save(folder / 'AppIcon-1024.png')
    (folder / 'Contents.json').write_text(
        '{\n  "images" : [\n    {\n      "filename" : "AppIcon-1024.png",\n      "idiom" : "universal",\n'
        '      "platform" : "ios",\n      "size" : "1024x1024"\n    }\n  ],\n'
        '  "info" : { "author" : "xcode", "version" : 1 }\n}\n'
    )


def web_icons(b_white: Image.Image) -> None:
    """Client web export: favicon and home-screen icon, same B on teal."""
    public = APP / 'public'
    icon_square(512, b_white, 0.56).convert('RGB').save(public / 'icon-512.png')
    icon_square(192, b_white, 0.56).convert('RGB').save(public / 'icon-192.png')
    icon_square(64, b_white, 0.56).save(public / 'favicon.png')


def main() -> None:
    JS_ASSETS.mkdir(exist_ok=True)
    logo = load_logo()
    b = extract_b(logo)
    # Le « mark » posé sur le fond : le B blanc (Chauffeur) ou le B en couleurs (Client).
    b_white = b if ICON_ON_WHITE else whiten(b)
    legacy_icons(b_white)
    adaptive_icons(b_white)
    splash_images(logo)
    b_mark(b)
    ios_icon(b_white)
    if APP_NAME == 'client':
        web_icons(b_white)
    print(f'{APP_NAME}: icons and splash images written')


if __name__ == '__main__':
    main()
