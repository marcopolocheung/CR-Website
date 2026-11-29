"""Browser checks for the AI chat using synthetic API responses; never calls the AI or the live store.

Requires Python Playwright and Chromium. Build first, serve out/ on a loopback
address, then run: python scripts/test-schedule-assistant.py --url http://127.0.0.1:3010
"""

import argparse
import importlib.util
import json
import re
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('scheduler_fixtures', ROOT / 'scripts/test-scheduler-views.py')
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)
HEADERS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
           'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS'}
COVERED = {'from': '2026-11-01', 'to': '2026-11-26'}


class ChatStore(fixtures.FixtureStore):
    """Scheduler fixture plus a chat whose reply is chosen by each check: reply(body) -> (status, parts or error)."""

    def __init__(self, reply, people=None):
        super().__init__()
        self.reply, self.people, self.sent, self.held, self.hold = reply, people, [], [], False

    def answer(self, route, body):
        status, result = self.reply(body)
        route.fulfill(status=status, body=json.dumps({'parts': result} if status == 200 else {'error': result}),
                      content_type='application/json', headers=HEADERS)

    def route(self, route):
        request, path = route.request, urlparse(route.request.url).path
        if path == '/api/assistant/chat' and request.method == 'POST':
            assert request.headers.get('authorization') == 'Bearer fixture-password'
            body = request.post_data_json
            self.sent.append(body)
            return self.held.append((route, body)) if self.hold else self.answer(route, body)
        if path.startswith('/api/cashout/'):
            return route.fulfill(status=200, body=json.dumps({'days': []}), content_type='application/json', headers=HEADERS)
        if self.people and path in ('/api/employees', '/api/staff') and request.method == 'GET':
            people = [{
                'id': f'fixture-{name.lower()}', 'name': f'{name} Sample', 'roles': ['server'],
                'recurringAvailability': {day: [{'start': 540, 'end': 1380}] for day in fixtures.DAYS},
                'maxDaysPerWeek': 4, 'maxShiftsPerWeek': 4, 'allowDoubles': False,
                'active': True, 'incompatibleEmployeeIds': [], 'priority': 3,
            } for name in self.people]
            return route.fulfill(status=200, body=json.dumps({'employees': people, 'rev': 1, 'updatedAt': fixtures.UPDATED, 'canUndo': False}),
                                 content_type='application/json', headers=HEADERS)
        return super().route(route)


def day_of(body, day):
    return next(slot['date'] for slot in body['draft']['slots'] if slot['day'] == day)


def callout(body):
    return 200, [{'kind': 'schedule', 'reply': 'Sample Employee is off Friday.', 'operations': [
        {'type': 'callout', 'employeeId': 'fixture-employee', 'date': day_of(body, 'Friday')}]}]


def start(browser, url, reply, width=1440, people=None, build=True):
    context, page, store, errors = fixtures.open_scheduler(browser, url, 'CR3-diningroom', width=width, store=ChatStore(reply, people))
    if build:
        page.locator('#scheduler-panel-schedule').get_by_role('button', name='Build week', exact=True).click()
        expect(fixtures.filled_cells(page)).to_have_count(7)
    return context, page, store, errors


def open_chat(page):
    page.get_by_role('button', name=re.compile('^Open assistant')).click()
    chat = page.get_by_role('region', name='Assistant', exact=True)
    expect(chat.get_by_label('Message', exact=True)).to_be_focused()
    return chat


def say(chat, text):
    chat.get_by_label('Message', exact=True).fill(text)
    chat.get_by_label('Message', exact=True).press('Enter')


def replies(chat):
    return chat.locator('[data-chat-message="assistant"]')


def board(page):
    return page.evaluate("Object.fromEntries([...document.querySelectorAll('[data-planning-slot]')].map(e => [e.dataset.planningSlot, e.dataset.employeeId]))")


def color(locator):
    return locator.evaluate('e => getComputedStyle(e).backgroundColor')


