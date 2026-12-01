"""Browser checks for building the week from the chat, using synthetic API responses; never calls the AI or the live store.

Requires Python Playwright and Chromium. Build first, serve out/ on a loopback
address, then run: python scripts/test-schedule-build-chat.py --url http://127.0.0.1:3010
"""

import argparse
import importlib.util
import re
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('assistant_checks', ROOT / 'scripts/test-schedule-assistant.py')
chats = importlib.util.module_from_spec(spec)
spec.loader.exec_module(chats)
fixtures = chats.fixtures
STALE = 'The draft changed after this suggestion.'


class BuildStore(chats.ChatStore):
    """The chat fixture, plus control over how last week's published schedule loads."""

    def __init__(self, reply, people):
        super().__init__(reply, people)
        self.last_week, self.hold_last_week, self.held_weeks = 404, False, []

    def route(self, route):
        path = urlparse(route.request.url).path
        if path.startswith('/api/schedule/') and route.request.method == 'GET':
            if self.hold_last_week:
                return self.held_weeks.append(route)
            return self.answer_week(route)
        return super().route(route)

    def answer_week(self, route):
        route.fulfill(status=self.last_week, body='{}', content_type='application/json', headers=chats.HEADERS)


def no_ai(body):
    raise AssertionError('The buttons must not call the AI')


def start(browser, url, reply=no_ai, width=1440, build=True):
    """Ana and Ben can each work 4 days. The week has 7 six-hour spots, one per day."""
    context, page, store, errors = fixtures.open_scheduler(browser, url, 'CR3-diningroom', width=width, store=BuildStore(reply, ['Ana', 'Ben']))
    if build:
        build_week(page)
        expect(fixtures.filled_cells(page)).to_have_count(7)
    return context, page, store, errors


def build_week(page):
    page.locator('#scheduler-panel-schedule').get_by_role('button', name='Build week', exact=True).click()
    expect(page.get_by_text('Making schedule', exact=False)).to_have_count(0)


def choose(chat, strategy, label='Build a preview'):
    chat.get_by_text(label, exact=True).click()
    chat.get_by_role('button', name=strategy, exact=True).click()


def cards(chat):
    return chat.locator('[data-build-preview]')


def apply_button(chat):
    return chat.get_by_role('button', name='Apply to draft', exact=True)


def friday(page):
    return next(person for slot, person in chats.board(page).items() if slot.startswith('friday-'))


def undo(page):
    page.locator('#scheduler-panel-schedule').get_by_role('button', name='Undo', exact=True).click()


def loading(page, store):
    """Waits until last week is being loaded, then lets later requests through and returns the held ones."""
    for _ in range(50):
        if store.held_weeks:
            break
        page.wait_for_timeout(100)
    held, store.held_weeks, store.hold_last_week = store.held_weeks, [], False
    assert held, 'last week should be loading'
    return held


