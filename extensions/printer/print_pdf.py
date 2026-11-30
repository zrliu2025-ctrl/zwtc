import json
import os
import sys
from io import BytesIO
from pathlib import Path
from xml.sax.saxutils import escape

import pypdfium2 as pdfium
from reportlab.lib.enums import TA_CENTER, TA_LEFT
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer

def render(plan):
    font_files = [os.environ.get("PAPER_FONT"), "/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc", "/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "/System/Library/Fonts/STHeiti Light.ttc"]
    font = next((f for f in font_files if f and Path(f).is_file()), None)
    if not font:
        raise ValueError("请设置 PAPER_FONT 指向支持中文的 TrueType 字体")
    pdfmetrics.registerFont(TTFont("PrintCJK", font))
    size = landscape(A4) if plan["orientation"] == "landscape" else A4
    out = BytesIO()
    doc = SimpleDocTemplate(out, pagesize=size, title=plan["title"], author=plan["author"],
                            topMargin=44, bottomMargin=44, leftMargin=52, rightMargin=52, invariant=1)
    poem = plan["style"] == "poem"
    def style(name, points, leading, align):
        return ParagraphStyle(name, fontName="PrintCJK", fontSize=points, leading=leading, alignment=align, wordWrap="CJK")
    title = style("Title", 25, 35, TA_CENTER)
    author = style("Author", 13, 21, TA_CENTER)
    body = style("Body", 18 if poem else 13, 28 if poem else 21, TA_CENTER if poem else TA_LEFT)
    flow = []
    if plan["title"]:
        flow.append(Paragraph(escape(plan["title"]), title))
    if plan["author"]:
        flow.append(Paragraph(escape(plan["author"]), author))
    flow.append(Spacer(1, 15))
    for line in plan["body"].splitlines():
        flow.append(Paragraph(escape(line), body) if line.strip() else Spacer(1, 7))
    doc.build(flow)
    data = out.getvalue()
    with pdfium.PdfDocument(data) as document:
        if not 1 <= len(document) <= (1 if plan["one_page"] else 25):
            raise ValueError("文稿页数超过本次允许范围，请缩短内容或调整要求")
    return data

if __name__ == "__main__":
    try:
        if sys.argv[1:2] == ["inspect"]:
            with pdfium.PdfDocument(sys.stdin.buffer.read()) as document:
                if not 1 <= len(document) <= int(sys.argv[2]):
                    raise ValueError("附件的实际页数超出本次打印要求")
        else:
            sys.stdout.buffer.write(render(json.load(sys.stdin)))
    except Exception as exc:
        sys.exit(str(exc))
