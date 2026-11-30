"""New form goes from one short dialog straight into the form (synthetic data, loopback only).

Usage: python3 scripts/test-forms-quick-start.py http://127.0.0.1:3061 [--artifacts DIR]
The static export must be built with NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787.
"""
import argparse
import json
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

args = argparse.ArgumentParser()
args.add_argument('base'); args.add_argument('--artifacts')
args = args.parse_args()
assert urlparse(args.base).hostname in ('127.0.0.1', 'localhost'), 'Local server required'
TOKEN = 'synthetic-quick-start-token'
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
errors, external = [], []

def api(route):
    url = urlparse(route.request.url)
    if url.hostname not in ('127.0.0.1', 'localhost'): external.append(route.request.url); return route.abort()
    if url.port != 8787: return route.continue_()
    if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
    body = {'/api/auth/verify': {'ok': True}, '/api/writeups': {'writeUps': []}, '/api/forms': {'forms': []}}.get(url.path, {})
    route.fulfill(status=200, json=body, headers=CORS)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    def workspace(width=1440):
        context = browser.new_context(viewport={'width': width, 'height': 1000}, reduced_motion='reduce', timezone_id='America/Chicago')
        context.route('**/*', api)
        page = context.new_page(); page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.base + '/internal/forms', wait_until='networkidle')
        return context, page
    def shot(page, name):
        if args.artifacts:
            Path(args.artifacts).mkdir(parents=True, exist_ok=True); page.screenshot(path=f'{args.artifacts}/{name}.png')
    drafts = lambda page: page.evaluate("Object.entries(localStorage).filter(([k])=>k.startsWith('cr-internal-draft:')).map(([,v])=>v)")
    start = lambda page: page.get_by_role('dialog').locator('button[type=submit]')
    def unlock(page):
        page.locator('#cashout-code:visible').fill(TOKEN); page.locator('#cashout-code:visible').press('Enter')

    # A locked card asks for the code in the same dialog, then only date, name and (first time) store.
    context, page = workspace()
    page.locator('[data-forms-blank-new=injury-report]').click()
    dialog = page.get_by_role('dialog', name='Injury report')
    unlock(page)
    expect(dialog.locator('#form-draft-preparer')).to_be_focused()
    expect(dialog.locator('[data-forms-new-type]')).to_have_count(0)
    expect(dialog.locator('#form-draft-date')).to_have_value(page.evaluate("new Date().toLocaleDateString('en-CA')"))
    expect(dialog.locator('#form-draft-store')).to_have_value('')
    shot(page, 'card-dialog')
    # Blank names and an unchosen store never start a form.
    dialog.locator('#form-draft-preparer').fill('   '); dialog.locator('#form-draft-store').select_option('CR2'); start(page).click()
    expect(dialog).to_be_visible(); assert drafts(page) == []
    dialog.locator('#form-draft-preparer').fill(' Maria '); dialog.locator('#form-draft-store').select_option(''); start(page).click()
    expect(dialog).to_be_visible(); assert drafts(page) == []
    dialog.locator('#form-draft-store').select_option('CR2'); dialog.locator('#form-draft-date').fill('2026-10-05')
    dialog.locator('#form-draft-preparer').press('Enter')
    employee = page.locator('[data-form-editor] #form-field-employee')
    expect(employee).to_be_visible(); expect(page.get_by_role('dialog')).to_have_count(0); shot(page, 'straight-into-form')
    saved = [json.loads(raw) for raw in drafts(page)]
    assert len(saved) == 1 and saved[0]['context'] == {'task': 'form', 'formType': 'injury-report', 'storeId': 'CR2', 'businessDate': '2026-10-05'}, saved
    form = saved[0]['payload']['form']
    assert (form['store'], form['date'], form['preparedBy'], saved[0]['preparer']) == ('CR2', '2026-10-05', 'Maria', 'Maria'), saved
    employee.fill('Typed person')
    # A device clock corrected backwards must not stop the draft from saving.
    page.evaluate("() => { window.realDate = Date; window.Date = class extends window.realDate { constructor(...a) { if (a.length) super(...a); else super(window.realDate.now() - 60000) } static now() { return window.realDate.now() - 60000 } } }")
    employee.fill('Typed after clock correction')
    assert json.loads(drafts(page)[0])['payload']['form']['fields']['employee'] == 'Typed after clock correction', 'Draft not saved after the clock moved back'
    page.evaluate('() => { window.Date = window.realDate }')

    # Leaving the form waits for the device copy, then opens the drafts list.
    page.evaluate("() => { window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } }")
    employee.fill('Typed while storage is full')
    page.get_by_role('button', name='Choose another draft', exact=True).click()
    confirm = page.get_by_role('dialog').get_by_role('button', name='Confirm', exact=True)
    confirm.click()
    expect(employee).to_have_value('Typed while storage is full')
    page.evaluate('() => { Storage.prototype.setItem = window.realSet }')
    page.get_by_role('button', name='Choose another draft', exact=True).click()
    if confirm.is_visible(): confirm.click()
    expect(page.locator('[data-forms-status=draft]')).to_have_attribute('aria-pressed', 'true')
    expect(page.locator('tr[data-form-status=draft]')).to_contain_text('Typed while storage is full')
    expect(page.locator('[data-still-open]')).to_have_count(0)

    # The header button asks for the type too, and the device remembers the store but never the name.
    page.get_by_role('button', name='New form', exact=True).click()
    dialog = page.get_by_role('dialog', name='New form')
    expect(dialog.locator('[data-forms-new-type]')).to_have_count(5)
    expect(dialog.locator('#form-draft-store')).to_have_value('CR2'); expect(dialog.locator('#form-draft-preparer')).to_have_value('')
    dialog.locator('#form-draft-preparer').fill('Luis'); start(page).click()
    expect(dialog).to_be_visible(); assert len(drafts(page)) == 1
    dialog.locator('[data-forms-new-type=write-up]').click(); shot(page, 'header-dialog'); start(page).click()
    expect(page.locator('[data-forms-heading]')).to_have_text('Write-up')
    expect(page.locator('[data-form-editor] #form-field-incident')).to_be_visible()
    # Open work is checked before the dialog, so a warning never costs typed details; Cancel returns to it.
    page.locator('[data-form-editor] #form-field-incident').fill('Work in progress')
    page.get_by_role('button', name='New form', exact=True).click()
    confirm.click(); expect(dialog).to_be_visible()
    dialog.get_by_role('button', name='Cancel', exact=True).click()
    expect(page.locator('[data-form-editor] #form-field-incident')).to_have_value('Work in progress')
    tab = page.locator('nav a[href="#saved"]'); tab.click(); page.locator('[data-still-open]').click(); page.locator('[data-still-open-item=form]').click()
    expect(page.locator('[data-form-editor] #form-field-incident')).to_have_value('Work in progress')
    # Cancel and Escape leave nothing behind.
    count = len(drafts(page))
    for close in ('Cancel', 'Escape'):
        page.get_by_role('button', name='New form', exact=True).click()
        confirm.click(); expect(dialog).to_be_visible()
        page.get_by_role('dialog').get_by_role('button', name='Cancel', exact=True).click() if close == 'Cancel' else page.keyboard.press('Escape')
        expect(dialog).to_have_count(0)
    assert len(drafts(page)) == count
    context.close()

    # Narrow Spanish, normal and enlarged text.
    for width in (390, 320):
        context, page = workspace(width)
        page.get_by_role('button', name='Español', exact=True).click()
        page.locator('[data-forms-blank-new=pay-rate-increase]').click(); unlock(page)
        expect(page.locator('#form-draft-preparer')).to_be_focused(); page.keyboard.press('Escape')
        page.locator('[data-forms-new]').click()
        if width == 320: page.evaluate('document.documentElement.style.fontSize="32px"')
        assert page.get_by_role('dialog').evaluate('node => node.scrollWidth <= node.clientWidth'), width
        assert page.evaluate('document.documentElement.scrollWidth') <= width, width
        shot(page, f'header-dialog-es-{width}'); context.close()
    browser.close()
assert not errors, errors
assert not external, external
print('PASS: one dialog into the form, code in place, required fields, remembered store, safe close and narrow Spanish')
