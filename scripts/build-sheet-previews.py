"""Draw a blank picture of each cash sheet for its card. Rerun after changing a sheet.

Usage: python3 scripts/build-sheet-previews.py http://127.0.0.1:3061   (needs playwright, pillow; synthetic data, loopback only)
The static export must be built with NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787.
"""
import base64, io, json, subprocess, sys
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:3061'
assert urlsplit(base).hostname in ('127.0.0.1', 'localhost'), 'Local server required'
ROOT = Path(__file__).resolve().parent.parent
OUT, WIDTH, CORS = ROOT / 'public/internal/sheet-previews', 600, {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
fixture = lambda name: json.loads(subprocess.check_output(['node', '--import', 'jiti/register', f'scripts/{name}.ts'], cwd=ROOT))
files, comparison = fixture('create-import-fixtures'), fixture('create-comparison-fixtures')


def api(route):
    request, url = route.request, urlsplit(route.request.url)
    if f'{url.scheme}://{url.netloc}' == base: return route.continue_()
    if url.netloc != '127.0.0.1:8787': return route.abort()
    if request.method == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
    store = comparison.get(url.path.split('/')[4]) if url.path.startswith('/api/internal/import-') else None
    body = {'ok': True, 'days': []} if not store else {'record': store['directory']} if 'directory' in url.path else store['page'] if 'schedules' in url.path else {'records': store['imports'], 'nextCursor': None}
    route.fulfill(status=200, json=body, headers=CORS)


def sheet(page, name, **dates):
    page.goto(base + '/internal/bookkeeping', wait_until='networkidle')
    page.locator(f'[data-sheet-card={name}]').click()
    if page.locator('input[type=password]:visible').count():
        page.locator('input[type=password]:visible').fill('synthetic-preview'); page.keyboard.press('Enter')
    for key, value in dates.items(): page.locator(f'#sheet-{key}').fill(value)
    page.locator('#sheet-name').fill('Preview'); page.locator('#sheet-store').select_option('CR3')
    page.get_by_role('dialog').locator('button[type=submit]').click()


def add(page, field, name, key):
    page.locator(f'#{field}').set_input_files({'name': name, 'mimeType': 'application/octet-stream', 'buffer': base64.b64decode(files[key])})


OUT.mkdir(exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    for name in ('cash-out', 'sales', 'hours', 'comparison'):
        context = browser.new_context(viewport={'width': 1300, 'height': 1400}, device_scale_factor=2, reduced_motion='reduce')
        context.route('**/*', api)
        page = context.new_page()
        if name == 'cash-out':
            sheet(page, name); page.locator('#cashout-review').click()
        elif name == 'sales':
            sheet(page, name)
            for slot in ('general', 'lunch', 'dinner'): add(page, f'sc-file-{slot}', f'{slot}.xlsx', slot)
            page.locator('#sc-prepare:enabled').click()
        elif name == 'hours':
            sheet(page, name, start='2026-10-01', end='2026-10-31'); add(page, 'hc-file', 'hours.csv', 'hours'); page.locator('#hc-prepare:enabled').click()
        else:
            sheet(page, name, start='2026-10-01', end='2026-10-31'); page.locator('#comparison-run:enabled').click()
        paper = page.locator(f'[data-cash-panel={name}] article:visible').last
        page.locator('[data-sheet-step]:not([data-sheet-step=fill]):visible').wait_for()
        # Blank every answer, so the card shows an empty sheet and no figures.
        paper.evaluate('''sheet => { const keep = element => element.style.visibility = 'hidden'
          sheet.querySelectorAll('td > *, [class*=answer]').forEach(keep)
          sheet.querySelectorAll('[data-sign]').forEach(cell => { cell.style.background = 'none' })
          sheet.querySelectorAll('td').forEach(cell => { if (!cell.children.length) cell.textContent = '\\u00a0' })
          if (sheet.querySelector('[data-hours-page],[data-report-context]')) sheet.querySelectorAll('tbody th').forEach(cell => { cell.textContent = '\\u00a0' })
          sheet.querySelectorAll('details, p, [class*=deposit]').forEach(element => { element.style.display = 'none' }) }''')
        page.add_style_tag(content='[data-internal-banner],[data-assistant-layer]{display:none!important}')
        image = Image.open(io.BytesIO(paper.screenshot())).convert('RGB')
        image = image.resize((WIDTH, round(image.height * WIDTH / image.width)), Image.LANCZOS)
        # Short sheets get blank paper below, so the 4:3 card never crops their sides.
        page_image = Image.new('RGB', (WIDTH, max(WIDTH * 3 // 4, min(image.height, WIDTH * 11 // 8))), 'white')
        page_image.paste(image, (0, 0))
        page_image.save(OUT / f'{name}.webp', quality=80, method=6)
        context.close()
    browser.close()
print(f'Wrote {len(list(OUT.iterdir()))} previews to {OUT}')
