"""Local PDF text, figure and typesetting worker; all paths come from its private job directory."""
import json
import os
from pathlib import Path
import re
import sys
import unicodedata
from xml.sax.saxutils import escape

import pypdfium2 as pdfium
from PIL import Image as RasterImage
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import Image, Paragraph, SimpleDocTemplate

FIGURE = re.compile(r'^\s*(?:Fig(?:ure)?\.?\s*\d+\s*[:.：]|图\s*\d+\s*[:.： ])', re.I | re.M)
OVERVIEW = re.compile(r'overview|architecture|framework|pipeline|overall|总览|架构|框架', re.I)


def extract():
    doc = pdfium.PdfDocument('source.pdf')
    if not 1 <= len(doc) <= 120:
        raise ValueError('请提供不超过 120 页的论文或拆分后的章节。')
    pages, candidates = [], []
    chars = 0
    for i in range(len(doc)):
        page = doc[i]
        textpage = page.get_textpage()
        if textpage.count_chars() > 50000:
            raise ValueError('单页文本过长，请拆分论文。')
        value = textpage.get_text_bounded().replace('\r\n', '\n').replace('\x00', '').strip()
        textpage.close()
        page.close()
        chars += len(value)
        if chars > 550000:
            raise ValueError('论文过长，请拆分为几次阅读。')
        pages.append({'page': i + 1, 'text': value})
        captions = [value[m.start():m.end()+240] for m in FIGURE.finditer(value)]
        if captions:
            candidates.append((not any(OVERVIEW.search(c) for c in captions), i + 1))
    if chars < 60:
        raise ValueError('未提取到足够的文字，请提供带文字层或经过 OCR 的 PDF。')
    figures = []
    for _, n in sorted(candidates)[:3]:
        page = doc[n-1]
        w, h = page.get_size()
        if min(w, h) < 1 or max(w, h) / min(w, h) > 10:
            page.close()
            continue
        bitmap = page.render(scale=1450 / max(w, h))
        img = bitmap.to_pil().convert('RGB')
        img.save(f'page-{n}.jpg', quality=89)
        img.thumbnail((870, 1050))
        img.save(f'preview-{n}.jpg', quality=76)
        figures.append(n)
        bitmap.close()
        page.close()
    doc.close()
    Path('pages.json').write_text(json.dumps({'pages': pages, 'figures': figures}, ensure_ascii=False))


def original_image(n):
    # Crop only when one numbered caption immediately follows an embedded figure.
    # Vector-only layouts and ambiguous multi-panel pages retain their original full page.
    file = Path(f'page-{n}.jpg')
    with pdfium.PdfDocument('source.pdf') as doc:
        page = doc[n-1]
        if page.get_rotation() or page.get_bbox()[:2] != (0, 0):
            return file, False
        w, h = page.get_size()
        text = page.get_textpage()
        captions = list(FIGURE.finditer(text.get_text_bounded()))
        if len(captions) != 1:
            return file, False
        match = text.search(captions[0].group().strip()).get_next()
        if not match:
            return file, False
        caption_y = text.get_charbox(match[0])[3]
        bounds = [obj.get_bounds() for obj in page.get_objects(filter=[pdfium.raw.FPDF_PAGEOBJ_IMAGE])]
        if len(bounds) != 1:
            return file, False
        left, bottom, right, top = bounds[0]
        if not (0 <= bottom-caption_y <= 22 and right-left > 0.25*w and top-bottom > 0.12*h):
            return file, False
        with RasterImage.open(file) as image:
            sx, sy = image.width/w, image.height/h
            area = (max(0,int((left-4)*sx)), max(0,int((h-top-4)*sy)),
                    min(image.width,int((right+5)*sx)), min(image.height,int((h-bottom+5)*sy)))
            out = Path('original-figure.jpg')
            image.crop(area).save(out, quality=93)
        return out, True


def register_font():
    fonts = [os.environ.get('PAPER_FONT'), '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
             '/System/Library/Fonts/STHeiti Light.ttc', '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc']
    for file in filter(None, fonts):
        if Path(file).is_file():
            pdfmetrics.registerFont(TTFont('Paper', file))
            return
    raise ValueError('请设置 PAPER_FONT 指向支持中文的 TrueType 字体。')