def finish(context, errors):
    assert not errors, errors
    context.close()


def check_schedule(browser, url, artifacts):
    context, page, store, errors = start(browser, url, callout)
    # One chat replaces both AI boxes.
    expect(page.locator('[data-schedule-assistant]')).to_have_count(0)
    chat = open_chat(page)
    say(chat, 'Sample Employee is out Friday PM')
    reply = replies(chat).last
    expect(reply.get_by_role('listitem').first).to_contain_text('Sample Employee is off on')
    expect(reply).to_contain_text('CR3 Dining Room')
    sent = store.sent[0]
    assert sent['text'] == 'Sample Employee is out Friday PM' and sent['history'] == [] and len(sent['draft']['assignments']) == 7, sent
    assert 'recurringAvailability' not in json.dumps(sent), 'only names/roles leave the browser'
    # The same color as the schedule, in both people's messages. Days are bold and the shift is labelled.
    person = page.locator('[data-planning-slot] button', has_text='Sample Employee').first
    mine = chat.locator('[data-chat-message="manager"]')
    assert color(person) == color(mine.locator('[data-chat-name]')) == color(reply.locator('[data-chat-name]').first)
    expect(mine.locator('strong')).to_have_text('Friday')
    expect(mine.locator('[data-chat-shift="PM"]')).to_be_visible()
    # A label from your own message has no hours. One for a real shift does.
    expect(mine.get_by_role('button')).to_have_count(0)
    expect(reply).to_contain_text('Affected shifts')
    reply.get_by_role('button', name=re.compile('^AM, ')).hover()
    tip = page.get_by_role('tooltip')
    expect(tip).to_contain_text('Sample Employee')
    expect(tip).to_contain_text('10:00 AM - 04:00 PM')
    page.screenshot(path=str(artifacts / 'chat-suggestion-desktop.png'))
    page.keyboard.press('Escape')
    expect(tip).to_have_count(0)
    expect(chat).to_be_visible()
    before = board(page)
    reply.get_by_role('button', name='Apply to draft', exact=True).click()
    # Only one employee exists, so the Friday spot stays open after the refill attempt.
    expect(fixtures.filled_cells(page)).to_have_count(6)
    expect(page.get_by_text('AI suggestion applied to the draft', exact=False)).to_be_visible()
    expect(reply.get_by_role('button', name='Apply to draft', exact=True)).to_be_disabled()
    # Older messages keep the hours they were sent with.
    reply.get_by_role('button', name=re.compile('^AM, ')).hover()
    expect(tip).to_contain_text('10:00 AM - 04:00 PM')
    page.mouse.move(2, 2)
    page.locator('#scheduler-panel-schedule').get_by_role('button', name='Undo', exact=True).click()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    assert board(page) == before
    expect(reply.get_by_role('button', name='Apply to draft', exact=True)).to_be_disabled()
    # Follow-ups send the recent conversation, and never more than six messages.
    for n in range(4):
        say(chat, f'Follow-up {n}')
        expect(replies(chat)).to_have_count(n + 2)
    second, last = store.sent[1]['history'], store.sent[-1]['history']
    assert [m['from'] for m in second] == ['manager', 'assistant'] and second[0]['text'] == 'Sample Employee is out Friday PM', second
    assert 'Sample Employee is off on' in second[1]['text'] and 'applied' in second[1]['text'].lower(), second
    assert len(last) == 6 and last[-2]['text'] == 'Follow-up 2' and all(len(m['text']) <= 600 for m in last), last
    # Record as time-off only fills in the form.
    replies(chat).last.get_by_role('button', name='Record as time-off', exact=True).click()
    requests = page.locator('#scheduler-panel-requests')
    expect(requests).to_be_visible()
    expect(requests.get_by_label('Requested for')).to_have_value('fixture-employee')
    expect(requests.get_by_label('Starting date')).to_have_value(day_of(sent, 'Friday'))
    assert not store.writes, 'The chat must not save anything'
    finish(context, errors)

    # A step that can't be applied is flagged before the manager tries Apply.
    def bad_step(body):
        return 200, [{'kind': 'schedule', 'reply': 'Removed.', 'operations': [{'type': 'remove', 'slotId': body['draft']['assignments'][0]['slotId']}] * 2}]
    context, page, store, errors = start(browser, url, bad_step)
    chat = open_chat(page)
    say(chat, 'Remove Sample twice')
    expect(chat.get_by_role('alert')).to_contain_text("Step 2 can't be applied")
    expect(chat.get_by_role('button', name='Apply to draft', exact=True)).to_be_disabled()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    finish(context, errors)

    # A swap exchanges exactly two people, and Undo puts them both back.
    def swap(body):
        first = body['draft']['assignments'][0]
        other = next(a for a in body['draft']['assignments'] if a['employeeId'] != first['employeeId'])
        return 200, [{'kind': 'schedule', 'reply': 'Swap.', 'operations': [{'type': 'swap', 'slotId': first['slotId'], 'otherSlotId': other['slotId']}]}]
    context, page, store, errors = start(browser, url, swap, people=('Kevin', 'Luis'))
    before, chat = board(page), open_chat(page)
    say(chat, 'Swap Kevin and Luis')
    expect(replies(chat).last.get_by_role('listitem').first).to_contain_text('Swap')
    assert board(page) == before, 'a suggestion must not change the board'
    step = swap(store.sent[0])[1][0]['operations'][0]
    expected = {**before, step['slotId']: before[step['otherSlotId']], step['otherSlotId']: before[step['slotId']]}
    # Two people, two colors, each matching the schedule.
    shown = {}
    for name in ('Kevin Sample', 'Luis Sample'):
        shown[name] = color(chat.locator('[data-chat-name]', has_text=name).last)
        assert shown[name] == color(page.locator('[data-planning-slot] button', has_text=name).first)
    assert len(set(shown.values())) == 2
    chat.get_by_role('button', name='Apply to draft', exact=True).click()
    expect(page.get_by_text('AI suggestion applied to the draft', exact=False)).to_be_visible()
    assert board(page) == expected, (before, board(page))
    page.locator('#scheduler-panel-schedule').get_by_role('button', name='Undo', exact=True).click()
    page.wait_for_function("id => document.querySelector(`[data-planning-slot=\"${id[0]}\"]`)?.dataset.employeeId === id[1]", arg=[step['slotId'], before[step['slotId']]])
    assert board(page) == before
    finish(context, errors)

    # A draft changed after the suggestion can't be overwritten by it.
    context, page, store, errors = start(browser, url, callout)
    chat = open_chat(page)
    say(chat, 'Sample Employee is out Friday')
    apply = chat.get_by_role('button', name='Apply to draft', exact=True)
    expect(apply).to_be_enabled()
    page.locator('[data-planning-slot] button[aria-pressed]').first.click()
    expect(apply).to_be_disabled()
    expect(chat.get_by_role('alert')).to_contain_text('The draft changed after this suggestion.')
    finish(context, errors)

    # The app's question has nothing to apply. It follows the language on screen.
    def question(body):
        return 200, [{'kind': 'question', 'question': {'code': 'notWorking', 'employeeId': 'fixture-employee', 'date': day_of(body, 'Friday'), 'shift': 'PM'}}]
    context, page, store, errors = start(browser, url, question, build=False)
    chat = open_chat(page)
    say(chat, 'Take Sample off Friday dinner')
    expect(replies(chat).last).to_contain_text("Sample Employee isn't scheduled on")
    expect(replies(chat).last).to_contain_text('PM')
    expect(chat.get_by_role('button', name='Apply to draft', exact=True)).to_have_count(0)
    chat.get_by_role('button', name='Close chat', exact=True).click()
    page.get_by_role('button', name='Español', exact=True).click()
    page.get_by_role('button', name='Abrir asistente', exact=True).click()
    expect(page.get_by_text('no tiene turno el', exact=False)).to_be_visible()
    page.screenshot(path=str(artifacts / 'chat-question-es.png'))
    finish(context, errors)

    # Failures say what happened and keep the message for another try. An older Worker without the chat reads as not set up.
    for status, code, message in ((503, 'assistant_unconfigured', "The assistant isn't set up yet."), (404, 'not_found', "The assistant isn't set up yet."),
                                  (502, 'assistant_quota', 'reached its usage limit'), (502, 'assistant_busy', 'busy right now'), (429, 'rate_limited', 'too many times')):
        context, page, store, errors = start(browser, url, lambda body: (status, code), build=False)
        chat = open_chat(page)
        say(chat, 'anything')
        expect(chat.get_by_role('alert')).to_contain_text(message)
        expect(chat.get_by_label('Message', exact=True)).to_have_value('anything')
        finish(context, errors)


