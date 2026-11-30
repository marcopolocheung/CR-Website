"""How staff move through the Cash tab, shared by its browser tests: card, start box, sheet, Drafts & saved.

These only reach a screen. Each test still checks its own amounts, saves, locking and recovery.
"""
import re
from playwright.sync_api import expect


def visible(page, selector): return page.locator(selector).filter(visible=True)


def code(page, token):
    """Enter the manager code in whichever box is showing."""
    box = visible(page, 'input[type=password]')
    box.fill(token); box.press('Enter')
    expect(visible(page, 'input[type=password]')).to_have_count(0)


def tab(page, name):
    """`cash-out` shows the cards and `saved` shows Drafts & saved."""
    visible(page, f'[data-internal-workspace=bookkeeping] nav a[href="#{name}"]').click()
    expect(page.locator('[data-cash-heading]')).to_be_focused()  # A frame later, so typing sooner can lose a key.


def confirm(page):
    page.locator('dialog[open]').last.get_by_role('button').last.click()


def start(page, sheet, name, store, first, last=None, token=None, replace=False):
    """Open a sheet from its card. `replace` accepts the question about one that's already open."""
    tab(page, 'cash-out'); visible(page, f'[data-sheet-card={sheet}]').click()
    if replace: confirm(page)
    if token: code(page, token)
    fill_start(page, name, store, first, last)


def fill_start(page, name, store, first, last=None):
    """Fill in an open start box and open its sheet."""
    page.locator('#sheet-start').fill(first)
    if last: page.locator('#sheet-end').fill(last)
    page.locator('#sheet-name').fill(name); page.locator('#sheet-store').select_option(store)
    page.get_by_role('dialog').locator('button[type=submit]').click()
    expect(page.locator('#sheet-name')).to_have_count(0)
    expect(visible(page, '[data-cash-panel]')).to_have_count(1)


def row(page, name):
    """A row in Drafts & saved, found by its preparer."""
    return visible(page, '[data-cash-row]').filter(has_text=name)


def resume_count(page, source, name, replace=False, matches_saved=False):
    """Resume a cash count from Drafts & saved. The original copy stays.

    Device copies that match a saved day are in their own folded section (`matches_saved`)."""
    tab(page, 'saved')
    if matches_saved: page.locator('[data-cash-copies] > summary').click()
    found = page.locator('[data-cash-copies] li').filter(has_text=source) if matches_saved else row(page, source)
    found.get_by_role('button', name=re.compile('^(Resume as a copy|Continuar en una copia)')).first.click()
    page.locator('#sheet-resume-name').fill(name)
    page.get_by_role('dialog').locator('button[type=submit]').click()
    if replace: confirm(page)
    expect(page.locator('#sheet-resume-name')).to_have_count(0)
    expect(visible(page, '#cashout-editor')).to_have_count(1)


def find_report(page, kind, store, first, last=None):
    """Look up saved sales or hours reports in Drafts & saved, by store and exact dates."""
    tab(page, 'saved')
    show(page, '[data-report-finder]')
    page.locator('#report-find-kind').select_option(kind); page.locator('#report-find-store').select_option(store)
    page.locator('#report-find-start').fill(first)
    if last: page.locator('#report-find-end').fill(last)
    page.locator('[data-report-find]').click()


def show(page, details):
    """Open a folded section if it's closed."""
    target = page.locator(details).filter(visible=True).first
    if target.get_attribute('open') is None: target.locator(':scope > summary').click()


def leave_count(page):
    """Close the open count. It stays on the device as a draft."""
    page.locator('[data-cash-bar]').get_by_role('button').first.click()
    page.wait_for_timeout(150)
    if page.locator('dialog[open]').count(): confirm(page)


def reopen(page, sheet):
    """Go back to a sheet that's still open."""
    visible(page, '[data-still-open]').click()
    page.locator(f'[data-still-open-item={sheet}]').click()
    expect(page.locator('[data-still-open-item]')).to_have_count(0)


def save_day(page):
    """Review the count, then save it."""
    if visible(page, '#cashout-review').count(): visible(page, '#cashout-review').click()
    visible(page, '#cashout-save').click()


def edit(page):
    """Return from review to the editable sheet."""
    visible(page, '[data-cash-panel]').get_by_role('button', name=re.compile('^(Edit sheet|Editar hoja)')).filter(visible=True).first.click()
