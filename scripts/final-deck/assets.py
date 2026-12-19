"""Lecta 최종 발표 덱용 이미지 자산 생성기.

docs/img/*.webp, public/curation/scenes/*.webp 를 PNG로 바꾸고,
아치 크롭(섹션 표지), 필기체 단어 PNG, 로고 워드마크 PNG, QR 코드를 만든다.

사용법:
  python3 scripts/final-deck/assets.py --fonts /path/to/fonts
  (fonts 폴더에 Sacramento.ttf, DMSerifDisplay.ttf 필요)
"""
import argparse
import os

import qrcode
from PIL import Image, ImageDraw, ImageEnhance, ImageFont, ImageOps

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "docs", "img", "final-deck")
SRC = os.path.join(OUT, "source")

FOREST = (0x1B, 0x4D, 0x3E)
INK = (0x1D, 0x1D, 0x1B)
WHITE = (255, 255, 255)

SCRIPT_WORDS = [
    "lecta", "anthology", "product", "original", "discover", "curate", "explain",
    "agent", "shared", "safety", "oauth", "journey", "pivot", "trust", "craft",
    "live demo", "try it",
]
SITE_URL = "https://15-165-169-171.sslip.io"


def webp_to_png():
    pairs = []
    for folder in (os.path.join(ROOT, "docs", "img"), os.path.join(ROOT, "public", "curation", "scenes")):
        for name in sorted(os.listdir(folder)):
            if name.endswith(".webp"):
                pairs.append((os.path.join(folder, name), name[:-5]))
    os.makedirs(os.path.join(OUT, "png"), exist_ok=True)
    for path, stem in pairs:
        Image.open(path).convert("RGB").save(os.path.join(OUT, "png", stem + ".png"))


def arch_mask(w, h):
    """위가 반원인 아치 모양 마스크."""
    scale = 4
    m = Image.new("L", (w * scale, h * scale), 0)
    d = ImageDraw.Draw(m)
    r = w * scale // 2
    d.ellipse((0, 0, w * scale - 1, 2 * r), fill=255)
    d.rectangle((0, r, w * scale, h * scale), fill=255)
    return m.resize((w, h), Image.LANCZOS)


def cover_fit(im, w, h, focus_y=0.5):
    sw, sh = im.size
    s = max(w / sw, h / sh)
    im = im.resize((round(sw * s), round(sh * s)), Image.LANCZOS)
    x = (im.width - w) // 2
    y = int((im.height - h) * focus_y)
    return im.crop((x, y, x + w, y + h))


def light_mono(im):
    """밝은 흑백 모노크롬: 회색조 후 대비를 낮추고 흰색 쪽으로 끌어올린다."""
    g = ImageOps.grayscale(im)
    g = ImageOps.autocontrast(g, cutoff=1)
    g = ImageEnhance.Contrast(g).enhance(0.78)
    g = ImageEnhance.Brightness(g).enhance(1.4)
    g = Image.blend(g, Image.new("L", g.size, 255), 0.3)
    return g.convert("RGB")


def save_arch(im, name, w=1860, h=1180):
    im = im.convert("RGB")
    out = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    out.paste(im, (0, 0), arch_mask(w, h))
    out.save(os.path.join(OUT, name))


def scene_arches():
    png = os.path.join(OUT, "png")
    for scene, name, fy in (
        ("midnight-theater", "arch-03-product.png", 0.55),
        ("turntable-headphones", "arch-08-agent.png", 0.45),
        ("rainy-window-bus", "arch-12-journey.png", 0.5),
    ):
        im = Image.open(os.path.join(png, scene + ".png"))
        im = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
        save_arch(light_mono(cover_fit(im, 1860, 1180, fy)), name)


def poster_arch(stems, name, w=1860, h=1180, rows=1):
    """포스터 여러 장을 아치 안에 나란히 채운 컬러 콜라주."""
    png = os.path.join(OUT, "png")
    canvas = Image.new("RGB", (w, h), (245, 245, 242))
    per_row = (len(stems) + rows - 1) // rows
    cw, ch = w // per_row, h // rows
    for i, stem in enumerate(stems):
        im = Image.open(os.path.join(png, stem + ".png")).convert("RGB")
        r, c = divmod(i, per_row)
        canvas.paste(cover_fit(im, cw, ch, 0.35), (c * cw, r * ch))
    save_arch(canvas, name, w, h)