def check_lookups(browser, url, artifacts):
    def lookup(body):
        friday = [s['id'] for s in body['draft']['slots'] if s['day'] == 'Friday']
        if 'who' in body['text'].lower():
            return 200, [{'kind': 'shifts', 'date': day_of(body, 'Friday'), 'slotIds': friday}]
        if 'monday' in body['text'].lower():
            return 200, [{'kind': 'shifts', 'employeeId': 'fixture-employee', 'date': day_of(body, 'Monday'), 'slotIds': []}]
        return 200, [{'kind': 'shifts', 'employeeId': 'fixture-employee', 'slotIds': friday}]
    context, page, store, errors = start(browser, url, lookup)
    chat = open_chat(page)
    say(chat, "Who's working Friday?")
    reply = replies(chat).last
    expect(reply).to_contain_text('Sample Employee')
    expect(reply).to_contain_text('Morning coverage')
    reply.get_by_role('button', name=re.compile('^AM, ')).focus()
    expect(page.get_by_role('tooltip')).to_contain_text('10:00 AM - 04:00 PM')
    page.keyboard.press('Escape')
    say(chat, 'What time does Sample work?')
    expect(replies(chat)).to_have_count(2)
    expect(replies(chat).last).to_contain_text('10:00 AM - 04:00 PM')
    say(chat, 'What time does Sample work Monday?')
    expect(replies(chat).last).to_contain_text('No shifts')
    page.screenshot(path=str(artifacts / 'chat-lookup.png'))
    finish(context, errors)


