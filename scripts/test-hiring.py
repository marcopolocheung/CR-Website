"""New hire packet from link to completion, in both languages (synthetic data, loopback only).

Usage, from the repo root: python3 scripts/test-hiring.py [--artifacts DIR]
Starts scripts/hiring-dev.mjs itself. Set CHROMIUM to use a browser that Playwright did not install.
"""
import argparse, json, os, re, subprocess, tempfile
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

args = argparse.ArgumentParser(); args.add_argument('--artifacts'); args = args.parse_args()
shots = Path(args.artifacts or tempfile.mkdtemp()); shots.mkdir(parents=True, exist_ok=True)
SSN = '000-12-3456'
WORDS = {
    'en': dict(pick='English', next='Continue', send='Send', again='Send again', back='Back', edit='Edit', sent='Sent', dead='This link no longer works'),
    'es': dict(pick='Español', next='Continuar', send='Enviar', again='Enviar de nuevo', back='Atrás', edit='Editar', sent='Enviado', dead='Este enlace ya no funciona'),
}
problems = []

def watch(page):
    page.on('pageerror', lambda error: problems.append(f'page error: {error}'))
    page.on('console', lambda message: problems.append(message.text) if message.type == 'error' and 'Failed to load resource' not in message.text else None)
    return page
def fits(page, name):
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), f'sideways scroll: {name}'
    page.screenshot(path=shots / f'{name}.png', full_page=True)
def exact(page, role, name): return page.get_by_role(role, name=name, exact=True)

def create(page, base, name, uniform):
    page.goto(base + '/#/new')
    page.get_by_label('full name').fill(name)
    page.get_by_label('Store', exact=True).select_option('CR3')
    page.get_by_label('Position').fill('Cashier')
    page.get_by_label('Start date').fill('2027-01-04')
    page.get_by_label('Pay rate').fill('12.50')
    page.get_by_label('Serving alcohol').check(); page.get_by_label('Cashier contract').check()
    if uniform:
        page.get_by_label('Uniform agreement').check()
        page.get_by_label('Shirts').fill('2'); page.get_by_label('Caps').fill('1')
    fits(page, f'manager-new-{page.viewport_size["width"]}')
    exact(page, 'button', 'Create packet and link').click()
    link = page.get_by_label('Link', exact=True); expect(link).to_be_visible()
    assert page.locator('img.qr').evaluate('image => image.complete && image.naturalWidth > 0'), 'QR code did not draw'
    fits(page, f'manager-link-{page.viewport_size["width"]}')
    return link.input_value()

def fill_info(page):
    for key, value in dict(firstName='Ana', lastName='<script>alert(1)</script>', address='1 Calle Ñ', city='San Antonio', zip='78201', phone='(210) 555-0100', birthday='1999-02-28', dependents='0').items():
        page.locator(f'[id="info.{key}"]').fill(value)
    page.locator('[id="info.ssn"]').press_sequentially('000123456')
    expect(page.locator('[id="info.ssn"]')).to_have_value(SSN)
    page.locator('[id="info.state"]').select_option('TX'); page.locator('[id="info.maritalStatus"]').select_option('single')

def fill_form(page, link, lang, pages, keyboard):
    w = WORDS[lang]; width = page.viewport_size['width']
    page.goto(link)
    exact(page, 'button', w['pick']).first.click()
    def forward():
        control = exact(page, 'button', w['next'])
        if keyboard: control.focus(); page.keyboard.press('Enter')
        else: control.click()
    expect(page.get_by_text('Cashier')).to_be_visible(); assert page.evaluate('document.documentElement.lang') == lang
    fits(page, f'hire-{lang}-job-{width}'); forward()
    forward()  # empty: the summary must appear and take focus
    expect(page.locator('.error-summary')).to_be_focused(); fits(page, f'hire-{lang}-errors-{width}')
    fill_info(page); fits(page, f'hire-{lang}-info-{width}')
    page.go_back(); expect(page.locator('[id="info.ssn"]')).to_have_count(0); page.go_forward()
    expect(page.locator('[id="info.ssn"]')).to_have_value(SSN)
    forward()
    for name in pages:
        box = page.locator(f'[id="signatures.{name}.read"]'); expect(box).to_be_visible()
        expect(page.locator('h1')).to_be_focused()
        if keyboard: box.focus(); page.keyboard.press('Space')
        else: box.check()
        page.locator(f'[id="signatures.{name}"]').fill('Ana Ñúñez')
        fits(page, f'hire-{lang}-{name}-{width}'); forward()
    expect(exact(page, 'button', w['send'])).to_be_visible()
    assert SSN not in page.locator('main').inner_text(), 'full SSN shown on the check page'
    fits(page, f'hire-{lang}-check-{width}')

def send_after_lost_answer(page, lang):
    """The first answer is lost after the server saved it, so the retry must be the same submission."""
    w, sent = WORDS[lang], []
    def lose(route):
        sent.append(route.request.post_data)
        if len(sent) == 1: route.fetch(); return route.abort()
        route.continue_()
    page.route('**/api/submit', lose)
    exact(page, 'button', w['send']).click()
    again = exact(page, 'button', w['again']); expect(again).to_be_visible(); fits(page, f'hire-{lang}-unconfirmed')
    again.click()
    expect(page.get_by_role('heading', level=1)).to_contain_text(w['sent']); fits(page, f'hire-{lang}-sent')
    assert len(sent) == 2 and sent[0] == sent[1], 'retry was not identical'
    assert '#' not in page.url and SSN not in page.content(), 'link or answers left on the page'
    assert page.evaluate('localStorage.length + sessionStorage.length + document.cookie.length') == 0, 'something was stored in the browser'

