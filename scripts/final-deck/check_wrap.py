"""렌더한 PDF에서 한글 단어가 줄 끝에서 쪼개진 곳을 찾는다.

  python3 scripts/final-deck/check_wrap.py deck.pdf deck.pptx

pdftotext -bbox 의 단어 좌표로 같은 텍스트 상자의 연속한 두 줄을 찾고,
윗줄 마지막 조각과 아랫줄 첫 조각을 이으면 원문 단어가 되는 경우를 보고한다.
한 글자만 떨어진 경우(외톨이)는 오류, 그 밖의 단어 중간 끊김은 경고로 센다.
"""
import html
import re
import subprocess
import sys
import zipfile

PUNCT = ",.()\"'/:;!?[]{}<>『』“”‘’"


def strip(t):
    return t.strip(PUNCT)


def source_tokens(pptx):
    toks = set()
    with zipfile.ZipFile(pptx) as z:
        for n in z.namelist():
            if n.startswith("ppt/slides/slide") and n.endswith(".xml"):
                for t in re.findall(r"<a:t>([^<]*)</a:t>", z.read(n).decode()):
                    for w in html.unescape(t).split():
                        toks.add(strip(w))
    return toks


def pages(pdf):
    xml = subprocess.run(["pdftotext", "-bbox", pdf, "-"], capture_output=True, text=True).stdout
    for page in xml.split("<page ")[1:]:
        words = [(float(a), float(b), float(c), float(d), html.unescape(w)) for a, b, c, d, w in
                 re.findall(r'<word xMin="([\d.]+)" yMin="([\d.]+)" xMax="([\d.]+)" yMax="([\d.]+)">([^<]*)</word>',
                            page)]
        yield words


def segments(words):
    words = sorted(words, key=lambda w: (round(w[1]), w[0]))
    lines = []
    for w in words:
        if lines and abs(lines[-1][0][1] - w[1]) < 2:
            lines[-1].append(w)
        else:
            lines.append([w])
    segs = []
    for ln in lines:
        ln.sort(key=lambda w: w[0])
        cur = [ln[0]]
        for w in ln[1:]:
            h = w[3] - w[1]
            if w[0] - cur[-1][2] > 1.6 * h:
                segs.append(cur)
                cur = [w]
            else:
                cur.append(w)
        segs.append(cur)
    return segs


def main(pdf, pptx):
    toks = source_tokens(pptx)
    errors, warns = [], []
    for pi, words in enumerate(pages(pdf), 1):
        segs = segments(words)
        for s in segs:
            x0, y0, h = s[0][0], s[0][1], s[0][3] - s[0][1]
            below = [t for t in segs if abs(t[0][0] - x0) < 4 and 0.5 * h < t[0][1] - y0 < 2.3 * h]
            if not below:
                continue
            t = min(below, key=lambda t: t[0][1])
            last, first = s[-1][4], t[0][4]
            a, b = strip(last), strip(first)
            if not a or not b or last != a:  # 윗줄이 문장부호로 끝나면 정상 줄바꿈
                continue
            if not re.search(r"[\uac00-\ud7a3]", a + b):
                continue
            if (a + b) in toks and a not in toks | {""} or ((a + b) in toks and b not in toks):
                item = (pi, f"{a}|{b}")
                (errors if len(b) == 1 or len(a) == 1 else warns).append(item)
    for p, t in warns:
        print(f"slide {p:02d}: 단어 중간 끊김 '{t}'")
    for p, t in errors:
        print(f"slide {p:02d}: 외톨이 한 글자 '{t}'")
    print(f"외톨이 줄바꿈 {len(errors)}건, 단어 중간 끊김 {len(warns)}건")
    sys.exit(1 if errors or warns else 0)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