def script_word(word, font_path, color, name, size=420):
    font = ImageFont.truetype(font_path, size)
    pad = size
    tmp = Image.new("RGBA", (size * len(word) + 2 * pad, size * 3), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)
    d.text((pad, pad // 2), word, font=font, fill=color + (255,), stroke_width=3, stroke_fill=color + (255,))
    tmp = tmp.rotate(6, resample=Image.BICUBIC, expand=True)
    tmp = tmp.crop(tmp.getbbox())
    tmp.save(os.path.join(OUT, name))


def wordmark(font_path, color, name, size=360, word="Lecta"):
    font = ImageFont.truetype(font_path, size)
    tmp = Image.new("RGBA", (size * (len(word) + 2), size * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)
    d.text((size // 4, size // 4), word, font=font, fill=color + (255,))
    tmp.crop(tmp.getbbox()).save(os.path.join(OUT, name))


def wordmark_heavy(font_path, color, name, size=420, word="Lecta", stroke=4, tracking=-0.03):
    """Instrument Serif 를 굵게 눌러 그린 워드마크. 1차 발표 표지와 같은 모양."""
    font = ImageFont.truetype(font_path, size)
    tmp = Image.new("RGBA", (size * (len(word) + 2), size * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)
    x = size // 3
    for ch in word:
        d.text((x, size // 3), ch, font=font, fill=color + (255,), stroke_width=stroke, stroke_fill=color + (255,))
        x += font.getlength(ch) + stroke + size * tracking
    tmp.crop(tmp.getbbox()).save(os.path.join(OUT, name))


def qr(url, name, fg, back=WHITE):
    q = qrcode.QRCode(error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=24, border=2)
    q.add_data(url)
    q.make(fit=True)
    q.make_image(fill_color=fg, back_color=back).convert("RGB").save(os.path.join(OUT, name))


def rounded(im, radius):
    im = im.convert("RGBA")
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), radius=radius, fill=255)
    im.putalpha(m)
    return im


def screens():
    # 폰 화면 (2장 anthology): 모바일 내지 표지 캡처
    ph = Image.open(os.path.join(SRC, "phone-inner-cover.png")).convert("RGB")
    ph = ph.resize((ph.width * 2, ph.height * 2), Image.LANCZOS)
    ph = cover_fit(ph, 760, 1600, 0.0)
    rounded(ph, 70).save(os.path.join(OUT, "screen-phone-cover.png"))
    # 노트북 화면 (6장 curate): 편집기 v5 캡처
    ed = Image.open(os.path.join(SRC, "editor.png")).convert("RGB")
    cover_fit(ed, 1440, 900, 0.0).save(os.path.join(OUT, "screen-editor.png"))
    # 영수증 호버 캡처
    rc = Image.open(os.path.join(SRC, "receipt.png")).convert("RGB")
    rc.save(os.path.join(OUT, "screen-receipt.png"))


def captures():
    """실제 배포 사이트(https://15-165-169-171.sslip.io)를 브라우저로 찍은 캡처를 목업 화면용으로 자른다."""
    cap = os.path.join(OUT, "capture")
    hm = Image.open(os.path.join(cap, "home-mobile.jpg")).convert("RGB")
    rounded(hm.crop((0, 0, hm.width, 1330)), 40).save(os.path.join(OUT, "screen-phone-home.png"))
    mc = Image.open(os.path.join(cap, "home-mobile-mcp.jpg")).convert("RGB")
    rounded(mc.crop((0, 0, mc.width, 1330)), 40).save(os.path.join(OUT, "screen-phone-mcp.png"))
    dc = Image.open(os.path.join(cap, "discover-desktop.jpg")).convert("RGB")
    dc.crop((0, 0, int(dc.width * 0.91), dc.height)).save(os.path.join(OUT, "screen-discover.png"))
    cr = Image.open(os.path.join(cap, "curations-receipt.jpg")).convert("RGB")
    cr.save(os.path.join(OUT, "screen-curations.png"))
    for src, dst in (("home-desktop", "screen-home"), ("room-desktop", "screen-room"), ("work-desktop", "screen-work"),
                     ("recommend-desktop", "screen-recommend"), ("mcp-desktop", "screen-mcp"), ("tutorial-browse", "screen-tutorial"), ("covers-desktop", "screen-covers"), ("home-room-desktop", "screen-home-room"), ("magazine-desktop", "screen-magazine")):
        Image.open(os.path.join(cap, src + ".jpg")).convert("RGB").save(os.path.join(OUT, dst + ".png"))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--fonts", required=True)
    a = ap.parse_args()
    sac = os.path.join(a.fonts, "Sacramento.ttf")
    dms = os.path.join(a.fonts, "DMSerifDisplay.ttf")
    os.makedirs(OUT, exist_ok=True)
    webp_to_png()
    scene_arches()
    poster_arch(["2abdf1fca3", "5e09a3bfd6", "59692ada9e"], "arch-01-cover.png")
    poster_arch(["7c30e3f39c", "b38fe3e709", "f082bd5791", "2abdf1fca3", "5e09a3bfd6", "59692ada9e"],
                "arch-16-demo.png", rows=2)
    for w in SCRIPT_WORDS:
        script_word(w, sac, FOREST, "script-" + w.replace(" ", "-") + ".png")
    script_word("thanks", sac, WHITE, "script-thanks.png", size=520)
    wordmark(dms, INK, "logo-lecta-ink.png")
    wordmark(dms, WHITE, "logo-lecta-white.png")
    wordmark_heavy(os.path.join(args.fonts, "InstrumentSerif-Regular.ttf"), (0xBB, 0x9C, 0x71), "logo-lecta-tan.png")
    wordmark(dms, WHITE, "serif-thank-you.png", size=300, word="Thank you.")
    qr(SITE_URL, "qr-site.png", "#1D1D1B")
    qr(SITE_URL, "qr-site-forest.png", "#1B4D3E")
    qr(SITE_URL, "qr-site-accent.png", "#62242F", back=(0xF3, 0xEE, 0xE6))
    screens()
    captures()


if __name__ == "__main__":
    main()
