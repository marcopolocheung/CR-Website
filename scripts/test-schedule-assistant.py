"""Browser checks for the AI assistant panels using synthetic API responses; never calls Claude or the live store.

Requires Python Playwright and Chromium. Build first, serve out/ on a loopback
address, then run: python scripts/test-schedule-assistant.py --url http://127.0.0.1:3010
"""

import argparse
import importlib.util
import json
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('scheduler_fixtures', ROOT / 'scripts/test-scheduler-views.py')
fixtures = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fixtures)
HEADERS = {'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type',
           'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS'}


class AssistantStore(fixtures.FixtureStore):
    """Scheduler fixture plus a canned assistant that calls out the fixture employee on Friday."""

    def __init__(self, status=200, bad_step=False, question=False):
        super().__init__()
        self.status = status
        self.bad_step = bad_step
        self.question = question
        self.sent = []

    def route(self, route):
        request = route.request
        if urlparse(request.url).path != '/api/assistant/schedule' or request.method != 'POST':
            return super().route(route)
        assert request.headers.get('authorization') == 'Bearer fixture-password'
        draft = request.post_data_json
        self.sent.append(draft)
        friday = next(slot['date'] for slot in draft['slots'] if slot['day'] == 'Friday')
        body = {'reply': 'Sample Employee is off Friday.', 'operations': [
            {'type': 'callout', 'employeeId': 'fixture-employee', 'date': friday}]} if self.status == 200 else {'error': 'assistant_unconfigured'}
        if self.bad_step:
            # The first step empties the spot, so the second has nobody to remove.
            body['operations'] = [{'type': 'remove', 'slotId': draft['assignments'][0]['slotId']}] * 2
        if self.question:
            body = {'reply': 'Done.', 'operations': [], 'question': {
                'code': 'notWorking', 'employeeId': 'fixture-employee', 'date': friday, 'shift': 'PM'}}
        route.fulfill(status=self.status, body=json.dumps(body), content_type='application/json', headers=HEADERS)


class SwapStore(AssistantStore):
    """Two employees who share the week, and an assistant that swaps one spot from each."""

    def route(self, route):
        request, path = route.request, urlparse(route.request.url).path
        if path in ('/api/employees', '/api/staff') and request.method == 'GET':
            people = [{
                'id': f'fixture-{name.lower()}', 'name': f'{name} Sample', 'roles': ['server'],
                'recurringAvailability': {day: [{'start': 540, 'end': 1380}] for day in fixtures.DAYS},
                'maxDaysPerWeek': 4, 'maxShiftsPerWeek': 4, 'allowDoubles': False,
                'active': True, 'incompatibleEmployeeIds': [], 'priority': 3,
            } for name in ('Kevin', 'Luis')]
            return route.fulfill(status=200, body=json.dumps({'employees': people, 'rev': 1, 'updatedAt': fixtures.UPDATED, 'canUndo': False}),
                                 content_type='application/json', headers=HEADERS)
        if path != '/api/assistant/schedule' or request.method != 'POST':
            return super().route(route)
        draft = request.post_data_json
        self.sent.append(draft)
        first = draft['assignments'][0]
        other = next(a for a in draft['assignments'] if a['employeeId'] != first['employeeId'])
        self.swapped = (first, other)
        body = {'reply': 'Swap Kevin and Luis.', 'operations': [{'type': 'swap', 'slotId': first['slotId'], 'otherSlotId': other['slotId']}]}
        route.fulfill(status=200, body=json.dumps(body), content_type='application/json', headers=HEADERS)


def assistant(page):
    return page.locator('[data-schedule-assistant]')


