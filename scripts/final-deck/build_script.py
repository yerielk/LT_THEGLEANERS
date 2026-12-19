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


SIZE, LS, PER, MAXL = 28, 1.3, 33, 8  # 글자 크기, 줄 간격, 한 줄 글자 수 어림, 한 장 최대 줄 수


def lines_of(paras):
    return sum(-(-len(p) // PER) for p in paras) + 0.45 * (len(paras) - 1)


def paginate(paras):
    """문장 단위로 잘라 한 장에 MAXL 줄까지만 담는다. 문단 구분은 유지한다."""
    pages, cur = [], []
    for para in paras:
        sents = re.split(r"(?<=[.?!])\s+(?=[^\s])", para)
        first = True
        for snt in sents:
            trial = [*cur, snt] if first or not cur else [*cur[:-1], cur[-1] + " " + snt]
            if cur and lines_of(trial) > MAXL:
                pages.append(cur)
                cur = [snt]
            else:
                cur = trial
            first = False
    if cur:
        pages.append(cur)
    if len(pages) > 1 and lines_of(pages[-1]) <= 2 and lines_of(pages[-2] + pages[-1]) <= MAXL + 1:
        pages[-2:] = [pages[-2] + pages[-1]]  # 한두 줄만 남는 마지막 장은 앞 장에 붙인다
    return pages


count = 0
for it in items:
    pages = paginate(it["paras"])
    for k, paras in enumerate(pages, 1):
        s = prs.slides.add_slide(prs.slide_layouts[6])
        s.background.fill.solid()
        s.background.fill.fore_color.rgb = RGBColor.from_string(PAPER)
        tag = f"  ({k}/{len(pages)})" if len(pages) > 1 else ""
        box(s, 0.6, 0.4, 9.5, 0.7, [f"{it['no']}  {it['title']}{tag}"], 26, "Pretendard Black", BURG)
        box(s, 8.2, 0.55, 4.55, 0.4, [it["part"]], 12, "Pretendard SemiBold", GREY)
        s.shapes[-1].text_frame.paragraphs[0].alignment = 3
        box(s, 0.6, 1.35, 12.13, 5.8, paras, SIZE, "Pretendard Medium", NAVY, ls=LS, after=SIZE * 0.45)
        count += 1

prs.save(OUT)
print("saved", count, "slides")