def check_buttons(browser, url, artifacts):
    # A preview makes no AI call and leaves the board alone until Apply.
    context, page, store, errors = start(browser, url, build=False)
    empty = chats.board(page)
    chat = chats.open_chat(page)
    choose(chat, 'Balanced')
    card = cards(chat)
    expect(card).to_contain_text('Changed spots: 7')
    expect(chat.locator('[data-chat-message="manager"]')).to_contain_text('Balanced')
    expect(chat.get_by_label('Message', exact=True)).to_be_focused()
    assert chats.board(page) == empty and store.sent == []
    card.locator('summary').click()
    shown = {row.get_attribute('data-slot'): row.inner_text().split('→')[1] for row in card.locator('[data-slot]').all()}
    assert len(shown) == 7
    page.screenshot(path=str(artifacts / 'build-preview-desktop.png'))
    apply_button(chat).click()
    expect(fixtures.filled_cells(page)).to_have_count(7)
    for slot, person in chats.board(page).items():
        assert person.removeprefix('fixture-').capitalize() in shown[slot], (slot, person, shown[slot])
    expect(apply_button(chat)).to_be_disabled()
    expect(card).to_contain_text('Applied to the draft')
    # Closing and reopening keeps the same preview.
    chat.get_by_role('button', name='Close chat', exact=True).click()
    chat = chats.open_chat(page)
    expect(cards(chat)).to_have_count(1)
    expect(cards(chat)).to_contain_text('Applied to the draft')
    chat.get_by_role('button', name='Close chat', exact=True).click()
    undo(page)
    assert chats.board(page) == empty
    assert store.sent == [] and not store.writes
    finish(context, errors)

    # Last week missing and last week failing to load are different problems. Neither touches the board.
    for status, message in ((404, "There's no schedule from last week"), (503, "Last week couldn't be loaded.")):
        context, page, store, errors = start(browser, url)
        before, store.last_week = chats.board(page), status
        chat = chats.open_chat(page)
        choose(chat, 'Like last week')
        expect(cards(chat)).to_contain_text(message)
        expect(cards(chat)).to_contain_text("The draft hasn't changed.")
        expect(apply_button(chat)).to_have_count(0)
        assert chats.board(page) == before
        finish(context, errors)

    # A draft or week that changes while last week loads is never replaced.
    for change in ('keep', 'week'):
        context, page, store, errors = start(browser, url)
        chat = chats.open_chat(page)
        store.hold_last_week = True
        choose(chat, 'Like last week')
        expect(chat.get_by_text('Thinking…', exact=True)).to_be_visible()
        held = loading(page, store)
        if change == 'keep':
            page.locator('[data-planning-slot] button[aria-pressed]').first.click()
            expect(page.locator('[data-planning-slot][data-kept="true"]')).to_have_count(1)
        else:
            page.get_by_role('button', name='Next week', exact=True).click()
            expect(fixtures.filled_cells(page)).to_have_count(0)
        before = chats.board(page)
        for route in held:
            store.answer_week(route)
        expect(cards(chat)).to_contain_text(STALE)
        expect(chat.get_by_role('button', name='Apply to draft', exact=True, disabled=False)).to_have_count(0)
        assert chats.board(page) == before
        finish(context, errors)

    # A ready preview can't be applied after the draft changes.
    context, page, store, errors = start(browser, url)
    chat = chats.open_chat(page)
    choose(chat, 'Balanced')
    expect(apply_button(chat)).to_be_enabled()
    page.locator('[data-planning-slot] button[aria-pressed]').first.click()
    expect(apply_button(chat)).to_be_disabled()
    expect(cards(chat).get_by_role('alert')).to_contain_text(STALE)
    finish(context, errors)

    # New chat drops a preview that's still on its way.
    context, page, store, errors = start(browser, url)
    chat = chats.open_chat(page)
    store.hold_last_week = True
    choose(chat, 'Like last week')
    held = loading(page, store)
    chat.get_by_role('button', name=re.compile('New chat')).click()
    for route in held:
        store.answer_week(route)
    page.wait_for_timeout(500)
    expect(chat.locator('[data-chat-message]')).to_have_count(0)
    expect(chat.get_by_text('Thinking…', exact=True)).to_have_count(0)
    finish(context, errors)

    # Build week and the chat both leave out someone who called out. Start over clears the mark, and Undo brings it back.
    def off_friday(body):
        return 200, [{'kind': 'schedule', 'reply': 'Off Friday.', 'operations': [
            {'type': 'callout', 'employeeId': person, 'date': chats.day_of(body, 'Friday')}]}]
    context, page, store, errors = start(browser, url, reply=off_friday)
    person = friday(page)
    chat = chats.open_chat(page)
    chats.say(chat, 'They are out Friday')
    chats.replies(chat).last.get_by_role('button', name='Apply to draft', exact=True).click()
    page.wait_for_function('person => document.querySelector(\'[data-planning-slot^="friday-"]\').dataset.employeeId !== person', arg=person)
    build_week(page)
    expect(fixtures.filled_cells(page)).to_have_count(7)
    assert friday(page) != person, 'Build week put back someone who called out'
    choose(chat, 'Similar hours for all')
    expect(cards(chat)).to_have_count(1)
    apply = cards(chat).get_by_role('button', name='Apply to draft', exact=True)
    apply.click()
    expect(apply).to_be_disabled()
    assert friday(page) != person, 'The chat put back someone who called out'
    chat.get_by_role('button', name='Close chat', exact=True).click()

    def marked():
        page.locator('[id^="planning-person-friday-am-"]').first.click()
        page.wait_for_timeout(200)
        count = page.get_by_role('button', name='Allow again', exact=True).count()
        page.keyboard.press('Escape')
        return count
    assert marked() == 1
    page.locator('summary', has_text='More actions').last.click()
    page.get_by_role('button', name='Start over', exact=True).click()
    page.get_by_role('group', name=re.compile('Restore the starting setup')).get_by_role('button', name='Start over', exact=True).click()
    expect(fixtures.filled_cells(page)).to_have_count(0)
    assert marked() == 0, 'Start over must clear hidden marks'
    undo(page)
    expect(fixtures.filled_cells(page)).to_have_count(7)
    assert marked() == 1, 'Undo must bring the marks back'
    finish(context, errors)

    # Phone width, in both languages.
    for language, label, strategy in (('English', 'Build a preview', 'Balanced'), ('Español', 'Crear una vista previa', 'Equilibrada')):
        context, page, store, errors = start(browser, url, width=375, build=False)
        page.get_by_role('button', name=language, exact=True).click()
        page.get_by_role('button', name=re.compile('^(Open assistant|Abrir asistente)')).click()
        chat = page.locator('[data-assistant-chat]')
        chat.get_by_text(label, exact=True).click()
        page.screenshot(path=str(artifacts / f'build-buttons-phone-{language[:2].lower()}.png'))
        for button in chat.locator('[data-build-choices] button, [data-build-choices] summary').all():
            assert button.bounding_box()['height'] >= 44
        chat.get_by_role('button', name=strategy, exact=True).click()
        expect(cards(chat)).to_be_visible()
        page.screenshot(path=str(artifacts / f'build-preview-phone-{language[:2].lower()}.png'))
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        assert chat.get_by_role('log').evaluate('e => e.scrollWidth <= e.clientWidth')
        finish(context, errors)


def finish(context, errors):
    chats.finish(context, errors)


if __name__ == '__main__':
    checks = {'buttons': check_buttons}
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:3010')
    parser.add_argument('--artifacts', default='/tmp/cr-build-chat')
    parser.add_argument('--only', choices=list(checks))
    args = parser.parse_args()
    if urlparse(args.url).hostname not in ('localhost', '127.0.0.1'):
        parser.error('--url must point to a local server')
    artifacts = Path(args.artifacts)
    artifacts.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True)
        for name, check in checks.items():
            if args.only in (None, name):
                check(browser, args.url.rstrip('/'), artifacts)
                print(f'PASS {name}', flush=True)
        browser.close()
    print(f'Build chat checks passed. Screenshots: {artifacts}')
