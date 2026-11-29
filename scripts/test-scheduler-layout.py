"""Browser checks for the full-width board, movable panel, Staff & rules list and hours hover.

Uses the planning fixtures (synthetic data, no live service). Build first, serve out/ on a
loopback address, then run: python scripts/test-scheduler-layout.py --url http://127.0.0.1:3064
"""

import argparse
import importlib.util
import re
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


def load(name):
    spec = importlib.util.spec_from_file_location(name.replace('-', '_'), Path(__file__).with_name(f'{name}.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


planning = load('test-scheduler-planning')
views = planning.views
AM, PM = 'rgb(255, 243, 198)', 'rgb(219, 228, 247)'


def background(locator):
    return locator.evaluate('e => getComputedStyle(e).backgroundColor')


def panel_of(page):
    return page.get_by_role('complementary', name='Edit person', exact=True)


def in_window(page, locator):
    page.wait_for_timeout(50)
    box, size = locator.bounding_box(), page.viewport_size
    return box['x'] >= 0 and box['y'] >= 0 and box['x'] + box['width'] <= size['width'] + .5 and box['y'] + box['height'] <= size['height'] + .5


def check_board(browser, url, artifacts):
    context, page, store, errors = planning.open_planning(browser, url)
    schedule = page.locator('#scheduler-panel-schedule')
    board = page.get_by_role('region', name='The week', exact=True)
    assert abs(board.bounding_box()['width'] - schedule.bounding_box()['width']) <= 1, 'The week must fill the tab'
    expect(panel_of(page)).not_to_be_visible()
    # The open count sits beside the draft message, not across the page.
    message, summary = page.locator('#planning-review strong').first.bounding_box(), page.locator('[data-planning-coverage]').bounding_box()
    assert abs(message['y'] - summary['y']) < 20 and 0 <= summary['x'] - (message['x'] + message['width']) < 60
    # AM/PM color the whole cell. The words stay, so color is never the only cue.
    am, pm = page.locator(f'[data-planning-slot="{store.slot_ids[0]}"]'), page.locator(f'[data-planning-slot="{store.slot_ids[2]}"]')
    assert (background(am), background(pm)) == (AM, PM)
    expect(am).to_contain_text('AM'); expect(pm).to_contain_text('PM')
    am.locator('button').first.click()
    assert background(am) == AM, 'A selected cell keeps its AM color'
    page.keyboard.press('Escape')
    # A manager's own change is marked too, and undoing it clears the mark.
    page.get_by_role('checkbox', name='Auto-adjust', exact=True).uncheck()
    expect(schedule.get_by_text('Changed', exact=True)).to_have_count(0)
    page.get_by_label('Assign employee', exact=True).select_option('')
    planning.coverage(page, 27, 28)
    pill = am.get_by_text('Changed', exact=True)
    expect(pill).to_be_visible()
    assert background(pill) == 'rgb(27, 100, 96)' and pill.evaluate('e => getComputedStyle(e).color') == 'rgb(255, 255, 255)'
    assert background(am) == AM, 'An open cell keeps its AM color under the stripes'
    # Review opens the same panel without choosing a spot first.
    panel_of(page).get_by_role('button', name='Close', exact=True).click()
    expect(panel_of(page)).not_to_be_visible()
    page.get_by_role('button', name=re.compile(r'^Review \(')).click()
    expect(panel_of(page)).to_be_focused()
    expect(page.locator('#planning-fix')).to_be_visible()
    page.keyboard.press('Escape')
    expect(panel_of(page)).not_to_be_visible()
    expect(page.get_by_role('button', name=re.compile(r'^Review \('))).to_be_focused()
    page.get_by_role('button', name='Undo', exact=True).click()
    planning.coverage(page, 28, 28)
    expect(schedule.get_by_text('Changed', exact=True)).to_have_count(0)
    expect(page.get_by_role('button', name=re.compile(r'^Review \('))).to_have_count(0)
    page.screenshot(path=str(artifacts / 'board-desktop.png'))
    assert not errors, errors
    context.close()


def check_movable_panel(browser, url, artifacts):
    context, page, store, errors = planning.open_planning(browser, url)
    panel, size = panel_of(page), page.viewport_size
    first, last = (page.locator(f'[data-planning-slot="{store.slot_ids[i]}"] button').first for i in (0, 24))
    # It opens over the board, on the side away from the spot you clicked.
    last.click(); expect(panel).to_be_visible()
    assert panel.bounding_box()['x'] + panel.bounding_box()['width'] < last.bounding_box()['x']
    page.keyboard.press('Escape'); panel.get_by_role('button', name='Close', exact=True).click()
    first.click(); expect(panel).to_be_visible()
    # It opens over the schedule, never over the page's tabs or week controls, at normal window heights.
    for height in (800, 1000):
        page.set_viewport_size({'width': size['width'], 'height': height})
        page.evaluate('scrollTo(0, 0)'); page.wait_for_timeout(100)
        for control in (page.get_by_role('tab', name=re.compile('^Requests')), page.locator('#set-week-hours')):
            box = control.bounding_box()
            assert box['y'] + box['height'] <= panel.bounding_box()['y'], (height, box, panel.bounding_box())
    page.set_viewport_size(size); first.scroll_into_view_if_needed()
    start = panel.bounding_box()
    assert start['x'] > first.bounding_box()['x'] + first.bounding_box()['width']
    assert in_window(page, panel)
    # Drag it. The board does not move and nothing in the draft changes.
    before, cell = planning.snapshot(page), first.bounding_box()
    grip = panel.get_by_role('button', name=re.compile('^Move panel'))
    assert min(grip.bounding_box()['width'], grip.bounding_box()['height']) >= 44
    box = grip.bounding_box(); x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x - 300, y + 60, steps=5); page.mouse.up()
    moved = panel.bounding_box()
    assert abs(moved['x'] - (start['x'] - 300)) <= 1, (start, moved)
    assert first.bounding_box() == cell and planning.snapshot(page) == before
    # Arrow keys move it too.
    grip.focus(); page.keyboard.press('ArrowLeft')
    assert panel.bounding_box()['x'] < moved['x']
    # Where you put it is kept for the next spot and after closing.
    kept = panel.bounding_box()['x']
    page.screenshot(path=str(artifacts / 'panel-moved.png'))
    page.keyboard.press('Escape'); expect(panel).not_to_be_visible()
    page.locator(f'[data-planning-slot="{store.slot_ids[1]}"] button').first.click()
    assert abs(panel.bounding_box()['x'] - kept) <= 1
    # It can't be lost off screen, even after the window shrinks.
    box = grip.bounding_box(); page.mouse.move(box['x'] + 10, box['y'] + 10); page.mouse.down(); page.mouse.move(size['width'] + 900, size['height'] + 900, steps=4); page.mouse.up()
    assert in_window(page, panel), panel.bounding_box()
    page.set_viewport_size({'width': 1100, 'height': 700})
    assert in_window(page, panel), panel.bounding_box()
    page.set_viewport_size(size)
    grip.dblclick()
    assert abs(panel.bounding_box()['x'] - start['x']) <= 1, 'Double-click returns it to its starting place'
    # It gets out of the way while you choose where someone goes, then comes back.
    panel.get_by_role('button', name=re.compile('^Move (?!panel)')).click()
    expect(panel).not_to_be_visible()
    page.get_by_role('button', name='Cancel', exact=True).click()
    expect(panel).to_be_visible()
    # Moving someone with the panel closed doesn't open it. Moving from the panel takes it along.
    panel.get_by_role('button', name='Close', exact=True).click()
    first.drag_to(page.locator(f'[data-planning-slot="{store.slot_ids[4]}"] button').first)
    planning.coverage(page, 28, 28, kept=1)
    expect(panel).not_to_be_visible()
    first.click()
    panel.get_by_role('button', name=re.compile('^Move (?!panel)')).click()
    page.locator(f'[data-planning-slot="{store.slot_ids[8]}"] button').first.click()
    expect(panel).to_be_visible(); expect(panel.get_by_role('heading', level=2)).to_contain_text('Tue')
    assert not errors, errors
    context.close()
    # Phone: the panel stays on screen, the chosen cell stays reachable and the page never scrolls sideways.
    context, page, store, errors = planning.open_planning(browser, url, width=390)
    page.locator(f'[data-planning-slot="{store.slot_ids[0]}"] button').first.click()
    expect(panel_of(page)).to_be_visible()
    assert in_window(page, panel_of(page))
    assert panel_of(page).bounding_box()['height'] <= page.viewport_size['height'] * .62
    # The tapped cell and its Edit/Remove menu stay above the panel, wherever the cell was.
    for index in (0, 2, 3):
        cell = page.locator(f'[data-planning-slot="{store.slot_ids[index]}"]')
        page.keyboard.press('Escape')
        if panel_of(page).is_visible():
            panel_of(page).get_by_role('button', name='Close', exact=True).click()
        cell.evaluate("e => e.scrollIntoView({ block: 'end' })")
        cell.locator('button').first.click()
        page.wait_for_timeout(200)
        menu, top = page.locator(f'#planning-menu-{store.slot_ids[index]}').bounding_box(), panel_of(page).bounding_box()['y']
        assert cell.bounding_box()['y'] >= -1 and menu['y'] + menu['height'] <= top, (index, cell.bounding_box(), menu, top)
    # Everything at the bottom of the page can still be scrolled clear of the panel.
    page.evaluate('scrollTo(0, document.documentElement.scrollHeight)'); page.wait_for_timeout(200)
    more = page.get_by_text('More actions', exact=True).bounding_box()
    assert more['y'] + more['height'] <= panel_of(page).bounding_box()['y'], (more, panel_of(page).bounding_box())
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.screenshot(path=str(artifacts / 'panel-phone.png'))
    assert not errors, errors
    context.close()


def open_staff(page):
    views.staff_tab(page).click()
    return page.locator('#scheduler-panel-settings')


def minutes(text):
    hour, minute, half = re.match(r'(\d+):(\d+) ([AP]M)', text).groups()
    return (int(hour) % 12 + (12 if half == 'PM' else 0)) * 60 + int(minute)


def check_staff(browser, url, artifacts):
    context, page, store, errors = planning.open_planning(browser, url, extra_staff=20)
    settings = open_staff(page)
    rows = settings.locator('li[id^="scheduler-employee-"]')
    expect(rows).to_have_count(30)
    # The list is never its own scroll area, however long it gets.
    for width, height in ((1920, 950), (1440, 800), (390, 844)):
        page.set_viewport_size({'width': width, 'height': height})
        scrolling = rows.first.evaluate('''row => { const out = []; for (let e = row.parentElement; e && e !== document.body; e = e.parentElement) {
          const style = getComputedStyle(e); if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(style.overflowY)) out.push(e.className) } return out }''')
        assert scrolling == [], scrolling
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), width
    page.set_viewport_size({'width': 1500, 'height': 1000})
    expect(settings.get_by_text('Set who can work', exact=False)).to_have_count(0)
    expect(settings.get_by_text('This week', exact=True)).to_be_visible()
    # Role chips keep the schedule's role colors.
    jesus = page.locator('#scheduler-employee-sample-0')
    staff_color = jesus.locator('[data-role-badge="server"]').evaluate('e => getComputedStyle(e).color')
    assert staff_color != jesus.locator('[data-role-badge="cashier"]').evaluate('e => getComputedStyle(e).color')
    # Yellow AM, dark blue PM, each with its own icon and spoken name.
    key = settings.get_by_role('list', name='Day key', exact=True)
    assert background(key.locator('[data-day-kind="am"]')) == 'rgb(246, 201, 69)'
    assert background(key.locator('[data-day-kind="pm"]')) == 'rgb(27, 47, 102)'
    expect(jesus.get_by_role('button', name='Jesus, Friday: All day', exact=True)).to_be_visible()
    # The editor stays beside someone at the bottom of a long list.
    last = rows.last
    last.get_by_role('button', name=re.compile('^Edit ')).click()
    editor = settings.get_by_role('complementary', name='Additional employee 20', exact=True)
    expect(editor).to_be_focused()
    last.scroll_into_view_if_needed()
    expect(editor.get_by_role('button', name='Close', exact=True)).to_be_in_viewport()
    page.screenshot(path=str(artifacts / 'staff-editor.png'))
    editor.get_by_role('button', name='Close', exact=True).click()
    expect(last.get_by_role('button', name=re.compile('^Edit '))).to_be_focused()
    # From the board, "Edit employee rules" opens that person's editor.
    page.get_by_role('tab', name='Schedule', exact=True).click()
    page.locator('#planning-team').get_by_role('button', name='Ana', exact=True).click()
    page.get_by_role('button', name='Edit employee rules', exact=True).click()
    expect(settings.get_by_role('complementary', name='Ana', exact=True)).to_be_visible()
    # That request runs once: coming back from another tool must not reopen Ana or close a half-filled form.
    settings.get_by_role('button', name='Add employee', exact=True).click()
    settings.get_by_label('Employee name', exact=True).fill('Half-filled')
    page.locator('nav[aria-label="Internal navigation"] a[href$="/internal"]').click()
    expect(page.locator('[data-internal-workspace="dashboard"]')).to_be_visible()
    page.go_back()
    expect(settings.get_by_label('Employee name', exact=True)).to_have_value('Half-filled')
    expect(settings.get_by_label('Employee name', exact=True)).to_be_visible()
    expect(settings.get_by_role('complementary', name='Ana', exact=True)).to_have_count(0)
    assert not store.writes and not errors, (store.writes, errors)
    context.close()