def check_schedule(browser, url, artifacts):
    store = AssistantStore()
    context, page, store, errors = fixtures.open_scheduler(browser, url, 'CR3-diningroom', store=store)
    schedule = page.locator('#scheduler-panel-schedule')
    schedule.get_by_role('button', name='Build week', exact=True).click()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    panel = assistant(page)
    panel.get_by_label('What should change?').fill('Sample is out Friday')
    panel.get_by_role('button', name='Suggest changes', exact=True).click()
    expect(panel.get_by_text('Sample Employee is off Friday.', exact=True)).to_be_visible()
    expect(panel.get_by_role('listitem')).to_contain_text('Sample Employee is off on')
    sent = store.sent[0]
    assert sent['text'] == 'Sample is out Friday' and len(sent['assignments']) == 7, sent
    assert 'recurringAvailability' not in json.dumps(sent['employees']), 'only names/roles leave the browser'
    page.screenshot(path=str(artifacts / 'assistant-suggestion-desktop.png'), full_page=True)
    panel.get_by_role('button', name='Apply to draft', exact=True).click()
    # Only one employee exists, so the Friday spot stays open after the refill attempt.
    expect(fixtures.filled_cells(page)).to_have_count(6)
    expect(page.get_by_text('AI suggestion applied to the draft', exact=False)).to_be_visible()
    expect(panel.get_by_role('button', name='Apply to draft', exact=True)).to_be_disabled()
    schedule.get_by_role('button', name='Undo', exact=True).click()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    friday = next(slot['date'] for slot in sent['slots'] if slot['day'] == 'Friday')
    panel.get_by_role('button', name='Record as time-off', exact=True).click()
    requests = page.locator('#scheduler-panel-requests')
    expect(requests).to_be_visible()
    expect(requests.get_by_label('Requested for')).to_have_value('fixture-employee')
    expect(requests.get_by_label('Starting date')).to_have_value(friday)
    page.get_by_role('tab', name='Schedule', exact=True).click()
    page.set_viewport_size({'width': 375, 'height': 900})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.screenshot(path=str(artifacts / 'assistant-mobile.png'), full_page=True)
    assert not errors, errors
    context.close()

    # A step that can't be applied is flagged before the manager tries Apply.
    context, page, store, errors = fixtures.open_scheduler(browser, url, 'CR3-diningroom', store=AssistantStore(bad_step=True))
    page.locator('#scheduler-panel-schedule').get_by_role('button', name='Build week', exact=True).click()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    panel = assistant(page)
    panel.get_by_label('What should change?').fill('Remove Sample twice')
    panel.get_by_role('button', name='Suggest changes', exact=True).click()
    expect(panel.get_by_role('alert')).to_contain_text("Step 2 can't be applied")
    expect(panel.get_by_role('button', name='Apply to draft', exact=True)).to_be_disabled()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    assert not errors, errors
    context.close()

    # A swap exchanges exactly two people, and Undo puts them both back.
    context, page, store, errors = fixtures.open_scheduler(browser, url, 'CR3-diningroom', store=SwapStore())
    schedule = page.locator('#scheduler-panel-schedule')
    schedule.get_by_role('button', name='Build week', exact=True).click()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    board = lambda: page.evaluate("Object.fromEntries([...document.querySelectorAll('[data-planning-slot]')].map(e => [e.dataset.planningSlot, e.dataset.employeeId]))")
    before = board()
    panel = assistant(page)
    panel.get_by_label('What should change?').fill('Swap Kevin and Luis')
    panel.get_by_role('button', name='Suggest changes', exact=True).click()
    expect(panel.get_by_role('listitem')).to_contain_text('Swap')
    assert board() == before, 'a suggestion must not change the board'
    first, other = store.swapped
    expected = {**before, first['slotId']: other['employeeId'], other['slotId']: first['employeeId']}
    panel.get_by_role('button', name='Apply to draft', exact=True).click()
    expect(page.get_by_text('AI suggestion applied to the draft', exact=False)).to_be_visible()
    assert board() == expected, (before, board())
    page.screenshot(path=str(artifacts / 'assistant-swap-desktop.png'), full_page=True)
    schedule.get_by_role('button', name='Undo', exact=True).click()
    page.wait_for_function("id => document.querySelector(`[data-planning-slot=\"${id[0]}\"]`)?.dataset.employeeId === id[1]", arg=[first['slotId'], first['employeeId']])
    assert board() == before, (before, board())
    assert not errors, errors
    context.close()

    # The app's question replaces the AI's sentence, and there is nothing to apply.
    context, page, store, errors = fixtures.open_scheduler(browser, url, 'CR3-diningroom', store=AssistantStore(question=True))
    panel = assistant(page)
    panel.get_by_label('What should change?').fill('Take Sample off Friday dinner')
    panel.get_by_role('button', name='Suggest changes', exact=True).click()
    expect(panel.get_by_text("Sample Employee isn't scheduled on", exact=False)).to_contain_text('PM')
    expect(panel.get_by_text('Done.', exact=True)).to_have_count(0)
    expect(panel.get_by_role('button', name='Apply to draft', exact=True)).to_have_count(0)
    page.set_viewport_size({'width': 375, 'height': 900})
    page.get_by_role('button', name='Español', exact=True).click()
    expect(panel.get_by_text('Sample Employee no tiene turno el', exact=False)).to_be_visible()
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.screenshot(path=str(artifacts / 'assistant-question-mobile-es.png'), full_page=True)
    assert not errors, errors
    context.close()

    context, page, store, errors = fixtures.open_scheduler(browser, url, 'CR3-diningroom', store=AssistantStore(status=503))
    panel = assistant(page)
    panel.get_by_label('What should change?').fill('anything')
    panel.get_by_role('button', name='Suggest changes', exact=True).click()
    expect(panel.get_by_role('alert')).to_have_text("The assistant isn't set up yet.")
    assert not errors, errors
    context.close()


