"""Cash sheets follow the Forms steps without losing work or changing figures (synthetic data, loopback only).

Usage: python3 scripts/test-cash-sheets.py http://127.0.0.1:3061 [--artifacts DIR]
The static export must be built with NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787.
"""
import argparse, base64, json, re, subprocess
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import expect, sync_playwright

args = argparse.ArgumentParser()
args.add_argument('base'); args.add_argument('--artifacts')
args = args.parse_args()
assert urlsplit(args.base).hostname in ('127.0.0.1', 'localhost'), 'Local server required'
ROOT, TOKEN, DAY = Path(__file__).resolve().parent.parent, 'synthetic-cash-sheets-token', '2026-10-20'
# The saved list covers the last 30 days, so cash counts use a recent day. The Toast fixtures use DAY.
COUNT = (date.today() - timedelta(days=3)).isoformat()
NEXT, COUNT_PAPER = (date.today() - timedelta(days=2)).isoformat(), f'{COUNT[5:7]}/{COUNT[8:]}/{COUNT[:4]}'
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
fixture = lambda name: json.loads(subprocess.check_output(['node', '--import', 'jiti/register', f'scripts/{name}.ts'], cwd=ROOT))
FILES, COMPARISON = fixture('create-import-fixtures'), fixture('create-comparison-fixtures')
errors, external = [], []
def note(text): print('PASS ' + text, flush=True)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    def workspace(hash='', width=1440, touch=False):
        context = browser.new_context(viewport={'width': width, 'height': 1000}, has_touch=touch, is_mobile=touch, reduced_motion='reduce', service_workers='block')
        state = {'days': {}, 'puts': [], 'posts': [], 'auth': True, 'history': True, 'saved': [], 'lookups': [], 'lookup': 'ok', 'held': []}
        def api(route):
            request, url = route.request, urlsplit(route.request.url)
            if f'{url.scheme}://{url.netloc}' == args.base: return route.continue_()
            if url.netloc != '127.0.0.1:8787': external.append(request.url); return route.abort()
            reply = lambda body, status=200: route.fulfill(status=status, json=body, headers=CORS)
            if request.method == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
            if not state['auth']: return reply({'error': 'unauthorized'}, 401)
            parts = url.path.strip('/').split('/')
            if parts[:2] == ['api', 'cashout']:
                if len(parts) == 3:
                    if not state['history']: return reply({'error': 'unavailable'}, 503)
                    return reply({'days': [{k: d[k] for k in ('date', 'totals', 'updatedAt')} for (s, _), d in state['days'].items() if s == parts[2] and d['date'] <= parse_qs(url.query)['to'][0] and d['date'] > (date.fromisoformat(parse_qs(url.query)['to'][0]) - timedelta(days=30)).isoformat()]})
                key = (parts[2], parts[3])
                if request.method == 'PUT':
                    state['puts'].append(request.post_data_json)
                    state['days'][key] = {'v': 1, 'store': key[0], 'date': key[1], **request.post_data_json, 'updatedAt': '2026-11-01T12:00:00.000Z'}
                    return reply({'ok': True, 'extraMoney': request.post_data_json['sheet'].get('extraMoney')})
                return reply(state['days'][key]) if key in state['days'] else reply({'error': 'not_found'}, 404)
            if parts[2:3] and parts[2].startswith('import-'):
                data = COMPARISON[parts[3]]
                if parts[2] == 'import-directory': return reply({'record': data['directory']})
                if parts[2] == 'import-schedules': return reply({**data['page'], 'start': parse_qs(url.query)['start'][0], 'end': parse_qs(url.query)['end'][0]})
                if request.method == 'POST':
                    body = request.post_data_json; state['posts'].append(body); saved = body['mutation']['data']
                    if any(r['id'] == body['id'] for r in state['saved']): return reply({'error': {'code': 'conflict'}}, 409)
                    record = {'schemaVersion': 1, 'family': 'import', 'id': body['id'], 'storeId': parts[3], 'revision': 1, 'context': {'kind': 'day', 'businessDate': DAY},
                              'createdAt': '2026-11-01T12:00:00.000Z', 'updatedAt': '2026-11-01T12:00:00.000Z', 'data': saved}
                    state['saved'].append(record); return reply({'record': record})
                query = {key: value[0] for key, value in parse_qs(url.query).items()}
                state['lookups'].append({'store': parts[3], **query})
                if state['lookup'] == 'hold': state['held'].append(route); return
                if state['lookup'] == 'down': return reply({'error': 'unavailable'}, 500)
                if state['lookup'] == 'off': return reply({'error': {'code': 'backend_unconfigured'}}, 503)
                if query['kind'] == 'sales': found = [r for r in state['saved'] if r['storeId'] == parts[3] and query['start'] == query['end'] == DAY]
                else: found = data['imports'] if (query['start'], query['end']) == ('2026-10-01', '2026-10-31') else []
                return reply({'records': found, 'nextCursor': None})
            reply({'ok': True, 'days': []})
        context.route('**/*', api)
        page = context.new_page(); page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.base + '/internal/bookkeeping' + hash, wait_until='networkidle')
        expect(page.locator('[data-shell-ready=true]')).to_be_visible()
        return context, page, state
    visible = lambda page, selector: page.locator(selector).filter(visible=True)
    def unlock(page):
        box = visible(page, 'input[type=password]'); box.fill(TOKEN); box.press('Enter')
        expect(visible(page, 'input[type=password]')).to_have_count(0)
    def begin(page, name='Maria Test', store='CR2', **dates):
        for key, value in dates.items(): page.locator(f'#sheet-{key}').fill(value)
        page.locator('#sheet-name').fill(name); page.locator('#sheet-store').select_option(store)
        page.get_by_role('dialog').locator('button[type=submit]').click()
        expect(page.locator('#sheet-name')).to_have_count(0); expect(visible(page, '[data-cash-panel]')).to_have_count(1)
    def tab(page, hash):
        visible(page, f'[data-internal-workspace=bookkeeping] nav a[href="#{hash}"]').click()
        expect(page.locator('[data-cash-heading]')).to_be_focused()  # It takes focus a frame later, so typing sooner can lose a key.
    def still(page, sheet):
        page.locator('[data-still-open]').click(); page.locator(f'[data-still-open-item={sheet}]').click(); expect(page.locator('[data-still-open-item]')).to_have_count(0)
    def card(page, sheet): tab(page, 'cash-out'); page.locator(f'[data-sheet-card={sheet}]').click()
    def add(page, field, key): page.locator(f'#{field}').set_input_files({'name': key + ('.csv' if key == 'hours' else '.xlsx'), 'mimeType': 'application/octet-stream', 'buffer': base64.b64decode(FILES[key])})
    def drafts(page): return [json.loads(raw) for raw in page.evaluate("Object.entries(localStorage).filter(([k])=>k.startsWith('cr-internal-draft:')).map(([,v])=>v)") if raw.startswith('{"')]
    def shot(page, name):
        if args.artifacts: Path(args.artifacts).mkdir(parents=True, exist_ok=True); page.screenshot(path=f'{args.artifacts}/{name}.png', full_page=True)
    def accept(page):
        expect(page.locator('dialog[open]').last).to_be_visible(); page.locator('dialog[open]').last.get_by_role('button').last.click()
    panel = lambda page, sheet: page.locator(f'[data-cash-panel={sheet}]')
    def at(page, step): expect(visible(page, '[data-sheet-step]')).to_have_attribute('data-sheet-step', step)
    flat = lambda locator: re.sub(r'\s+', ' ', locator.inner_text())
    button = lambda page, name: page.get_by_role('button', name=name, exact=True).filter(visible=True)

    # Cards open first, without a code. Only cash count and the comparison ask for it.
    context, page, state = workspace('#cash-out')
    expect(page.locator('[data-sheet-card]')).to_have_count(4); expect(visible(page, 'input[type=password]')).to_have_count(0)
    page.wait_for_function("[...document.querySelectorAll('[data-cash-library=sheets] img')].every(i => i.complete && i.naturalWidth > 100)")
    for sheet, locked in (('sales', 0), ('hours', 0), ('comparison', 1), ('cash-out', 1)):
        page.locator(f'[data-sheet-card={sheet}]').click(); expect(page.get_by_role('dialog')).to_be_visible()
        expect(visible(page, 'input[type=password]')).to_have_count(locked); page.keyboard.press('Escape'); expect(page.get_by_role('dialog')).to_have_count(0)
    page.locator('[data-sheet-card=cash-out]').click(); unlock(page)
    page.locator('#sheet-name').fill('   '); page.locator('#sheet-store').select_option('CR2'); page.get_by_role('dialog').locator('button[type=submit]').click()
    expect(page.get_by_role('dialog')).to_be_visible(); assert drafts(page) == []
    begin(page, start=COUNT); expect(panel(page, 'cash-out')).to_be_visible(); at(page, 'fill')
    saved = drafts(page)[0]
    assert saved['context'] == {'task': 'cash-out', 'storeId': 'CR2', 'businessDate': COUNT} and saved['preparer'] == 'Maria Test', saved['context']
    note('cards first, code only where it was already needed, one box straight into the sheet')

    # Arrows move both boxes together. Blank and zero stay different, invalid entries can't be stepped over, and the keypad is gone.
    expect(page.get_by_text('Count keypad')).to_have_count(0)
    arrow = lambda box, way: page.locator(f'#{box} ~ [data-step={way}]')
    values = lambda d: (page.locator(f'#am-0-{d}').input_value(), page.locator(f'#am-0-{d}-amount').input_value())
    for box in ('am-0-2000', 'am-0-2000-amount'):
        expect(arrow(box, 'down')).to_be_disabled(); assert values(2000) == ('', '')
        arrow(box, 'up').click(); arrow(box, 'up').click(); assert values(2000) == ('2', '40.00'), values(2000)
        arrow(box, 'down').click(); arrow(box, 'down').click(); assert values(2000) == ('0', '0.00'), values(2000)
        expect(arrow(box, 'down')).to_be_disabled(); page.locator('#am-0-2000').fill('')
    page.locator('#am-0-25-amount').press('ArrowUp'); page.locator('#am-0-25').press('ArrowUp'); assert values(25) == ('2', '0.50'), values(25)
    page.locator('#am-0-25').press('ArrowDown'); assert values(25) == ('1', '0.25'); page.locator('#am-0-25').press('Tab'); expect(page.locator('#am-0-25-amount')).to_be_focused()
    page.locator('#am-0-500-amount').fill('7'); expect(arrow('am-0-500-amount', 'up')).to_be_disabled(); page.locator('#am-0-500-amount').press('ArrowUp'); assert values(500) == ('', '7')
    for _ in range(12): arrow('am-0-100', 'up').click(delay=0)
    assert values(100) == ('12', '12.00') and drafts(page)[0]['payload']['am'][0]['counts'][5] == 12, 'Fast clicks must all be saved'
    expect(page.get_by_role('button', name='Add one $20.00', exact=True)).to_have_count(2); expect(page.get_by_role('button', name='Subtract $20.00', exact=True)).to_have_count(2)
    for d in (2000, 25, 500, 100): page.locator(f'#am-0-{d}').fill('')
    page.locator('#am-0-500-amount').fill('')
    tint = lambda shift: page.locator(f'[data-shift={shift}] [data-cashier-card]').first.evaluate('e => getComputedStyle(e).backgroundColor')
    assert (tint('am'), tint('pm')) == ('rgb(255, 244, 214)', 'rgb(223, 232, 247)'), (tint('am'), tint('pm'))
    note('arrows, Up and Down keys, fast clicks, no keypad, and gold and blue shifts')

    # Invalid counts stop before review. Review has no inputs and sends nothing; Save day sends exactly these figures.
    page.locator('#am-0-10000').fill('3x'); page.locator('#cashout-review').click(); expect(page.locator('#am-0-10000')).to_be_focused(); at(page, 'fill')
    page.locator('#am-0-name').fill('Ana'); page.locator('#am-0-10000').fill('3'); page.locator('#am-0-toast').fill('199.75')
    page.locator('#pm-0-2000-amount').fill('100'); page.locator('#pm-0-25').fill('0'); page.locator('#pm-0-toast').fill('0')
    sign = lambda row: page.locator('#cashout-editor tr').filter(has_text=row).locator('[data-sign]')
    expect(sign('Over / short')).to_have_attribute('data-sign', 'over'); expect(sign('Over / short')).to_have_text('+$0.25')
    assert sign('Over / short').evaluate('e => getComputedStyle(e).color') == 'rgb(20, 96, 44)'
    page.locator('#am-0-toast').fill('205'); expect(sign('Over / short')).to_have_attribute('data-sign', 'under'); expect(sign('Over / short')).to_have_text('-$5.00')
    assert sign('Over / short').evaluate('e => getComputedStyle(e).color') == 'rgb(159, 7, 18)'
    page.locator('#am-0-toast').fill('200'); expect(sign('Over / short')).to_have_count(0)  # Exactly even has no color.
    page.locator('#am-0-toast').fill('199.75')
    page.locator('#z-report').fill('200'); page.locator('#extra-money').fill('1.50')
    page.locator('#am-add-cashier').click(); expect(page.locator('#am-1-name')).to_be_focused(); page.locator('#am-1-10000').fill('1')
    page.locator('#cashout-review').click(); at(page, 'review'); assert not state['puts']
    assert page.locator('#cashout-editor').locator('input,select,textarea').count() == 0
    sheet = flat(page.locator('#cashout-editor'))
    for text in ('DAILY CASH COUNT', 'DAILY CASH DIFFERENCE', COUNT_PAPER, 'Maria Test', '$201.50', '+$1.50'): assert text in sheet, (text, sheet)
    assert (page.locator('#pm-0-25').inner_text(), page.locator('#pm-0-10').inner_text()) == ('0', '—'), 'Blank and zero must stay different'
    shot(page, 'count-review')
    page.emulate_media(media='print')
    expect(page.locator('#cashout-editor article')).to_be_visible(); expect(visible(page, '[data-sheet-step]')).to_have_count(0); expect(page.locator('#cashout-save')).to_be_hidden()
    page.emulate_media(media='screen')
    button(page, 'Edit sheet').click(); expect(page.locator('#am-0-10000')).to_have_value('3'); page.locator('#cashout-review').click()
    page.locator('#cashout-save').dblclick(); expect(visible(page, '[data-sheet-done]')).to_be_visible()
    assert len(state['puts']) == 1, state['puts']
    sent = state['puts'][0]
    assert [c['counts'][0] for c in sent['sheet']['am']] == [3, 1] and sent['sheet']['pm'][0]['counts'][2] == 5 and sent['sheet']['extraMoney'] == '1.50'
    assert all(set(c) == {'name', 'counts', 'toast'} for c in sent['sheet']['am'] + sent['sheet']['pm']), 'Device-only details were sent'
    assert sent['totals'] == {'amDeposit': 20000, 'pmDeposit': 0, 'amOverShort': None, 'pmOverShort': 0, 'deposit': 20150, 'overShort': None, 'zOverShort': 150}, sent['totals']
    visible(page, '[data-sheet-done]').click()
    row = page.locator('[data-cash-row]')
    expect(row).to_have_count(1); expect(row).to_contain_text('Turn-in $201.50')
    expect(page.locator('[data-cash-copies]')).to_contain_text('(1)'); assert len(drafts(page)) == 1
    row.get_by_role('button', name=re.compile('^Open ')).click()
    expect(page.locator('[data-saved-cash-detail]')).to_contain_text('$201.50'); assert page.locator('[data-saved-cash-detail] input').count() == 0
    button(page, 'Edit a copy').click(); page.locator('#cash-copy-preparer').fill('Copy Person'); page.get_by_role('dialog').locator('button[type=submit]').click()
    page.wait_for_timeout(200); accept(page); expect(panel(page, 'cash-out')).to_be_visible(); expect(page.locator('#am-0-10000')).to_have_value('3'); assert len(state['puts']) == 1
    assert {d['preparer'] for d in drafts(page)} == {'Maria Test', 'Copy Person'}
    note('validation, read-only review, blank and zero kept apart, exact figures saved once, saved day and edit a copy')

    # An open count survives looking around. A new one asks first, and neither device copy is lost.
    page.locator('#am-0-10000').fill('9')
    expect(page.locator('[data-still-open]')).to_have_count(0)
    tab(page, 'saved'); expect(page.locator('[data-still-open]')).to_have_text('Still open (1)'); expect(page.locator('[data-still-open-item]')).to_have_count(0)
    page.locator('[data-still-open]').click(); expect(page.locator('[data-still-open-item=cash-out]')).to_contain_text('CR2 · ' + COUNT)
    item, title = page.locator('[data-still-open-item=cash-out]'), page.locator('[data-still-open-item=cash-out] > span > span').first
    weight = lambda: title.evaluate('e => Number(getComputedStyle(e).fontWeight)')
    page.mouse.move(0, 0); page.locator('dialog[open] button').last.focus(); assert weight() < 700; item.hover(); assert weight() == 700
    assert item.evaluate("e => getComputedStyle(e).color") != 'rgb(255, 255, 255)'  # Dialog buttons are red; these aren't.
    page.keyboard.press('Escape'); expect(item).to_have_count(0); still(page, 'cash-out'); expect(page.locator('#am-0-10000')).to_have_value('9')
    card(page, 'cash-out'); expect(page.locator('dialog[open]').last).to_contain_text(f'You already have a cash count at CR2 · {COUNT}. If you continue, it stays in Drafts & saved.')
    page.locator('dialog[open]').last.get_by_role('button').first.click(); expect(page.locator('#sheet-name')).to_have_count(0)
    card(page, 'cash-out'); accept(page); begin(page, 'Second Person', 'CR3', start=NEXT)
    expect(page.locator('#am-0-10000')).to_have_value(''); assert len(drafts(page)) == 3
    assert next(d for d in drafts(page) if d['preparer'] == 'Copy Person')['payload']['am'][0]['counts'][0] == 9
    page.locator('[data-cash-bar]').get_by_role('button', name='Choose another draft', exact=True).click()
    page.wait_for_timeout(200)
    if page.locator('dialog[open]').count(): accept(page)
    expect(page.locator('[data-cash-status=draft]')).to_have_attribute('aria-pressed', 'true'); expect(row).to_have_count(2)
    page.locator('#cash-list-search').fill('copy person cr2'); expect(row).to_have_count(1)
    row.get_by_role('button', name='Resume as a copy', exact=True).click(); page.locator('#sheet-resume-name').fill('Resumed'); page.get_by_role('dialog').locator('button[type=submit]').click()
    expect(page.locator('#am-0-10000')).to_have_value('9'); assert len(drafts(page)) == 4
    note('an open count survives browsing; replacing it asks first; drafts resume as separate copies')

    # Storage failure keeps the count open and visible. Locking saves it first, then closes it.
    page.evaluate("() => { window.realSet = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new DOMException('full', 'QuotaExceededError') } }")
    page.locator('#am-0-10000').fill('8'); expect(visible(page, '#panel-cash-out [role=alert]').first).to_contain_text('Draft storage is unavailable')
    page.locator('[data-shell-lock]').click(); page.wait_for_timeout(200)
    if page.locator('dialog[open]').count(): accept(page)
    expect(page.locator('#am-0-10000')).to_have_value('8'); expect(page.locator('[data-shell-lock]')).to_be_enabled()
    page.evaluate('() => { Storage.prototype.setItem = window.realSet }')
    if button(page, 'Close').count(): button(page, 'Close').click()
    page.locator('#am-0-10000').fill('7'); page.locator('[data-shell-lock]').click(); expect(page.locator('[data-shell-lock]')).to_be_disabled()
    expect(page.locator('[data-cash-library=sheets]')).to_be_visible(); expect(page.locator('#cashout-editor')).to_have_count(0); expect(row).to_have_count(0)
    assert next(d for d in drafts(page) if d['preparer'] == 'Resumed')['payload']['am'][0]['counts'][0] == 7
    assert TOKEN not in page.evaluate('JSON.stringify({...localStorage, ...sessionStorage})')
    # An expired code hides the count but keeps it open.
    tab(page, 'saved'); unlock(page); page.locator('[data-cash-status=all]').click()
    page.locator('#cash-list-search').fill('resumed'); row.get_by_role('button', name='Resume as a copy', exact=True).click(); page.get_by_role('dialog').locator('button[type=submit]').click()
    page.locator('#am-0-10000').fill('6'); page.locator('#cashout-review').click(); state['auth'] = False; page.locator('#cashout-save').click()
    expect(visible(page, 'input[type=password]')).to_have_count(1); expect(page.locator('#cashout-editor')).to_be_hidden()
    state['auth'] = True; unlock(page); expect(page.locator('#cashout-editor')).to_be_visible(); expect(page.locator('#am-0-10000')).to_have_text('6'); assert len(state['puts']) == 1
    context.close()
    note('failed device saves show a warning and block locking; locking saves first; an expired code keeps the count')

    # Damaged drafts and a failed list stay visible. An older draft with no store or date can still be assigned.
    context, page, state = workspace('#saved'); state['history'] = False
    page.evaluate('''() => { localStorage.setItem('cr-cash-out', JSON.stringify({am: [{name: 'Older', counts: [2,0,0,0,0,0,0,0,0,0,0], toast: ''}], pm: [], zReport: ''}))
      localStorage.setItem('cr-internal-draft:' + encodeURIComponent(JSON.stringify(['cash-out','CR2','2026-10-01',null,null,null,null,null])) + ':bad', '{broken') }''')
    unlock(page); expect(page.locator('[data-cash-library=saved] [role=alert]')).to_contain_text('Could not load saved cash days')
    assert 'Showing' not in page.locator('[data-cash-library=saved] [role=status]').first.inner_text()
    page.locator('[data-cash-recovery] > summary').click()
    with page.expect_download() as download: page.locator('[data-cash-recovery]').get_by_role('button').click()
    assert Path(download.value.path()).read_text() == '{broken'
    button(page, 'Choose its store and date').click()
    visible(page, '#cashout-store').select_option('CR2'); visible(page, '#cashout-date').fill(DAY); visible(page, '#draft-preparer').fill('Assigned')
    button(page, 'Use older draft for selected store/date').click(); accept(page)
    expect(page.locator('#am-0-10000')).to_have_value('2'); assert page.evaluate("localStorage.getItem('cr-cash-out')") is not None
    context.close()
    note('damaged drafts, a failed list and an older unassigned draft stay recoverable')

    # The store and date can be changed on an open count. Nothing moves until a choice is made.
    context, page, state = workspace('#cash-out')
    card(page, 'cash-out'); unlock(page); begin(page, start=COUNT)
    held, paper_next = lambda: {(d['context']['storeId'], d['context']['businessDate']): d for d in drafts(page)}, f'{NEXT[5:7]}/{NEXT[8:]}/{NEXT[:4]}'
    page.locator('#cash-store').select_option('CR3'); assert set(held()) == {('CR2', COUNT)}; expect(page.locator('[data-move=blank]')).to_have_count(0)
    page.locator('#cash-move').click(); expect(page.locator('[data-cash-bar]')).to_contain_text(COUNT); assert set(held()) == {('CR3', COUNT)}, set(held())
    page.locator('#am-0-10000').fill('3'); page.locator('#am-0-2000').fill('0'); page.locator('#am-0-toast').fill('100')
    page.locator('#cash-date').fill(NEXT); assert set(held()) == {('CR3', COUNT)}
    expect(page.locator('#cash-move-note')).to_contain_text(f'still for CR3 · {COUNT_PAPER}'); expect(page.locator('[data-toast-fill]')).to_be_disabled(); expect(button(page, 'Print')).to_be_disabled()
    button(page, 'Review sheet').click(); at(page, 'fill'); expect(page.locator('#cash-move')).to_be_focused()
    page.locator('#cash-date').fill(''); expect(page.locator('#cash-move')).to_have_count(0); button(page, 'Review sheet').click(); at(page, 'fill'); expect(page.locator('#cash-date')).to_be_focused()
    page.locator('[data-move=cancel]').click(); expect(page.locator('#cash-date')).to_have_value(COUNT); expect(page.locator('[data-cash-move]')).to_have_count(0)
    # A move the device can't save leaves everything where it was.
    page.evaluate("window.__set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.includes('%s')) throw new Error('full'); return window.__set.call(this, k, v) }; 0" % NEXT)
    page.locator('#cash-date').fill(NEXT); shot(page, 'move'); page.locator('#cash-move').click()
    expect(page.locator('[data-cash-bar]')).to_contain_text(COUNT); assert set(held()) == {('CR3', COUNT)} and held()[('CR3', COUNT)]['payload']['am'][0]['counts'][0] == 3
    page.evaluate("Storage.prototype.setItem = window.__set; 0")
    page.locator('#cash-move').click(); expect(page.locator('[data-cash-moved]')).to_contain_text(f'Moved from CR3 · {COUNT_PAPER}'); expect(page.locator('[data-cash-moved]')).to_contain_text('Toast amounts still come from')
    moved = held(); assert set(moved) == {('CR3', NEXT)}, set(moved)
    inputs = moved[('CR3', NEXT)]['payload']['am'][0]['countInputs']; assert inputs[0] == '3' and inputs.count('0') == 1 and '' in inputs, inputs
    expect(page.locator('#am-0-10000')).to_have_value('3'); expect(page.locator('#am-0-2000')).to_have_value('0'); expect(page.locator('#am-0-toast')).to_have_value('100')
    expect(page.locator('[data-cash-bar]')).to_contain_text(NEXT); expect(page.locator('header').first).to_contain_text(NEXT)
    tab(page, 'saved'); page.locator('[data-still-open]').click(); expect(page.locator('[data-still-open-item=cash-out]')).to_contain_text('CR3 · ' + NEXT); page.keyboard.press('Escape'); still(page, 'cash-out')
    # Looking at another day leaves the count alone.
    page.locator('#cash-store').select_option('CR2'); page.locator('[data-move=find]').click()
    expect(page.locator('#cash-list-store')).to_have_value('CR2'); expect(page.locator('#cash-list-from')).to_have_value(NEXT); still(page, 'cash-out'); expect(page.locator('#cash-store')).to_have_value('CR3')
    # A blank count for another day keeps this one as a draft.
    page.locator('#cash-store').select_option('CR2'); page.locator('[data-move=blank]').click(); expect(page.locator('[data-cash-moved]')).to_contain_text('new blank count')
    expect(page.locator('#am-0-10000')).to_have_value(''); assert set(held()) == {('CR3', NEXT), ('CR2', NEXT)} and held()[('CR3', NEXT)]['payload']['am'][0]['counts'][0] == 3
    # A count that was saved keeps its own copy and its saved day; the move is a new copy saved under its own day.
    page.locator('#am-0-10000').fill('5'); button(page, 'Review sheet').click(); at(page, 'review'); expect(page.locator('#cash-store, #cash-date')).to_have_count(0)
    page.locator('#cashout-save').click()
    expect(visible(page, '[data-sheet-done]')).to_be_visible(); assert list(state['days']) == [('CR2', NEXT)]
    KEPT_DAY = json.loads(json.dumps(state['days'][('CR2', NEXT)]))
    button(page, 'Edit sheet').click(); page.locator('#cash-date').fill(COUNT); page.locator('#cash-move').click()
    expect(page.locator('#am-0-10000')).to_have_value('5'); assert set(held()) == {('CR3', NEXT), ('CR2', NEXT), ('CR2', COUNT)} and list(state['days']) == [('CR2', NEXT)] and len(state['puts']) == 1
    context.close()
    note('changing the store or date: nothing moves early, figures kept, failed saves safe, saved days untouched, titles updated')

    # Sales: a report link opens its start box; figures follow the files; every edit needs a new review and save.
    context, page, state = workspace('#sales')
    expect(page.get_by_role('dialog', name='Daily sales report')).to_be_visible(); begin(page, 'Ana María López', 'CR3', start=DAY)
    assert (page.locator('#sc-first').input_value(), page.locator('#sc-last').input_value(), page.locator('#sc-date').input_value()) == ('Ana', 'María López', DAY)
    assert 'CHINA ROSE #3' in page.locator('#sc-location').input_value()
    for slot in ('general', 'lunch', 'dinner'): add(page, f'sc-file-{slot}', 'context-' + slot)
    expect(page.locator('#sc-prepare')).to_be_enabled(timeout=15000)
    page.locator('#sc-amDeposit').fill('abc'); page.locator('#sc-prepare').click(); expect(page.locator('#sc-amDeposit')).to_be_focused(); at(page, 'fill')
    page.locator('#sc-amDeposit').fill('200.10'); page.locator('#sc-pmDeposit').fill('34.56'); page.locator('#sc-amOverShort').fill('0.25'); page.locator('#sc-pmOverShort').fill('-5')
    page.locator('#sc-prepare').click(); expect(page.locator('[data-sales-page]')).to_be_visible(); at(page, 'review')
    article = lambda: panel(page, 'sales').locator('article').filter(visible=True)
    paper = flat(article())
    for text in ('TOTAL DEPOSIT $234.66', 'VISA $1000.00', 'FOOD $500.00 $600.00 $1100.00', 'Delta +$0.10', 'OVER (SHORT) +$0.25 -$5.00 -$4.75', 'GROSS SALES $1234.56'): assert text in paper, (text, paper)
    # These files have a check that can't be made, so the checks must already be open.
    expect(page.locator('[data-sales-checks]')).to_have_attribute('open', ''); expect(page.locator('#sc-accept')).to_be_disabled()
    page.locator('#sales-reviewed').check(); page.locator('#sc-accept').click(); expect(page.locator('#sc-download')).to_be_visible(timeout=20000); at(page, 'ready')
    expect(visible(page, '[data-history=save]')).to_be_disabled()  # Saving to the server needs the manager code.
    with page.expect_download() as download: page.locator('#sc-download').click()
    assert download.value.suggested_filename == '26-1020_CR3_Daily_Sales_Report.xlsx', download.value.suggested_filename
    button(page, 'Back to Review').click(); button(page, 'Edit sheet').click()
    page.locator('#sc-amDeposit').fill('201.10'); page.locator('#sc-prepare').click()
    expect(page.locator('#sales-reviewed')).not_to_be_checked(); expect(page.locator('#sc-accept')).to_be_disabled(); expect(article()).to_contain_text('$235.66')
    tab(page, 'saved'); unlock(page); still(page, 'sales')
    page.locator('#sales-reviewed').check(); page.locator('#sc-accept').click(); visible(page, '[data-history=save]').click(timeout=20000); expect(visible(page, '[data-sheet-done]')).to_be_visible()
    assert len(state['posts']) == 1 and state['posts'][0]['mutation']['data']['snapshot']['review']['form']['amDeposit'] == '201.1'
    visible(page, '[data-sheet-done]').click(); expect(page.locator('[data-cash-row=sales]')).to_contain_text('Ana María López'); expect(page.locator('dialog[open]')).to_have_count(0)
    page.locator('[data-cash-row=sales]').get_by_role('button', name=re.compile('^Open ')).click(); accept(page)
    expect(page.locator('[data-sales-page]')).to_be_visible(); at(page, 'review'); expect(page.locator('#sales-reviewed')).not_to_be_checked()
    expect(page.get_by_role('dialog')).to_have_count(0)
    button(page, 'Close sheet').click(); page.locator('dialog[open]').get_by_role('button').first.click(); expect(page.locator('[data-sales-page]')).to_be_visible()
    button(page, 'Close sheet').click(); accept(page); expect(page.locator('[data-cash-library=sheets]')).to_be_visible()
    note('sales figures, file checks, required review, no stale save, reopening and closing')

    # Over is green and under is red while filling in sales too; zero, blank and invalid entries stay plain.
    card(page, 'sales'); begin(page, 'Color Check', 'CR3', start=DAY)
    def color(value):
        page.locator('#sc-amOverShort').fill(value); page.locator('#sc-first').focus()
        return page.locator('#sc-amOverShort').evaluate("e => getComputedStyle(e).color")
    assert [color(v) for v in ('4.50', '-5', '0', '', 'abc')] == ['rgb(20, 96, 44)', 'rgb(159, 7, 18)'] + ['rgb(17, 17, 17)'] * 3
    card(page, 'sales'); expect(page.locator('dialog[open]').last).to_contain_text(f'You already have a daily sales report at CR3 · {DAY}.')
    page.locator('dialog[open]').last.get_by_role('button').first.click(); still(page, 'sales')
    # Amounts filled from one day's cash count never stay on another day's report; typed amounts do.
    cash = lambda: [page.locator(f'#sc-{f}').input_value() for f in ('amDeposit', 'pmDeposit', 'amOverShort', 'pmOverShort')]
    state['days'][('CR3', DAY)] = {**KEPT_DAY, 'store': 'CR3', 'date': DAY}
    other = {**KEPT_DAY, 'store': 'CR3', 'date': '2026-10-21', 'totals': {**KEPT_DAY['totals']}}
    page.locator('#sc-date').fill(DAY); button(page, 'Fill from cash-out').click(); expect(page.locator('#sc-status')).to_contain_text('Filled from the cash-out for ' + DAY)
    first = cash(); assert first[0] and first[1], first
    page.locator('#sc-date').fill('2026-10-22'); assert cash() == [''] * 4; expect(page.locator('#sc-status')).to_contain_text('so they were cleared')
    expect(page.locator('#sc-status')).to_contain_text('No cash-out saved for 2026-10-22'); assert cash() == [''] * 4
    page.locator('#sc-date').fill(DAY); button(page, 'Fill from cash-out').click(); expect(page.locator('#sc-amDeposit')).to_have_value(first[0])
    state['days'][('CR3', '2026-10-21')] = other
    page.locator('#sc-date').fill('2026-10-21'); expect(page.locator('#sc-status')).to_contain_text('Filled from the cash-out for 2026-10-21'); assert cash() == first
    expect(page.locator('[data-shell-ready]').locator('header').first).to_contain_text('2026-10-21')
    page.locator('#sc-amDeposit').fill('77'); page.locator('#sc-date').fill(DAY); page.wait_for_timeout(1000); assert cash() == ['77', '', '', ''], cash()
    page.locator('#sc-date').fill('2026-10-22'); page.wait_for_timeout(1000); assert cash() == ['77', '', '', '']
    # A sheet has no saved-report search, and only its last step offers Save.
    expect(page.locator('[data-history=load], [data-history-more]')).to_have_count(0); expect(visible(page, '[data-history=save]')).to_have_count(0)
    expect(visible(page, '[data-report-finder]')).to_have_count(0)
    button(page, 'Close sheet').click(); accept(page)
    note('sales over and under colors, and no saved-report search on a sheet')

    # Saved reports are found from Drafts & saved, by exact store and dates, and join the same list.
    page.reload(wait_until='networkidle'); tab(page, 'saved'); unlock(page)
    expect(page.locator('[data-cash-row=sales]')).to_have_count(0); page.locator('[data-report-finder] > summary').click()
    find, status = page.locator('[data-report-find]'), page.locator('[data-report-status]')
    def ask(kind, store, start, end=None):
        page.locator('#report-find-kind').select_option(kind); page.locator('#report-find-store').select_option(store); page.locator('#report-find-start').fill(start)
        if end: page.locator('#report-find-end').fill(end)
    state['lookups'].clear(); page.locator('#report-find-store').select_option(''); find.click(); assert not state['lookups']
    ask('sales', 'CR3', DAY); state['lookup'] = 'down'; find.click(); expect(status).to_have_attribute('role', 'alert'); expect(status).not_to_be_empty()
    state['lookup'] = 'off'; find.click(); expect(status).to_have_attribute('role', 'alert'); assert page.locator('#report-find-start').input_value() == DAY
    state['lookup'] = 'ok'; page.locator('#cash-list-search').fill('nothing matches this'); find.click(); expect(status).to_contain_text('Found: 1')
    expect(page.locator('[data-cash-row=sales]')).to_have_count(1); expect(page.locator('#cash-list-search')).to_have_value(''); expect(page.locator('#cash-list-from')).to_have_value(DAY)
    assert state['lookups'][-1] == {'store': 'CR3', 'kind': 'sales', 'start': DAY, 'end': DAY}, state['lookups'][-1]
    find.click(); expect(status).to_contain_text('Found: 1'); expect(page.locator('[data-cash-row=sales]')).to_have_count(1)
    assert page.locator('[data-cash-row=sales] a').get_attribute('href').endswith(f'/internal/import-history?store=CR3&kind=sales&start={DAY}&end={DAY}')
    ask('sales', 'CR2', DAY); find.click(); expect(status).to_contain_text('No saved report has that store'); expect(page.locator('[data-cash-row=sales]')).to_have_count(1)
    # An answer to an earlier question is dropped.
    state['lookup'] = 'hold'; ask('hours', 'CR3', '2026-10-01', '2026-10-31'); find.click(); page.wait_for_timeout(200); page.locator('#report-find-store').select_option('CR2')
    state['held'].pop().fulfill(status=200, json={'records': COMPARISON['CR3']['imports'], 'nextCursor': None}, headers=CORS); page.wait_for_timeout(300)
    expect(page.locator('[data-cash-row=hours]')).to_have_count(0); expect(status).to_be_empty()
    state['lookup'] = 'ok'; page.locator('#report-find-end').fill('2026-09-01'); expect(page.locator('#report-find-error')).to_be_visible()
    page.locator('#report-find-end').fill('2026-10-31'); find.click(); expect(page.locator('[data-cash-row=hours]')).to_have_count(1); shot(page, 'report-finder')
    page.locator('[data-cash-row=hours]').get_by_role('button', name=re.compile('^Open ')).click(); accept(page); expect(page.locator('[data-hours-page]')).to_be_visible(); at(page, 'review')
    button(page, 'Close sheet').click(); accept(page)
    # Locking clears what was found. An expired code asks again instead of showing old results.
    tab(page, 'saved'); page.locator('[data-shell-lock]').click(); expect(page.locator('[data-cash-row]')).to_have_count(0)
    if not visible(page, 'input[type=password]').count(): tab(page, 'saved')
    unlock(page); button(page, 'Clear filters').click() if button(page, 'Clear filters').count() else None
    expect(page.locator('[data-cash-row=hours]')).to_have_count(0)
    page.locator('[data-report-finder] > summary').click(); ask('sales', 'CR3', DAY); state['auth'] = False; find.click(); expect(visible(page, 'input[type=password]')).to_have_count(1)
    state['auth'] = True
    note('saved reports found by exact dates, joined to the list, failures shown, late answers dropped and results cleared on lock')

    # Hours: reversed dates are refused, skipped rows show, and totals come from the file.
    card(page, 'hours'); page.locator('#sheet-start').fill('2026-10-31'); page.locator('#sheet-end').fill('2026-10-01'); expect(page.locator('#sheet-end-error')).to_be_visible()
    begin(page, 'Maria Test', 'CR3', start='2026-10-21', end='2026-10-31'); add(page, 'hc-file', 'hours'); expect(page.locator('#hc-prepare')).to_be_enabled(); page.locator('#hc-prepare').click()
    expect(page.locator('[data-hours-employee]')).to_have_count(2)
    assert 'Total 2 14.5 0.5 15' in flat(panel(page, 'hours').locator('article').filter(visible=True))
    expect(page.locator('[data-hours-checks]')).to_have_attribute('open', ''); expect(page.locator('#hc-accept')).to_be_disabled()
    page.locator('#hours-reviewed').check(); page.locator('#hc-accept').click(); expect(page.locator('#hc-download')).to_be_visible(timeout=20000)
    with page.expect_download() as download: page.locator('#hc-download').click()
    assert download.value.suggested_filename == 'CR3_26_1021-26_1031_EMPLOYEE_HOUR_LOG_SUMMARY.xlsx', download.value.suggested_filename
    note('hours dates, skipped rows, totals and workbook')

    # Comparison: loads itself, shows hours first, keeps every note, and refuses dates it hasn't loaded.
    card(page, 'comparison'); unlock(page); begin(page, 'Maria Test', 'both', start='2026-10-01', end='2026-10-31')
    expect(page.locator('[data-comparison-found] li')).to_have_count(2); page.locator('#comparison-run').click(); at(page, 'ready')
    expect(page.locator('[data-comparison-store]')).to_have_count(2); expect(panel(page, 'comparison')).to_contain_text('Scheduled hours are estimates')
    notes = page.locator('[data-comparison-notes]'); expect(notes).to_have_attribute('aria-expanded', 'false'); expect(page.locator('#comparison-notes')).to_be_hidden()
    expect(notes).to_contain_text(re.compile(r'notes to check: [1-9]')); notes.click()
    expect(page.locator('[data-comparison=combined]')).to_contain_text('48')
    page.locator('[data-comparison-edit]').click(); page.locator('#comparison-end').fill('2026-10-30'); expect(page.locator('#comparison-run')).to_be_disabled()
    context.close()
    note('the comparison loads by itself, leads with hours, keeps its notes and refuses stale dates')

    # Phones, Spanish and doubled text: no sideways page scroll, and no amount breaks across lines.
    WHOLE = r"""[...document.querySelectorAll('td[class*=number]')].filter(e => e.offsetParent && /\d/.test(e.textContent)).filter(e => {
      const text = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), lines = new Set()
      while (text.nextNode()) { const range = document.createRange(); range.selectNodeContents(text.currentNode); for (const box of range.getClientRects()) lines.add(Math.round(box.top)) }
      return lines.size > 1 }).map(e => e.textContent)"""
    for width, size in ((390, '100%'), (360, '100%'), (320, '100%'), (320, '200%')):
        context, page, state = workspace('#cash-out', width, touch=True)
        page.get_by_role('button', name='Español', exact=True).click(); page.evaluate('size => { document.documentElement.style.fontSize = size }', size)
        def fits(name):
            page.wait_for_timeout(200); shot(page, f'{name}-{width}')
            over = page.evaluate("width => document.documentElement.scrollWidth <= width ? [] : [...document.querySelectorAll('body *')].filter(e => e.getBoundingClientRect().right > width + 1 && !e.closest('[role=region]')).slice(0, 5).map(e => e.tagName + ' ' + e.className + ' ' + e.textContent.slice(0, 40))", width)
            assert page.evaluate('document.documentElement.scrollWidth') <= width, (name, width, over)
            assert not page.evaluate(WHOLE), (name, width, page.evaluate(WHOLE))
        fits('cards')
        page.locator('[data-sheet-card=cash-out]').click(); unlock(page); fits('dialog')
        begin(page, start=DAY); page.locator('#am-0-10000').fill('12345'); fits('count')
        if size == '100%':
            page.locator('#am-0-10000').fill('9'); page.locator('#am-0-2000 ~ [data-step=up]').tap(); page.locator('#am-0-2000-amount ~ [data-step=up]').tap()
            assert page.locator('#am-0-2000').input_value() == '2'
            cut = page.evaluate("[...document.querySelectorAll('#cashout-editor table input')].filter(e => e.scrollWidth > e.clientWidth + 1).map(e => e.id + '=' + e.value)"); assert not cut, (width, cut)
        arrows = page.evaluate("[...document.querySelectorAll('[data-step]')].map(e => e.getBoundingClientRect()).filter(r => r.width < 43.5 || r.height < 43.5).length"); assert not arrows, (width, size, arrows)
        small = page.evaluate("[...document.querySelectorAll('#cashout-editor table input')].map(e => e.getBoundingClientRect().height).filter(h => h < 43)"); assert not small, small
        page.locator('#cashout-review').click(); at(page, 'review'); fits('count-review')
        card(page, 'sales'); begin(page, store='CR3', start=DAY)
        for slot in ('general', 'lunch', 'dinner'): add(page, f'sc-file-{slot}', 'context-' + slot)
        expect(page.locator('#sc-prepare')).to_be_enabled(timeout=15000); fits('sales-fill'); page.locator('#sc-prepare').click(); expect(page.locator('[data-sales-page]')).to_be_visible(); fits('sales')
        card(page, 'hours'); begin(page, store='CR3', start='2026-10-01', end='2026-10-31'); add(page, 'hc-file', 'hours')
        expect(page.locator('#hc-prepare')).to_be_enabled(); page.locator('#hc-prepare').click(); expect(page.locator('[data-hours-page]')).to_be_visible(); fits('hours')
        card(page, 'comparison'); begin(page, store='both', start='2026-10-01', end='2026-10-31')
        expect(page.locator('#comparison-run')).to_be_enabled(); page.locator('#comparison-run').click(); at(page, 'ready'); fits('comparison')
        tab(page, 'saved'); fits('list')
        context.close()
    note('phones, Spanish and doubled text')

    assert not errors, errors
    assert not external, external
    browser.close()
print('PASS all cash sheet scenarios')