def check_hover(browser, url, artifacts):
    context, page, store, errors = planning.open_planning(browser, url)
    settings, tip = open_staff(page), page.get_by_role('tooltip')
    # Every person's scheduled hours add up to the weekly total the app already shows.
    checked = 0
    for row in settings.locator('li[id^="scheduler-employee-"]').all():
        shown, total = re.search(r'([\d.]+)h', row.inner_text()), 0
        for day in row.get_by_role('group').get_by_role('button').all():
            day.hover(); expect(tip).to_have_count(1)
            text = tip.inner_text(); checked += 1
            assert 'Available' in text and in_window(page, tip), text
            for start, end in re.findall(r'(\d\d:\d\d [AP]M) - (\d\d:\d\d [AP]M)', text.split('Scheduled')[1]):
                total += minutes(end) - minutes(start)
        assert abs(total / 60 - (float(shown[1]) if shown else 0)) < .06, (row.inner_text(), total)
    assert checked == 70, checked
    # It stays while you point at it. Escape closes it. Arrow keys move between one person's days.
    days = page.locator('#scheduler-employee-sample-0').get_by_role('group').get_by_role('button')
    days.nth(5).hover(); expect(tip).to_contain_text('Jesus')
    page.screenshot(path=str(artifacts / 'hours-hover.png'))
    box = tip.bounding_box(); page.mouse.move(box['x'] + 15, box['y'] + box['height'] - 3, steps=3)
    page.wait_for_timeout(300); expect(tip).to_have_count(1)
    page.keyboard.press('Escape'); expect(tip).to_have_count(0)
    page.mouse.move(2, 2)
    days.first.focus(); expect(tip).to_contain_text('Sun')
    expect(days.first).to_have_attribute('aria-describedby', tip.get_attribute('id'))
    page.keyboard.press('ArrowRight'); expect(tip).to_contain_text('Mon'); expect(tip).to_have_count(1)
    expect(page.locator('#scheduler-employee-sample-0').get_by_role('group').locator('button[tabindex="0"]')).to_have_count(1)
    # A suspension replaces availability, even before it's saved.
    settings.get_by_role('button', name='Edit Jesus', exact=True).click()
    monday = page.evaluate('''() => { const d = new Date(); d.setDate(d.getDate() - d.getDay() + 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0') }''')
    settings.get_by_label('From', exact=True).fill(monday)
    days.nth(1).hover(); expect(tip).to_contain_text('Suspended')
    assert not store.writes and not errors, (store.writes, errors)
    context.close()
    # Approved time off shows on its date only.
    context, page, store, errors = planning.open_planning(browser, url)
    page.locator(f'[data-planning-slot="{store.slot_ids[0]}"] button').first.click()
    page.get_by_role('button', name='Edit person', exact=True).click()
    page.get_by_role('button', name='Record callout / availability request', exact=True).click()
    requests = page.locator('#schedule-requests')
    requests.get_by_label('Your name', exact=True).fill('Fixture Manager')
    requests.get_by_role('button', name='Save pending request', exact=True).click()
    expect(requests.get_by_text('Server confirmed the request change.', exact=True)).to_be_visible()
    requests.get_by_label('Reviewed by', exact=True).fill('Fixture Manager')
    requests.get_by_role('button', name='Approve', exact=True).click()
    planning.coverage(page, 28, 28)
    settings, tip = open_staff(page), page.get_by_role('tooltip')
    days = page.locator('#scheduler-employee-sample-0').get_by_role('group').get_by_role('button')
    days.first.hover(); expect(tip).to_contain_text('Not available'); expect(tip).to_contain_text('Changed for this date'); expect(tip).to_contain_text('Not scheduled')
    days.nth(1).hover(); expect(tip).not_to_contain_text('Changed for this date'); expect(tip).to_contain_text('09:30 AM - 11:00 PM')
    page.get_by_role('button', name='Español', exact=True).click()
    page.mouse.move(2, 2); days.nth(1).hover()
    expect(tip).to_contain_text('Disponible'); expect(tip).not_to_contain_text('Available')
    assert not errors, errors
    context.close()
    # Touch: tap to open, tap again or elsewhere to close.
    context = browser.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, is_mobile=True)
    store = planning.PlanningStore(); context.route('**/*', store.route)
    page = context.new_page(); page.set_default_timeout(10000)
    page.goto(f'{url}/scheduler-demo/CR3-diningroom.html', wait_until='networkidle'); views.unlock(page)
    views.staff_tab(page).tap()
    tip, day = page.get_by_role('tooltip'), page.locator('#scheduler-employee-sample-0').get_by_role('group').get_by_role('button').nth(5)
    day.scroll_into_view_if_needed(); page.wait_for_timeout(300)
    day.tap(); expect(tip).to_have_count(1); assert in_window(page, tip)
    day.tap(); expect(tip).to_have_count(0)
    context.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:3064')
    parser.add_argument('--artifacts', default='/tmp/cr-scheduler-layout')
    parser.add_argument('--only', choices=['board', 'panel', 'staff', 'hover'])
    args = parser.parse_args()
    if urlparse(args.url).hostname not in ('localhost', '127.0.0.1', '::1'):
        parser.error('Use a loopback static server.')
    artifacts = Path(args.artifacts); artifacts.mkdir(parents=True, exist_ok=True)
    checks = {'board': check_board, 'panel': check_movable_panel, 'staff': check_staff, 'hover': check_hover}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        for name, check in checks.items():
            if args.only in (None, name):
                check(browser, args.url.rstrip('/'), artifacts)
                print(f'PASS {name}', flush=True)
        browser.close()
    print('Scheduler layout checks passed.')
