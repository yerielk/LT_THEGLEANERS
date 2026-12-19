"""대본 전용 덱: 본편 장 번호마다 대본 한 장. script.txt 를 읽는다."""
import os, re
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.util import Inches, Pt
from pptx.oxml.ns import qn
from lxml import etree

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.environ.get("LECTA_OUT") or os.path.join(HERE, "..", "..", "docs", "Lecta_최종발표_대본.pptx")
PAPER, BURG, NAVY, GREY = "F3EEE6", "62242F", "141C33", "8E9094"

part, items = "", []
for line in open(os.path.join(HERE, "script.txt"), encoding="utf-8").read().splitlines()[1:]:
    line = line.strip()
    if not line:
        continue
    if line.startswith("# "):
        part = line[2:]
    elif m := re.match(r"\[(\d\d)\] (.+)", line):
        items.append({"no": m.group(1), "title": m.group(2), "part": part, "paras": []})
    else:
        items[-1]["paras"].append(line)

prs = Presentation()
prs.slide_width, prs.slide_height = Inches(13.333), Inches(7.5)


def box(s, x, y, w, h, paras, size, face, color, ls=1.0, after=0):
    tf = s.shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h)).text_frame
    tf.word_wrap = True
    tf.margin_left = tf.margin_right = tf.margin_top = tf.margin_bottom = 0
    for i, t in enumerate(paras):
        p = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        p.line_spacing = ls
        p.space_after = Pt(after)
        r = p.add_run()
        r.text = t
        r.font.size = Pt(size)
        r.font.color.rgb = RGBColor.from_string(color)
        rPr = r._r.get_or_add_rPr()
        for tag in ("a:latin", "a:ea", "a:cs"):
            etree.SubElement(rPr, qn(tag)).set("typeface", face)


for it in items:
    s = prs.slides.add_slide(prs.slide_layouts[6])
    s.background.fill.solid()
    s.background.fill.fore_color.rgb = RGBColor.from_string(PAPER)
    box(s, 0.6, 0.4, 9, 0.7, [f"{it['no']}  {it['title']}"], 30, "Pretendard Black", BURG)
    box(s, 8.2, 0.55, 4.55, 0.4, [it["part"]], 12, "Pretendard SemiBold", GREY)
    s.shapes[-1].text_frame.paragraphs[0].alignment = 3
    def height(sz):  # 한글 한 글자 폭을 글자 크기의 0.9배로 어림
        per = 12.13 * 72 / (sz * 0.9)
        lines = sum(-(-len(p) // int(per)) for p in it["paras"])
        return (lines * sz * 1.45 + (len(it["paras"]) - 1) * sz * 0.6) / 72
    size = next(sz for sz in (30, 26, 23, 21, 19, 18, 17, 16, 15, 14, 13) if height(sz) <= 5.6)
    box(s, 0.6, 1.35, 12.13, 5.8, it["paras"], size, "Pretendard Medium", NAVY, ls=1.45, after=size * 0.6)

prs.save(OUT)
print("saved", len(items), "slides")
