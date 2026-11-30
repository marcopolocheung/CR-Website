"""A cash count keeps its device copy when the device clock moves back (synthetic data, loopback only).

Usage: python3 scripts/test-cashout-clock.py http://127.0.0.1:3061
The static export must be built with NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787.
"""
import json
import sys
from urllib.parse import urlsplit
from playwright.sync_api import expect, sync_playwright

base = sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:3061'
assert urlsplit(base).hostname in ('127.0.0.1', 'localhost'), 'Local server required'
TOKEN, DAY, HOUR = 'synthetic-cash-clock-token', '2026-11-13', 3600000
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
# Every Date in the page reads the real time plus window.clockShift.
CLOCK = '''window.clockShift = 0; { const Real = Date; window.Date = class extends Real {
  constructor(...args) { if (args.length) super(...args); else super(Real.now() + window.clockShift) }
  static now() { return Real.now() + window.clockShift } } }'''
errors, external = [], []

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    def workspace():
        context = browser.new_context(viewport={'width': 1440, 'height': 1000}, service_workers='block', reduced_motion='reduce')
        puts, saved = [], {}
        def route(r):
            request, url = r.request, urlsplit(r.request.url)
            if f'{url.scheme}://{url.netloc}' == base: return r.continue_()
            if url.netloc != '127.0.0.1:8787': external.append(request.url); return r.abort()
            if request.method == 'OPTIONS': return r.fulfill(status=204, headers=CORS)
            if url.path == '/api/auth/verify': return r.fulfill(status=200, json={'ok': True}, headers=CORS)
            if url.path == f'/api/cashout/CR2/{DAY}':
                if request.method == 'PUT':
                    puts.append(request.post_data_json)
                    saved['day'] = {'v': 1, 'store': 'CR2', 'date': DAY, **puts[-1], 'updatedAt': '2026-11-14T18:00:00.000Z'}
                    return r.fulfill(status=200, json={'ok': True}, headers=CORS)
                return r.fulfill(status=200, json=saved['day'], headers=CORS) if saved else r.fulfill(status=404, json={'error': 'not_found'}, headers=CORS)
            r.fulfill(status=200, json={'days': []}, headers=CORS)
        context.route('**/*', route)
        context.add_init_script(CLOCK)
        page = context.new_page(); page.on('pageerror', lambda error: errors.append(str(error)))
        return context, page, puts
    def visible(page, selector): return page.locator(selector + ':visible')
    def unlock(page):
        page.wait_for_load_state('networkidle')
        expect(page.locator('[data-shell-ready=true]')).to_be_visible()
        visible(page, '#cashout-code').fill(TOKEN)
        page.get_by_role('button', name='Unlock', exact=True).click()
        expect(visible(page, '#cashout-code')).to_have_count(0)
    def choose(page, preparer):
        visible(page, '#cashout-store').select_option('CR2')
        visible(page, '#cashout-date').fill(DAY)
        visible(page, '#draft-preparer').fill(preparer)
    def start(page):
        page.goto(base + '/internal/bookkeeping'); unlock(page); choose(page, 'First preparer')
        page.get_by_role('button', name='Start new draft', exact=True).click()
        visible(page, '#am-0-name').fill('Drawer one'); visible(page, '#am-0-10000').fill('3')
        expect(state(page)).to_have_attribute('data-save-state', 'device')
    def state(page): return visible(page, '#cashout-editor [data-save-state]').first
    def stored(page):
        raw = page.evaluate("Object.entries(localStorage).filter(([key])=>key.startsWith('cr-internal-draft:')).map(([,value])=>value)")
        assert len(raw) == 1, raw
        return json.loads(raw[0])
    def lock(page):
        page.locator('[data-shell-lock]').click()
        expect(visible(page, '#cashout-code')).to_have_count(1)

    # An edit made after the clock moves back is saved, and the stored times stay in order.
    context, page, puts = workspace(); start(page)
    created = stored(page)['createdAt']
    page.evaluate('shift => { window.clockShift = shift }', -HOUR)
    visible(page, '#am-0-10000').fill('7')
    draft = stored(page)
    assert draft['payload']['am'][0]['counts'][0] == 7, 'Device copy not saved after the clock moved back: ' + str(draft['payload']['am'][0]['counts'][0])
    assert draft['createdAt'] == created and draft['updatedAt'] == created, draft
    expect(state(page)).to_have_attribute('data-save-state', 'device')
    # Once the clock is ahead of the start again, the real time is used.
    page.evaluate('shift => { window.clockShift = shift }', HOUR)
    visible(page, '#am-0-10000').fill('8')
    assert stored(page)['payload']['am'][0]['counts'][0] == 8 and stored(page)['updatedAt'] > created
    page.evaluate('shift => { window.clockShift = shift }', -HOUR)
    visible(page, '#am-0-10000').fill('9')

    # The newest count survives a reload and Resume as a copy.
    page.on('dialog', lambda dialog: dialog.accept())
    page.reload(); unlock(page); choose(page, 'Second preparer')
    page.get_by_role('button', name='Resume as a copy', exact=True).click()
    expect(visible(page, '#am-0-10000')).to_have_value('9')
    assert TOKEN not in page.evaluate('JSON.stringify({...localStorage,...sessionStorage})')
    context.close()

    # An unfinished count can still be locked.
    context, page, puts = workspace(); start(page)
    page.evaluate('shift => { window.clockShift = shift }', -HOUR)
    visible(page, '#am-0-10000').fill('7'); lock(page)
    assert stored(page)['payload']['am'][0]['counts'][0] == 7 and not puts
    context.close()

    # Save day sends the newest count once, and the saved count can then be locked.
    context, page, puts = workspace(); start(page)
    page.evaluate('shift => { window.clockShift = shift }', -HOUR)
    visible(page, '#am-0-10000').fill('7')
    visible(page, '#cashout-save').click()
    expect(state(page)).to_have_attribute('data-save-state', 'server')
    expect(visible(page, '#cashout-save')).to_be_enabled()
    visible(page, '#cashout-save').click()
    expect(visible(page, '[data-cash-comparison]')).to_be_visible()
    assert len(puts) == 1, puts
    assert puts[0]['sheet']['am'][0]['counts'][0] == 7 and puts[0]['totals']['amDeposit'] == 60000, puts
    lock(page)
    assert stored(page)['payload']['am'][0]['counts'][0] == 7 and len(puts) == 1
    context.close()

    assert not errors, errors
    assert not external, external
    browser.close()
print('PASS: after the clock moves back, cash edits save on the device, survive reload, allow locking, and Save day sends once')