def check_window(browser, url, artifacts):
    context, page, store, errors = start(browser, url, callout)
    chat, size = open_chat(page), page.viewport_size
    page.wait_for_timeout(250)
    box = chat.bounding_box()
    assert box['width'] * box['height'] <= size['width'] * size['height'] * .25 + 1, box
    # Drag or use the arrow keys for any size, up to the whole window.
    grip = chat.get_by_role('button', name=re.compile('^Resize chat'))

    def drag(dx, dy):
        g = grip.bounding_box()
        x, y = g['x'] + g['width'] / 2, g['y'] + g['height'] / 2
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + dy, steps=5)
        page.mouse.up()
    drag(-200, -100)
    bigger = chat.bounding_box()
    assert abs(bigger['width'] - box['width'] - 200) <= 1 and abs(bigger['height'] - box['height'] - 100) <= 1, (box, bigger)
    grip.focus()
    page.keyboard.press('ArrowRight')
    assert chat.bounding_box()['width'] < bigger['width']
    drag(-3000, -3000)
    full = chat.bounding_box()
    assert (full['width'], full['height']) == (size['width'], size['height']) and full['x'] >= 0 and full['y'] >= 0, full
    page.set_viewport_size({'width': 1000, 'height': 700})
    page.wait_for_timeout(100)
    small = chat.bounding_box()
    assert small['width'] <= 1000 and small['height'] <= 700 and small['x'] >= 0 and small['y'] >= 0, small
    page.set_viewport_size(size)
    page.wait_for_timeout(100)
    grip.dblclick()
    assert abs(chat.bounding_box()['width'] - box['width']) <= 1
    drag(-200, -100)
    # Closing and reopening keeps the same chat, place and unsent text.
    for n in range(5):
        say(chat, f'Message {n}')
        expect(replies(chat)).to_have_count(n + 1)
    log = chat.get_by_role('log')
    log.evaluate('e => { e.scrollTop = 120 }')
    chat.get_by_label('Message', exact=True).fill('not sent yet')
    said = chat.locator('[data-chat-message]').all_inner_texts()
    chat.get_by_role('button', name='Close chat', exact=True).click()
    expect(chat).to_have_count(0)
    expect(page.get_by_role('button', name='Open assistant', exact=True)).to_be_focused()
    open_chat(page)
    assert chat.locator('[data-chat-message]').all_inner_texts() == said
    assert abs(log.evaluate('e => e.scrollTop') - 120) <= 1
    expect(chat.get_by_label('Message', exact=True)).to_have_value('not sent yet')
    # Escape closes it too. Another tool keeps the same chat, but changes need their own station on screen.
    page.keyboard.press('Escape')
    expect(chat).to_have_count(0)
    page.locator('nav[aria-label="Internal navigation"] a[href$="/internal"]').click()
    expect(page.locator('[data-internal-workspace="dashboard"]')).to_be_visible()
    open_chat(page)
    expect(chat.locator('[data-chat-message]')).to_have_count(len(said))
    expect(replies(chat).last.get_by_role('button', name='Apply to draft', exact=True)).to_be_disabled()
    # Asking from another tool still uses the last open station's draft.
    say(chat, 'Asked from the dashboard')
    expect(replies(chat)).to_have_count(6)
    assert len(store.sent[-1]['draft']['assignments']) == 7
    replies(chat).last.get_by_role('button', name='Open CR3 Dining Room', exact=True).click()
    expect(page.locator('#scheduler-panel-schedule')).to_be_visible()
    expect(replies(chat).last.get_by_role('button', name='Apply to draft', exact=True)).to_be_enabled()
    # A reply that arrives while closed is announced on the bulb.
    store.hold = True
    say(chat, 'Slow question')
    expect(chat.get_by_text('Thinking…', exact=True)).to_be_visible()
    chat.get_by_role('button', name='Close chat', exact=True).click()
    store.answer(*store.held.pop())
    expect(page.get_by_role('button', name='Open assistant, new reply', exact=True)).to_be_visible()
    open_chat(page)
    expect(replies(chat)).to_have_count(7)
    # New chat clears everything, sends no old messages, and drops an answer still on its way.
    say(chat, 'Never answered')
    expect(chat.get_by_text('Thinking…', exact=True)).to_be_visible()
    chat.get_by_role('button', name='New chat', exact=True).click()
    expect(chat.locator('[data-chat-message]')).to_have_count(0)
    store.answer(*store.held.pop())
    store.hold = False
    page.wait_for_timeout(300)
    expect(chat.locator('[data-chat-message]')).to_have_count(0)
    say(chat, 'Fresh start')
    expect(replies(chat)).to_have_count(1)
    assert store.sent[-1]['history'] == []
    page.screenshot(path=str(artifacts / 'chat-window.png'))
    # Shared computers: nothing said is stored, and locking clears the chat.
    stored = page.evaluate('JSON.stringify({ ...localStorage, ...sessionStorage })')
    assert 'Fresh start' not in stored and 'Sample Employee' not in stored, stored
    width = chat.bounding_box()['width']
    chat.get_by_role('button', name='Close chat', exact=True).click()
    page.locator('[data-shell-lock]').click()
    expect(page.get_by_label('Manager code', exact=True)).to_be_visible()
    expect(page.get_by_role('button', name=re.compile('^Open assistant'))).to_have_count(0)
    fixtures.unlock(page)
    open_chat(page)
    expect(chat.locator('[data-chat-message]')).to_have_count(0)
    page.wait_for_timeout(250)
    assert abs(chat.bounding_box()['width'] - width) <= 1, 'The size is remembered on this device'
    page.emulate_media(media='print')
    expect(chat).not_to_be_visible()
    finish(context, errors)

    # Phone: full width, half height, no sideways scrolling, and the panel and bulb don't cover each other.
    context, page, store, errors = start(browser, url, callout, width=390)
    chat, size = open_chat(page), page.viewport_size
    page.wait_for_timeout(250)
    box = chat.bounding_box()
    assert box['width'] == size['width'] and abs(box['height'] - size['height'] / 2) <= 1, box
    say(chat, 'Sample Employee is out Friday')
    expect(replies(chat)).to_have_count(1)
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert chat.get_by_role('log').evaluate('e => e.scrollWidth <= e.clientWidth')
    page.screenshot(path=str(artifacts / 'chat-phone.png'))
    chat.get_by_role('button', name='Close chat', exact=True).click()
    page.locator('[data-planning-slot] button').first.click()
    panel = page.get_by_role('complementary', name='Edit person', exact=True)
    expect(panel).to_be_visible()
    expect(page.get_by_role('button', name=re.compile('^Open assistant'))).to_have_count(0)
    panel.get_by_role('button', name='Close', exact=True).click()
    bulb = page.get_by_role('button', name=re.compile('^Open assistant'))
    expect(bulb).to_be_visible()
    # The end of the page can be scrolled clear of the bulb.
    page.evaluate('scrollTo(0, document.documentElement.scrollHeight)')
    page.wait_for_timeout(150)
    more = page.get_by_text('More actions', exact=True).bounding_box()
    assert more['y'] + more['height'] <= bulb.bounding_box()['y'], (more, bulb.bounding_box())
    finish(context, errors)

    # Desktop: the board's panel opens clear of the bulb.
    context, page, store, errors = start(browser, url, callout)
    page.locator('[data-planning-slot] button').first.click()
    panel = page.get_by_role('complementary', name='Edit person', exact=True).bounding_box()
    bulb = page.get_by_role('button', name=re.compile('^Open assistant')).bounding_box()
    assert panel['y'] + panel['height'] <= bulb['y'] or panel['x'] + panel['width'] <= bulb['x'], (panel, bulb)
    finish(context, errors)