def check_cash(browser, url, artifacts):
    asked = []

    def route(route):
        request = route.request
        path = urlparse(request.url).path
        if not path.startswith('/api/'):
            return route.continue_() if urlparse(request.url).hostname in ('127.0.0.1', 'localhost') else route.abort()
        status, body = 200, {}
        if path == '/api/assistant/cash':
            assert request.headers.get('authorization') == 'Bearer fixture-password'
            asked.append(request.post_data_json)
            body = {'answer': 'CR3 was short $5.00 on Nov 26.', 'coveredDates': {'from': '2026-11-01', 'to': '2026-11-26'}}
            if len(asked) == 1:
                body['figures'] = [
                    {'kind': 'z', 'store': 'CR3', 'date': '2026-11-26', 'turnIn': 50000, 'expected': 50500, 'difference': -500},
                    {'kind': 'z', 'store': 'CR3', 'date': '2026-11-25', 'turnIn': 15000, 'expected': None, 'difference': None},
                    {'kind': 'storeTotal', 'store': 'CR3', 'saved': 2, 'compared': 1, 'difference': -500}]
            elif len(asked) == 3:
                status, body = 502, {'error': 'assistant_quota'}
            elif len(asked) == 4:
                status, body = 502, {'error': 'assistant_busy'}
        elif path.startswith('/api/cashout/'):
            body = {'days': []}
        elif path != '/api/auth/verify':
            status = 404
        route.fulfill(status=status, body=json.dumps(body), content_type='application/json', headers=HEADERS)

    context = browser.new_context(viewport={'width': 1280, 'height': 1000})
    context.route('**/*', route)
    page = context.new_page()
    page.set_default_timeout(10000)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(f'{url}/internal/cash-history.html', wait_until='networkidle')
    code = page.get_by_label('Manager code', exact=True)
    code.fill('fixture-password')
    code.locator('xpath=ancestor::form').locator('button[type="submit"]').click()
    page.get_by_label('Question', exact=True).fill('How short was CR3 this month?')
    page.get_by_role('button', name='Ask', exact=True).click()
    answer = page.locator('[data-cash-answer]')
    expect(answer).to_contain_text('CR3 was short $5.00 on Nov 26.')
    expect(answer).to_contain_text('Based on saved sheets from 2026-11-01 to 2026-11-26.')
    assert asked[0]['question'] == 'How short was CR3 this month?', asked
    rows = page.locator('[data-cash-figures] li')
    expect(rows).to_have_count(3)
    expect(rows.nth(0)).to_contain_text('-$5.00')
    # A missing Z report reads as unavailable, never as $0.
    expect(rows.nth(1)).to_contain_text('Not available')
    expect(rows.nth(1)).not_to_contain_text('$0.00')
    expect(rows.nth(2)).to_contain_text('1 of 2 saved days')
    page.screenshot(path=str(artifacts / 'cash-ask-desktop.png'), full_page=True)
    page.set_viewport_size({'width': 375, 'height': 900})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.get_by_role('button', name='Español', exact=True).click()
    expect(rows.nth(1)).to_contain_text('No disponible')
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.screenshot(path=str(artifacts / 'cash-ask-mobile-es.png'), full_page=True)
    page.get_by_role('button', name='English', exact=True).click()
    again = page.get_by_role('button', name='Ask', exact=True)
    again.click()
    expect(answer).to_contain_text('No saved figures were matched to this answer.')
    expect(rows).to_have_count(0)
    again.click()
    expect(page.get_by_text('reached its usage limit', exact=False)).to_be_visible()
    again.click()
    expect(page.get_by_text('busy right now', exact=False)).to_be_visible()
    assert not errors, errors
    context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:3010')
    parser.add_argument('--artifacts', default='/tmp/cr-assistant')
    args = parser.parse_args()
    if urlparse(args.url).hostname not in ('localhost', '127.0.0.1'):
        parser.error('--url must point to a local server')
    artifacts = Path(args.artifacts)
    artifacts.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        check_schedule(browser, args.url.rstrip('/'), artifacts)
        check_cash(browser, args.url.rstrip('/'), artifacts)
        browser.close()
    print(f'Assistant checks passed. Screenshots: {artifacts}')