def typeset(value):
    # Several CJK fonts have no subscript k or superscript T. Keep the notation
    # in a real script run instead of handing an absent glyph to the PDF viewer.
    glyphs = pdfmetrics.getFont('Paper').face.charToGlyph
    runs = []
    for char in str(value):
        form = unicodedata.decomposition(char)
        if form.startswith(('<sub>', '<super>')):
            tag = 'sub' if form.startswith('<sub>') else 'super'
            plain = unicodedata.normalize('NFKC', char)
            if all(glyphs.get(ord(c)) for c in plain):
                runs.append('<'+tag+'>'+escape(plain)+'</'+tag+'>')
                continue
        if not glyphs.get(ord(char)):
            normalized = unicodedata.normalize('NFKC', char)
            if all(glyphs.get(ord(c)) for c in normalized):
                char = normalized
        runs.append(escape(char))
    return ''.join(runs)


def render():
    register_font()
    data = json.loads(Path('report.json').read_text())
    navy, ink, muted, blue = '#19314D', '#223242', '#556779', '#326E90'

    def style(size, leading, color=ink, **kw):
        return ParagraphStyle('paper', fontName='Paper', fontSize=size, leading=leading,
                              textColor=colors.HexColor(color), wordWrap='CJK', **kw)
    title_style = style(22, 30, navy, spaceAfter=10)
    head = style(14, 20, navy, spaceBefore=10, spaceAfter=5, keepWithNext=True)
    normal = style(10.4, 17, spaceAfter=5)
    note = style(8.5, 13, muted, spaceAfter=5)
    width, height = A4
    story = []
    def paragraph(value, fmt):
        return Paragraph(typeset(value), fmt)
    def paragraphs(value, fmt=normal):
        for line in str(value).splitlines():
            if line.strip():
                story.append(paragraph(line.strip(), fmt))
    def original_figure():
        n = data.get('figure_page', 0)
        if not n:
            return
        file, cropped = original_image(int(n))
        with RasterImage.open(file) as source:
            sw, sh = source.size
        factor = min((width-50*mm)/sw, (138*mm if cropped else height-68*mm)/sh)
        label = '论文原图' if cropped else '原文图所在页（完整页面）'
        story.append(paragraph(f'{label} · 原文 PDF 第 {n} 页', style(9, 15, blue, keepWithNext=True)))
        story.append(Image(str(file), width=sw*factor, height=sh*factor))
    story.append(paragraph(data['title'], title_style))
    paragraphs(data['scope'], note)
    paragraphs(data['source'], note)
    for section in data['sections']:
        if section['key'] == 'background':
            story.append(paragraph('2. 论文精读', style(17, 24, navy, spaceBefore=13, keepWithNext=True)))
        story.append(paragraph(section['heading'], head))
        paragraphs(section['body'])
        if section['key'] == 'method':
            original_figure()
    if not any(s['key'] == 'method' for s in data['sections']):
        original_figure()
    story.append(paragraph('阅读依据', head))
    for evidence in data['evidence']:
        page = evidence['page']
        where = f'原文 PDF 第 {page} 页' if page else '来源摘要'
        paragraphs(where + '  ·  ' + evidence['quote'], note)

    def furniture(canvas, doc):
        canvas.setTitle(data['title'])
        canvas.setAuthor('智物 · 论文阅读小助手')
        canvas.setFillColor(colors.HexColor(blue))
        canvas.setFont('Paper', 9)
        canvas.drawString(22*mm, height-15*mm, '智物   /   论文阅读')
        canvas.setStrokeColor(colors.HexColor('#D1DCE4'))
        canvas.line(22*mm, height-19*mm, width-22*mm, height-19*mm)
        canvas.setFillColor(colors.HexColor(muted))
        canvas.drawRightString(width-22*mm, 13*mm, str(doc.page))
    pdf = SimpleDocTemplate('result.pdf', pagesize=A4, topMargin=24*mm, bottomMargin=21*mm,
                            leftMargin=21*mm, rightMargin=21*mm, invariant=1)
    pdf.build(story, onFirstPage=furniture, onLaterPages=furniture)
    if Path('result.pdf').stat().st_size > 8*1024*1024:
        raise ValueError('生成的 PDF 超过平台 8 MB 限制。')
    with pdfium.PdfDocument('result.pdf') as result:
        if not len(result) or not result[0].get_textpage().get_text_bounded().strip():
            raise ValueError('PDF 未通过回读校验。')


if __name__ == '__main__':
    try:
        {'extract': extract, 'render': render}[sys.argv[1]]()
    except Exception as error:
        print(str(error)[:300], file=sys.stderr)
        sys.exit(1)