def check_cash(browser, url, artifacts):
    count = [0]

    def cash(body):
        count[0] += 1
        part = {'kind': 'cash', 'answer': 'CR3 was short $5.00 on Nov 26.', 'coveredDates': COVERED}
        if count[0] == 1:
            return 200, [{**part, 'figures': [
                {'kind': 'z', 'store': 'CR3', 'date': '2026-11-26', 'turnIn': 50000, 'expected': 50500, 'difference': -500},
                {'kind': 'z', 'store': 'CR3', 'date': '2026-11-25', 'turnIn': 15000, 'expected': None, 'difference': None},
                {'kind': 'drawer', 'store': 'CR3', 'date': '2026-11-26', 'shift': 'AM', 'cashier': 'Nora', 'turnIn': 15000, 'expected': 15000, 'difference': 0},
                {'kind': 'storeTotal', 'store': 'CR3', 'saved': 2, 'compared': 1, 'difference': -500}]}]
        return (200, [part]) if count[0] == 2 else (200, [{'kind': 'openStation'}, {'kind': 'failed', 'error': 'assistant_busy'}])

    store = ChatStore(cash)
    context = browser.new_context(viewport={'width': 1280, 'height': 1000})
    context.route('**/*', store.route)
    page = context.new_page()
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(f'{url}/internal/cash-history.html', wait_until='networkidle')
    expect(page.get_by_role('button', name=re.compile('^Open assistant'))).to_have_count(0)
    code = page.get_by_label('Manager code', exact=True)
    code.fill('fixture-password')
    code.locator('xpath=ancestor::form').locator('button[type="submit"]').click()
    chat = open_chat(page)
    expect(page.get_by_text('Ask about cash', exact=True)).to_have_count(0)
    say(chat, 'How short was CR3 this month?')
    reply = replies(chat).last
    expect(reply).to_contain_text('CR3 was short $5.00 on Nov 26.')
    expect(reply).to_contain_text('Based on saved sheets from 2026-11-01 to 2026-11-26.')
    # No station is open, so no draft or staff list is sent.
    assert store.sent[0]['text'] == 'How short was CR3 this month?' and store.sent[0]['draft'] is None, store.sent
    assert re.fullmatch(r'\d{4}-\d{2}-\d{2}', store.sent[0]['to'])
    assert {'CR3', '$5.00', 'Nov 26'} <= set(reply.locator('strong').all_inner_texts())
    rows = reply.locator('[data-cash-figures] li')
    expect(rows).to_have_count(4)
    expect(rows.nth(0)).to_contain_text('-$5.00')
    # A missing Z report reads as unavailable, never as $0.
    expect(rows.nth(1)).to_contain_text('Not available')
    expect(rows.nth(1)).not_to_contain_text('$0.00')
    # Sheets don't record shift hours, so cash shift labels have none. Differences aren't colored as good or bad.
    expect(rows.nth(2).locator('[data-chat-shift="AM"]')).to_be_visible()
    expect(rows.nth(2).get_by_role('button')).to_have_count(0)
    expect(rows.nth(2).locator('strong', has_text='Nora')).to_be_visible()
    shade = [rows.nth(n).locator('strong').last.evaluate('e => getComputedStyle(e).color') for n in (0, 2)]
    assert shade[0] == shade[1], shade
    expect(rows.nth(3)).to_contain_text('1 of 2 saved days')
    page.screenshot(path=str(artifacts / 'chat-cash-desktop.png'))
    say(chat, 'And last week?')
    expect(replies(chat).last).to_contain_text('No saved figures were matched to this answer.')
    assert 'CR3 was short $5.00' in store.sent[1]['history'][1]['text']
    # One part can fail without losing the other.
    say(chat, 'Maria called out. Was CR3 short?')
    expect(replies(chat).last).to_contain_text("Open a station's schedule first")
    expect(replies(chat).last).to_contain_text('busy right now')
    page.set_viewport_size({'width': 375, 'height': 900})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    chat.get_by_role('button', name='Close chat', exact=True).click()
    page.get_by_role('button', name='Español', exact=True).click()
    page.get_by_role('button', name='Abrir asistente', exact=True).click()
    expect(page.locator('[data-cash-figures] li').nth(1)).to_contain_text('No disponible')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.screenshot(path=str(artifacts / 'chat-cash-phone-es.png'))
    finish(context, errors)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:3010')
    parser.add_argument('--artifacts', default='/tmp/cr-assistant')
    parser.add_argument('--only', choices=['schedule', 'lookups', 'window', 'cash'])
    args = parser.parse_args()
    if urlparse(args.url).hostname not in ('localhost', '127.0.0.1'):
        parser.error('--url must point to a local server')
    artifacts = Path(args.artifacts)
    artifacts.mkdir(parents=True, exist_ok=True)
    checks = {'schedule': check_schedule, 'lookups': check_lookups, 'window': check_window, 'cash': check_cash}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        for name, check in checks.items():
            if args.only in (None, name):
                check(browser, args.url.rstrip('/'), artifacts)
                print(f'PASS {name}', flush=True)
        browser.close()
    print(f'Assistant checks passed. Screenshots: {artifacts}')