def finish(page, base, context, keyboard):
    page.goto(base + '/#/'); page.reload()
    page.get_by_role('link', name=re.compile('^Ana')).first.click()
    expect(exact(page, 'button', 'Mark complete')).to_be_visible(); fits(page, f'manager-ready-{page.viewport_size["width"]}')
    assert page.get_by_text('Packet, current version').count() == 1, 'packet saved more than once'
    with context.expect_page() as opened: page.get_by_role('link', name=re.compile('^Open .*new tab')).click()
    packet = opened.value; packet.wait_for_load_state()
    text = packet.locator('body').inner_text()
    assert SSN in text and '<script>alert(1)</script>' in text and 'Ana Ñúñez' in text, 'packet is missing answers'
    assert packet.locator('script').count() == 0, 'markup from an answer was not escaped'
    packet.pdf(path=shots / f'packet-{page.viewport_size["width"]}.pdf')
    packet.screenshot(path=shots / f'packet-{page.viewport_size["width"]}.png', full_page=True); packet.close()
    exact(page, 'button', 'Mark complete').click(); expect(page.locator('main .error-summary:visible').first).to_be_focused()
    upload = page.locator('input[type=file]')
    page.get_by_label('What it is').select_option('w4')
    upload.set_input_files({'name': 'w4.pdf', 'mimeType': 'application/pdf', 'buffer': b'<html>not a pdf</html>'})
    exact(page, 'button', 'Upload file').click(); expect(page.get_by_text('not a real PDF')).to_be_visible()
    upload.set_input_files({'name': 'w4.pdf', 'mimeType': 'application/pdf', 'buffer': b'%PDF-1.4 synthetic'})
    exact(page, 'button', 'Upload file').click(); expect(page.get_by_text('W-4 scan', exact=True)).to_be_visible()
    boxes = page.locator('fieldset input[type=checkbox]'); assert boxes.count() == 16, boxes.count()
    for box in boxes.all():
        if keyboard: box.focus(); page.keyboard.press('Space')
        else: box.check()
    exact(page, 'button', 'Mark complete').click()
    page.get_by_label('Employment end date').fill('2027-06-01'); exact(page, 'button', 'Save end date').click()
    expect(page.locator('main')).to_contain_text('Jan 4, 2030'); fits(page, f'manager-complete-{page.viewport_size["width"]}')

server = subprocess.Popen(['node', 'scripts/hiring-dev.mjs'], stdout=subprocess.PIPE, text=True)
try:
    line = next((line for line in server.stdout if line.startswith('{')), None); assert line, 'local server did not start'
    ready = json.loads(line)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('CHROMIUM'))
        def local(context):
            context.route('**/*', lambda route: route.continue_() if route.request.url.startswith((ready['newhire'], ready['manager'], 'data:')) else route.abort())
            context.set_default_timeout(8000); return context
        signed_out = watch(local(browser.new_context()).new_page())
        assert signed_out.goto(ready['manager']).status == 401, 'manager page opened without sign-in'
        for lang, width, uniform, keyboard in (('en', 1280, True, True), ('es', 375, False, False)):
            managers = local(browser.new_context(viewport={'width': width, 'height': 850}, extra_http_headers={'Cf-Access-Jwt-Assertion': ready['jwt']}))
            manager = watch(managers.new_page())
            link = create(manager, ready['manager'], 'Ana <b>Test</b>', uniform)
            hires = local(browser.new_context(viewport={'width': 320 if width < 400 else width, 'height': 700}))
            hire = watch(hires.new_page())
            fill_form(hire, link, lang, ['rules', 'alcohol', 'cashier', 'uniform'] if uniform else ['rules', 'alcohol', 'cashier'], keyboard)
            send_after_lost_answer(hire, lang)
            late = watch(hires.new_page()); late.goto(link); exact(late, 'button', WORDS[lang]['pick']).first.click()
            expect(late.locator('main')).to_contain_text(WORDS[lang]['dead'])
            finish(manager, ready['manager'], managers, keyboard)
            if lang == 'es':  # delete everything
                exact(manager, 'button', 'Delete packet').first.click(); dialog = manager.get_by_role('dialog')
                dialog.get_by_label('Reason').fill('test'); dialog.get_by_label('Type the name').fill('Ana <b>Test</b>')
                fits(manager, 'manager-delete'); exact(dialog, 'button', 'Delete packet').click()
                expect(manager.get_by_text('Complete (1)')).to_be_visible()
        emails = browser.new_context().request.get(ready['manager'] + '/__emails').json()
        assert len(emails) == 2 and not any('Ana' in mail or 'CR3' in mail or '3456' in mail for mail in emails), emails
        browser.close()
finally:
    server.terminate()
assert not problems, problems
print('PASS hiring: English desktop by keyboard, Spanish phone, lost answer, used link, review, upload, end date, delete. Screenshots:', shots)
