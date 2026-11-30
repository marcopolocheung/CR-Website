"""CASH-02: guided counts, blank and zero, arrows, parity, print and recovery.
Uses synthetic API responses only. Serve out/ with --api-base matching the build,
or use local Next with the default loopback API override.
"""
import argparse
import json
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
from pypdf import PdfReader
import cash_sheet_steps as steps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('base', nargs='?', default='http://127.0.0.1:3027')
parser.add_argument('--api-base', default='http://127.0.0.1:8787', help='API URL intercepted with synthetic responses; never contacted')
parser.add_argument('--page-path', default='/internal/bookkeeping/', help='Use /internal/bookkeeping.html when serving out/ with a plain HTTP server')
args = parser.parse_args()
base = args.base
assert urlparse(base).hostname in ('127.0.0.1', 'localhost')
TOKEN = 'synthetic-guided-count-token'

def open_cash_detail(page, name):
    """Use the named secondary disclosure before exercising its original action."""
    detail = page.locator('[data-cash-' + name + ']')
    if detail.get_attribute('open') is None:
        detail.locator(':scope > summary').click()
    expect(detail).to_have_attribute('open', '')

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(viewport={'width':768, 'height':1024}, has_touch=True)
    errors, writes = [], []
    mode = {'offline': False}
    saved = {'sheet': None}
    def api(route):
        headers = {'access-control-allow-origin':'*', 'access-control-allow-headers':'Authorization,Content-Type', 'access-control-allow-methods':'GET,PUT,OPTIONS'}
        request = route.request
        path = urlparse(request.url).path
        if request.method == 'OPTIONS': route.fulfill(status=204, headers=headers)
        elif request.headers.get('authorization') != 'Bearer '+TOKEN: route.fulfill(status=401, json={'error':'unauthorized'}, headers=headers)
        elif '/api/auth/verify' in path: route.fulfill(status=200, json={'ok':True}, headers=headers)
        elif request.method == 'PUT':
            if mode['offline']: route.abort(); return
            writes.append(request.post_data_json)
            saved['sheet'] = request.post_data_json['sheet']
            saved['doc'] = {**request.post_data_json, 'store': path.split('/')[3], 'date': path.split('/')[4], 'updatedAt':'2026-10-24T20:00:00Z'}
            route.fulfill(status=200, json={'updatedAt':'2026-10-24T20:00:00Z', 'extraMoney': saved['sheet'].get('extraMoney', '')}, headers=headers)
        elif path.count('/') == 4:
            route.fulfill(status=200 if saved['sheet'] else 404, json=saved['doc'] if saved['sheet'] else {'error':'not_found'}, headers=headers)
        else: route.fulfill(status=200, json={'days':[]}, headers=headers)
    def remote(route): errors.append('Unexpected production request: '+route.request.url); route.abort()
    context.route('https://*.workers.dev/**', remote)
    context.route(args.api_base.rstrip('/')+'/**', api)
    page = context.new_page(); page.on('pageerror', lambda error: errors.append(str(error)))
    def unlock(target):
        steps.tab(target, 'saved'); steps.code(target, TOKEN)
    def entered(denomination=0):
        # The device copy keeps blank ('') and an entered zero ('0') apart.
        drafts = page.evaluate("Object.entries(localStorage).filter(([k]) => k.startsWith('cr-internal-draft:')).map(([, v]) => JSON.parse(v))")
        return max(drafts, key=lambda d: d['updatedAt'])['payload']['am'][0]['countInputs'][denomination]
    page.goto(base+args.page_path); page.wait_for_load_state('networkidle')
    unlock(page); steps.start(page, 'cash-out', 'Guided fixture', 'CR2', '2026-10-24')
    am = page.locator('[data-cashier-card="am-0"]')
    expect(page.locator('#am-0-10000')).to_have_value('')
    expect(page.locator('#am-0-5000')).to_have_value('')
    page.locator('#am-0-name').fill('Ana long cashier name for wrapped context')
    page.locator('#am-0-name').press('Enter')
    expect(page.locator('#am-0-10000')).to_be_focused()
    page.locator('#am-0-10000').fill('0')
    expect(page.locator('#am-0-10000')).to_have_value('0')
    assert entered() == '0'
    page.locator('#am-0-10000').fill('')
    assert entered() == ''
    page.locator('#am-add-cashier').click()
    expect(page.locator('#am-1-name')).to_be_focused()
    expect(page.locator('#am-1-10000')).to_have_value('')
    page.locator('[data-cashier-card="am-1"]').get_by_role('button', name='Remove cashier', exact=True).click()
    page.get_by_role('dialog').get_by_role('button', name='Confirm', exact=True).click()
    expect(page.locator('#am-1-name')).not_to_be_visible()
    expect(page.locator('#am-add-cashier')).to_be_focused()
    # Arrows and the Up and Down keys change one bill at a time, and the amount follows.
    expect(page.get_by_text('Count keypad')).to_have_count(0)
    arrow = lambda field, way: page.locator(f'#{field} ~ [data-step={way}]')
    page.locator('#am-0-10000').fill('0')
    expect(arrow('am-0-10000', 'down')).to_be_disabled()
    arrow('am-0-5000', 'up').tap(); arrow('am-0-5000-amount', 'up').tap()
    expect(page.locator('#am-0-5000')).to_have_value('2')
    expect(page.locator('#am-0-5000-amount')).to_have_value('100.00')
    expect(am.locator('[data-drawer-totals]')).to_contain_text('$100.00')
    page.locator('#am-0-5000').press('ArrowDown'); expect(page.locator('#am-0-5000-amount')).to_have_value('50.00')
    page.locator('#am-0-5000').press('ArrowUp'); expect(page.locator('#am-0-5000')).to_be_focused()
    expect(page.locator('#am-0-5000')).to_have_value('2')
    # Raw invalid text must remain correctable; it is not truncated or sent to the server.
    page.locator('#am-0-10000').fill('1e3')
    expect(page.locator('#am-0-10000')).to_have_attribute('aria-invalid','true')
    page.locator('#cashout-review').click()
    expect(page.locator('#am-0-10000')).to_be_focused()
    assert not writes
    expect(page.locator('#am-0-10000')).to_have_value('1e3')
    page.locator('#am-0-10000').fill('0')
    # Dollar entry updates counts exactly; nonmultiples remain visible and block save.
    page.locator('#am-0-2000-amount').fill('60.00')
    expect(page.locator('#am-0-2000')).to_have_value('3')
    page.locator('#am-0-2000').fill('4')
    expect(page.locator('#am-0-2000-amount')).to_have_value('80.00')
    page.locator('#am-0-2000-amount').fill('10')
    expect(page.locator('#am-0-2000-amount')).to_have_attribute('aria-invalid', 'true')
    page.locator('#cashout-review').click()
    expect(page.locator('#am-0-2000-amount')).to_be_focused()
    assert not writes
    page.locator('#am-0-2000-amount').fill('')
    expect(page.locator('#am-0-2000')).to_have_value('')
    page.locator('#am-0-25-amount').fill('0.75')
    expect(page.locator('#am-0-25')).to_have_value('3')
    page.locator('#am-0-25-amount').fill('')
    page.locator('#am-0-5000-amount').fill('100.00')
    steps.leave_count(page)
    page.reload(); page.wait_for_load_state('networkidle'); unlock(page)
    steps.resume_count(page, 'Guided fixture', 'Reload fixture')
    expect(page.locator('#am-0-10000')).to_have_value('0')
    expect(page.locator('#am-0-5000')).to_have_value('2')
    expect(page.locator('#am-0-5000-amount')).to_have_value('100.00')
    expect(page.locator('#am-0-2000')).to_have_value('')
    # Independent resume preserves the original and does not overwrite the first editor's local status.
    second = context.new_page(); second.on('pageerror', lambda error: errors.append(str(error)))
    second.goto(base+args.page_path); second.wait_for_load_state('networkidle')
    unlock(second); steps.resume_count(second, 'Guided fixture', 'Independent fixture')
    second.locator('#am-0-10000').fill('9')
    expect(page.locator('#am-0-10000')).to_have_value('0')
    second.close()
    # EN/ES switching, touch arrows and small-screen wrapping retain values.
    page.get_by_role('button', name='Español', exact=True).tap()
    page.set_viewport_size({'width':390, 'height':844})
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    arrow('am-0-5000', 'up').tap(); expect(page.locator('#am-0-5000')).to_have_value('3')
    arrow('am-0-5000', 'down').tap(); expect(page.locator('#am-0-5000')).to_have_value('2')
    for target in page.locator('[data-cashier-card="am-0"] [data-step]').all():
        box = target.bounding_box(); assert box['height'] >= 44 and box['width'] >= 44, box
    expect(page.locator('#am-0-10000')).to_have_value('0')
    page.get_by_role('button', name='English', exact=True).tap()
    # Existing float, cents, AM/PM and Toast/Z examples must produce the same wire totals.
    page.set_viewport_size({'width':1280, 'height':900})
    page.locator('#am-0-10000').fill('3'); page.locator('#am-0-5000').fill('0')
    page.locator('#am-0-toast').fill('199.75')
    page.locator('#pm-0-name').fill('PM cashier')
    page.locator('#pm-0-5000').fill('2'); page.locator('#pm-0-toast').fill('0')
    page.locator('#z-report').fill('201')
    day_total = page.locator('#cashout-editor [data-cash-day-fields]')
    expect(day_total).to_contain_text('-$1.00')
    page.locator('#extra-money').fill('1.005')
    page.locator('#extra-money').press('Enter')  # The paper's order: extra money, then the Z report.
    expect(page.locator('#z-report')).to_be_focused()
    page.locator('#cashout-review').click()
    expect(page.locator('#extra-money')).to_be_focused()
    expect(page.locator('#extra-money')).to_have_attribute('aria-invalid', 'true')
    assert not writes
    page.locator('#extra-money').fill('1.00')
    expect(day_total).not_to_contain_text('-$1.00')
    expect(day_total).to_contain_text('$201.00')
    steps.save_day(page)
    expect(page.locator('#cashout-editor [data-save-state]')).to_have_attribute('data-save-state','server')
    expected = {'amDeposit':20000,'pmDeposit':0,'amOverShort':25,'pmOverShort':0,'deposit':20100,'overShort':25,'zOverShort':0}
    assert writes[-1]['totals'] == expected, writes[-1]
    assert 'countInputs' not in json.dumps(writes[-1])
    assert 'amountInputs' not in json.dumps(writes[-1])
    assert writes[-1]['sheet']['extraMoney'] == '1.00'
    assert writes[-1]['sheet']['am'][0]['counts'] == [3]+[0]*10
    # Existing sales converter receives the same saved-day amounts.
    steps.start(page, 'sales', 'Sales fixture', 'CR2', '2026-10-24')
    page.get_by_role('button', name='Fill from cash-out', exact=True).click()
    expect(page.locator('#sc-amDeposit')).to_have_value('200.00')
    expect(page.locator('#sc-amOverShort')).to_have_value('0.25')
    expect(page.locator('#sc-pmDeposit')).to_have_value('0.00')
    expect(page.locator('#sc-pmOverShort')).to_have_value('0.00')
    steps.tab(page, 'cash-out'); steps.reopen(page, 'cash-out')
    # Print produces the familiar English AM/PM/count/Toast/Z paper output even from Spanish UI.
    page.get_by_role('button', name='Español', exact=True).click()
    page.evaluate("window.dispatchEvent(new Event('beforeprint'))")
    page.emulate_media(media='print')
    expect(page.locator('[data-entry-summary]')).not_to_be_visible()
    page.pdf(path='/tmp/cash-02-output.pdf', format='Letter', print_background=True)
    text = '\n'.join(sheet.extract_text() for sheet in PdfReader('/tmp/cash-02-output.pdf').pages)
    text = ' '.join(text.split())  # A long label may wrap on paper.
    for content in ['AM shift','PM shift','Toast cash payments','Toast Expected Cash Collected (Z report)','Extra money ($)','201.00','199.75','200.00','Ana long cashier','PM cashier']:
        assert content in text, 'Missing print content: '+content
    assert 'Edit sheet' not in text and 'Save day' not in text and 'Revisar' not in text
    page.emulate_media(media='screen'); page.evaluate("window.dispatchEvent(new Event('afterprint'))")
    expect(page.locator('#cashout-save')).to_be_visible()
    page.get_by_role('button', name='English', exact=True).click(); steps.edit(page)
    # Loading server data preserves financial values without guessing device entry completeness.
    open_cash_detail(page, 'tools')
    page.get_by_role('link', name='Load saved', exact=True).click()
    expect(page.locator('[data-lookup-detail] [data-saved-cash-detail]')).to_be_visible()
    page.get_by_role('button',name='Edit a copy',exact=True).click()
    page.locator('#cash-copy-preparer').fill('Saved copy fixture')
    page.get_by_role('button',name='Create device draft',exact=True).click()
    page.get_by_role('dialog').get_by_role('button',name='Confirm',exact=True).click()
    expect(am).to_contain_text('original entry status is unknown')
    expect(page.locator('#am-0-10000')).to_have_value('3')
    expect(page.locator('#am-0-10000-amount')).to_have_value('300.00')
    expect(page.locator('#extra-money')).to_have_value('1.00')
    page.locator('#am-0-10000').fill('4')
    assert entered() == '4' and entered(1) is None
    expect(am).to_contain_text('original entry status is unknown')
    mode['offline'] = True
    steps.save_day(page)
    expect(page.locator('[data-cash-comparison]:visible')).to_be_visible()
    page.get_by_role('button',name='Review replacement',exact=True).click()
    page.get_by_role('dialog').get_by_role('button',name='Confirm',exact=True).click()
    expect(page.locator('#cashout-editor [data-save-state]')).to_have_attribute('data-save-state','waiting')
    expect(page.locator('#cashout-editor #am-0-10000')).to_have_text('4')
    mode['offline'] = False
    steps.save_day(page)
    expect(page.locator('[data-cash-comparison]:visible')).to_be_visible()
    page.get_by_role('button',name='Review replacement',exact=True).click()
    page.get_by_role('dialog').get_by_role('button',name='Confirm',exact=True).click()
    expect(page.locator('#cashout-editor [data-save-state]')).to_have_attribute('data-save-state','server')
    steps.edit(page)
    # Storage denial keeps raw count text visible and blocks destructive handoff.
    page.evaluate('() => { Storage.prototype.setItem=function(){throw new DOMException("denied","SecurityError")} }')
    page.locator('#am-0-10000').fill('2.5')
    expect(page.locator('[data-save-state]')).to_have_attribute('data-save-state','failed')
    steps.leave_count(page)
    expect(page.locator('#am-0-10000')).to_have_value('2.5')
    assert not errors, '\n'.join(errors)
    browser.close()
    print('PASS CASH-02: linked denomination count/amount entry, exact coin amounts, invalid-entry save guards, extra-money Z reconciliation, saved reload, arrows and Up/Down keys, EN/ES touch arrows, phone layout, sales linkage, English PDF output, offline retry and denied-storage recovery')
