"""Draw the first page of every blank form as a small preview image. Rerun after replacing a form.

Usage: python3 scripts/build-form-previews.py   (needs playwright, pymupdf, openpyxl, python-docx, pillow)
shortcut: no Office renderer, so WMF/EMF logos are left out; switch to LibreOffice if previews must match print exactly.
"""
import base64, html, io, re, warnings, zipfile
from pathlib import Path
from xml.etree import ElementTree as ET

import docx
import openpyxl
import pymupdf
from openpyxl.utils import get_column_letter, range_boundaries
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent / 'public/internal'
OUT = ROOT / 'form-previews'
WIDTH, EMU = 600, 9525
XDR, A = '{http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing}', '{http://schemas.openxmlformats.org/drawingml/2006/main}'


def sheet_html(path):
    """Place cells by their real column widths and row heights, then draw boxes and PNG pictures over them."""
    with warnings.catch_warnings():
        warnings.simplefilter('ignore')
        book = openpyxl.load_workbook(path)
    sheet = book.worksheets[0]
    area = str(sheet.print_area or sheet.dimensions).split('!')[-1].split(',')[0].replace('$', '')
    left, top, right, bottom = range_boundaries(area)
    columns = {}
    for dimension in sheet.column_dimensions.values():
        for index in range(dimension.min or 0, (dimension.max or 0) + 1):
            columns[index] = 0 if dimension.hidden else dimension.width
    width = lambda c: columns.get(c, sheet.sheet_format.defaultColWidth or 8.43) * 7 + (5 if columns.get(c, 1) else 0)
    height = lambda r: 0 if sheet.row_dimensions[r].hidden else (sheet.row_dimensions[r].height or sheet.sheet_format.defaultRowHeight or 15) * 4 / 3
    x = lambda c: sum(width(i) for i in range(left, c)) if c >= left else -sum(width(i) for i in range(c, left))
    y = lambda r: sum(height(i) for i in range(top, r)) if r >= top else -sum(height(i) for i in range(r, top))
    merged = {}
    for span in sheet.merged_cells.ranges:
        for row in range(span.min_row, span.max_row + 1):
            for column in range(span.min_col, span.max_col + 1):
                merged[row, column] = span
    out = []
    for row in range(top, bottom + 1):
        for column in range(left, right + 1):
            cell, span = sheet.cell(row, column), merged.get((row, column))
            inside = span and {'top': row > span.min_row, 'right': column < span.max_col, 'bottom': row < span.max_row, 'left': column > span.min_col}
            edges = ''.join(f'border-{side}:{2 if "medium" in style or "thick" in style else 1}px {"double" if style == "double" else "solid"} #222;'
                            for side in ('top', 'right', 'bottom', 'left') if not (inside and inside[side]) and (style := getattr(getattr(cell.border, side), 'style', None)))
            box = f'left:{x(column)}px;top:{y(row)}px;width:{width(column)}px;height:{height(row)}px'
            if edges: out.append(f'<div style="{box};{edges}"></div>')
            if cell.value is None or (span and (row, column) != (span.min_row, span.min_col)): continue
            align = cell.alignment
            wide = x(span.max_col + 1) - x(column) if span else width(column)
            tall = y(span.max_row + 1) - y(row) if span else height(row)
            across = {'center': 'center', 'centerContinuous': 'center', 'right': 'flex-end'}.get(align.horizontal, 'flex-start')
            down = {'top': 'flex-start', 'center': 'center'}.get(align.vertical, 'flex-end')
            out.append(f'<div style="left:{x(column)}px;top:{y(row)}px;width:{wide}px;height:{tall}px;display:flex;justify-content:{across};align-items:{down};'
                       f'font:{"bold " if cell.font.b else ""}{(cell.font.sz or 11) * 4 / 3}px Arial,sans-serif;white-space:{"pre-wrap" if align.wrap_text else "pre"};text-align:{align.horizontal or "left"}">'
                       f'<span>{html.escape(str(cell.value))}</span></div>')
    with zipfile.ZipFile(path) as archive:
        name = 'xl/drawings/drawing1.xml'
        root = ET.fromstring(archive.read(name)) if name in archive.namelist() else []
        for anchor in root:
            start, end = anchor.find(XDR + 'from'), anchor.find(XDR + 'to')
            if start is None or end is None: continue
            point = lambda p: (x(int(p.find(XDR + 'col').text) + 1) + int(p.find(XDR + 'colOff').text) / EMU,
                               y(int(p.find(XDR + 'row').text) + 1) + int(p.find(XDR + 'rowOff').text) / EMU)
            (x1, y1), (x2, y2) = point(start), point(end)
            box = f'left:{x1}px;top:{y1}px;width:{x2 - x1}px;height:{y2 - y1}px'
            for shape in anchor.iter(XDR + 'sp'):
                text = '\n'.join(''.join(t.text or '' for t in p.iter(A + 't')) for p in shape.iter(A + 'p')).strip()
                outline = shape.find(f'{XDR}spPr/{A}ln')
                border = '' if outline is None or outline.find(A + 'noFill') is not None else 'border:1px solid #222;'
                out.append(f'<div style="{box};{border}font:11px Arial,sans-serif;white-space:pre">{html.escape(text)}</div>')
            if anchor.find(XDR + 'pic') is not None and 'xl/media/image1.png' in archive.namelist():
                data = base64.b64encode(archive.read('xl/media/image1.png')).decode()
                out.append(f'<img style="{box}" src="data:image/png;base64,{data}">')
    return page_html(''.join(out), x(right + 1), y(bottom + 1))


def page_html(body, width, height):
    return ('<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#fff;color:#111}#page{position:relative;margin:40px;'
            f'width:{width}px;height:{height}px}}#page>*{{position:absolute;box-sizing:border-box}}</style><div id="page">{body}</div>')


def document_html(path):
    lines = ''.join(f'<p style="text-align:{"center" if p.alignment == 1 else "left"};white-space:pre-wrap;min-height:20px">'
                    + ''.join(f'<span style="{"font-weight:bold" if r.bold else ""}">{html.escape(r.text)}</span>' for r in p.runs) + '</p>'
                    for p in docx.Document(path).paragraphs)
    return page_html(f'<div style="width:100%;font:16px/1.6 Arial,sans-serif">{lines}</div>', 736, 976)


def save(image, path):
    image = image.convert('RGB')
    image = image.resize((WIDTH, round(image.height * WIDTH / image.width)), Image.LANCZOS)
    image.crop((0, 0, WIDTH, min(image.height, WIDTH * 11 // 8))).save(OUT / f'{path.name}.webp', quality=80, method=6)


OUT.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    for path in sorted((ROOT / 'forms').iterdir()):
        if path.suffix == '.pdf':
            pixels = pymupdf.open(path)[0].get_pixmap(dpi=150)
            save(Image.frombytes('RGB', (pixels.width, pixels.height), pixels.samples), path)
            continue
        source = document_html(path) if path.suffix == '.docx' else sheet_html(path)
        size = [int(float(v)) + 80 for v in re.search(r'width:([\d.]+)px;height:([\d.]+)px', source).groups()]
        page = browser.new_page(viewport={'width': size[0], 'height': size[1]}, device_scale_factor=2)
        page.set_content(source)
        save(Image.open(io.BytesIO(page.screenshot())), path)
        page.close()
    browser.close()
print(f'Wrote {len(list(OUT.iterdir()))} previews to {OUT}')
