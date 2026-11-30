"""Forms as one destination: Blank forms first, drafts and saved forms together, Files as a tab (synthetic data, loopback only).

Usage: python3 scripts/test-forms-files-tab.py http://127.0.0.1:3061 [--artifacts DIR]
The static export must be built with NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787.
"""
import argparse
import re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

args = argparse.ArgumentParser()
args.add_argument('base'); args.add_argument('--artifacts')
args = args.parse_args()
assert urlparse(args.base).hostname in ('127.0.0.1', 'localhost'), 'Local server required'
TOKEN = 'synthetic-forms-tab-token'
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST,PUT,DELETE,OPTIONS'}
SAVED = [{'id': 'saved00001', 'date': '2026-10-10', 'employee': 'Ana López', 'label': 'Final warning'}]
DIGITAL = [{'id': 'saved00002', 'type': 'injury-report', 'date': '2026-10-01', 'employee': 'Carl', 'label': '', 'store': 'CR2'}]
def record(name):
    return {'schemaVersion': 1, 'family': 'attachment', 'context': {'kind': 'undated'}, 'id': 'doc_' + name, 'storeId': 'CR3', 'revision': 1, 'createdAt': '2026-11-01T12:00:00Z', 'updatedAt': '2026-11-01T12:00:00Z',
            'data': {'name': name, 'folder': '', 'labels': [], 'links': [], 'currentVersionId': 'ver_12345678-aaaa', 'trashedAt': None, 'addedBy': 'Maria'}}
FILES = [record(name) for name in ('menu.pdf', 'policy.docx', 'order.xlsx', 'sales.csv')]
errors, external, writes = [], [], []

def api(route):
    request, url = route.request, urlparse(route.request.url)
    if url.hostname not in ('127.0.0.1', 'localhost'): external.append(request.url); return route.abort()
    if url.port != 8787: return route.continue_()
    if request.method == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
    if request.method != 'GET' and url.path != '/api/auth/verify': writes.append((request.method, url.path))
    body = {'/api/auth/verify': {'ok': True}, '/api/writeups': {'writeUps': SAVED}, '/api/forms': {'forms': DIGITAL},
            '/api/internal/files': {'records': FILES, 'nextCursor': None, 'folders': [''], 'labels': []}}.get(url.path, {'days': []})
    route.fulfill(status=200, json=body, headers=CORS)

def library(page, key): return page.locator(f'[data-forms-library="{key}"]')
def tab(page, key): page.locator(f'nav a[href="#{key}"]').click()
def unlock(page, field='#cashout-code'):
    page.locator(field + ':visible').fill(TOKEN)
    page.get_by_role('button', name='Unlock', exact=True).click()
    expect(page.locator(field + ':visible')).to_have_count(0)
def rows(page): return library(page, 'saved').locator('tbody tr')
def no_side_scroll(page, width): assert page.evaluate('document.documentElement.scrollWidth') <= width, f'Horizontal scroll at {width}px'
def shot(page, name):
    if args.artifacts:
        Path(args.artifacts).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=f'{args.artifacts}/{name}.png', full_page=True)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    def workspace(path, width=1440):
        context = browser.new_context(viewport={'width': width, 'height': 1000}, reduced_motion='reduce')
        context.route('**/*', api)
        page = context.new_page(); page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.base + path, wait_until='networkidle')
        return context, page

    # Forms is one destination, and Blank forms opens first without a code.
    context, page = workspace('/internal')
    expect(page.locator('[data-shell-chrome] [data-nav-item=files]')).to_have_count(0)
    page.locator('[data-shell-chrome] [data-nav-item=forms]').click()
    cards = library(page, 'blank').locator('li')
    expect(cards).to_have_count(11); expect(cards.first).to_be_visible()
    expect(page.locator('#cashout-code:visible')).to_have_count(0)
    for index in range(11): cards.nth(index).scroll_into_view_if_needed()
    page.wait_for_function("[...document.querySelectorAll('[data-forms-library=blank] img')].every(i => i.complete && i.naturalWidth > 100)")
    color = lambda scope: scope.evaluate('node => getComputedStyle(node).backgroundColor')
    badge = lambda file: library(page, 'blank').locator(f'li:has(a[href$="/{file}"]) span[data-file-kind]')
    assert color(badge('new-hire.pdf')) == 'rgb(179, 38, 30)'
    assert color(badge('paycheck-deduction-approval.docx')) == 'rgb(26, 95, 180)'
    assert color(badge('hiring-application.xlsx')) == 'rgb(27, 122, 67)'
    shot(page, 'blank-desktop')

    # Only the five digital types offer New form; a locked start asks for the code, then date, name and store in one dialog.
    expect(library(page, 'blank').locator('[data-forms-blank-new]')).to_have_count(5)
    expect(library(page, 'blank').locator('li:has(a[href$="/new-hire.pdf"]) button')).to_have_count(0)
    page.locator('[data-forms-blank-new=injury-report]').click()
    unlock(page)
    expect(page.get_by_role('dialog', name='Injury report')).to_be_visible()
    page.locator('#form-draft-store').select_option('CR3'); page.locator('#form-draft-date').fill('2026-10-05')
    page.locator('#form-draft-preparer').fill('Maria')
    page.get_by_role('button', name='Start new draft', exact=True).click()
    expect(page.locator('[data-forms-heading]')).to_have_text('Injury report')
    page.locator('[data-form-editor] #form-field-employee').fill('Ana López')

    # Drafts and saved forms share one list and one search; status narrows it.
    tab(page, 'saved'); expect(rows(page)).to_have_count(3)
    assert rows(page).evaluate_all('nodes => nodes.map(node => node.dataset.formStatus)') == ['saved', 'draft', 'saved']
    search = page.locator('#saved-forms-search'); search.fill('ana lopez'); expect(rows(page)).to_have_count(2)
    page.locator('[data-forms-status=draft]').click(); expect(rows(page)).to_have_count(1)
    expect(rows(page).first).to_contain_text('Preparer: Maria')
    page.locator('[data-forms-status=saved]').click(); expect(rows(page)).to_have_count(1)
    expect(rows(page).first).to_contain_text('Final warning')
    page.locator('#saved-forms-store').select_option('CR2'); expect(rows(page)).to_have_count(0)
    expect(library(page, 'saved')).to_contain_text('Saved write-ups don’t record a store')
    page.get_by_role('button', name='Clear filters', exact=True).click()
    expect(search).to_be_focused(); expect(rows(page)).to_have_count(3); shot(page, 'list-desktop')

    # Re-selecting Forms drops the hash without reloading: the code survives and Blank forms opens.
    page.evaluate('window.sameDocument = true')
    page.locator('[data-shell-chrome] [data-nav-item=forms]').click()
    expect(cards.first).to_be_visible(); expect(page).to_have_url(re.compile('/internal/forms/?$'))
    assert page.evaluate('window.sameDocument') is True
    expect(page.locator('[data-shell-lock]')).to_be_enabled()

    # The draft stays open behind the tabs, and a card starts another form type after the usual checkpoint.
    page.locator('[data-still-open]').click(); page.locator('[data-still-open-item=form]').click()
    expect(page.locator('[data-form-editor] #form-field-employee')).to_have_value('Ana López')
    tab(page, 'blank'); page.locator('[data-forms-blank-new=write-up]').click()
    confirm = page.get_by_role('dialog').get_by_role('button', name='Confirm', exact=True)
    expect(confirm.or_(page.locator('#form-draft-store:visible'))).to_be_visible()
    if confirm.is_visible(): confirm.click()
    expect(page.locator('#form-draft-store')).to_have_value('CR3')
    page.locator('#form-draft-preparer').fill('Maria')
    page.get_by_role('button', name='Start new draft', exact=True).click()
    expect(page.locator('[data-forms-heading]')).to_have_text('Write-up')

    # Files is a tab that keeps its search text while other tabs are used.
    tab(page, 'files'); files = library(page, 'files'); expect(files.locator('tbody tr')).to_have_count(4)
    assert files.locator('span[data-file-kind]').evaluate_all('nodes => nodes.map(node => node.dataset.fileKind)') == ['pdf', 'word', 'excel', 'other']
    assert color(files.locator('[data-file-kind=other]')) == 'rgb(95, 99, 104)'
    files.locator('#files-search').fill('kept'); tab(page, 'blank'); tab(page, 'files')
    expect(files.locator('#files-search')).to_have_value('kept'); shot(page, 'files-desktop')
    context.close()

    # Old links still open the right tab.
    context, page = workspace('/internal/files')
    expect(page).to_have_url(re.compile(r'/internal/forms/?#files$'))
    expect(page.locator('[data-shell-chrome] [data-nav-item=forms]')).to_have_attribute('aria-current', 'page')
    unlock(page, '#files-code'); expect(library(page, 'files').locator('tbody tr')).to_have_count(4)
    context.close()
    for path, key, status in (('/internal/forms', 'blank', None), ('/internal/forms#unknown', 'blank', None), ('/internal/forms#saved', 'saved', 'all'), ('/internal/forms#drafts', 'saved', 'draft')):
        context, page = workspace(path)
        if status: unlock(page); expect(page.locator(f'[data-forms-status={status}]')).to_have_attribute('aria-pressed', 'true')
        expect(library(page, key)).to_be_visible(); context.close()

    # Phone and narrow widths in Spanish never scroll sideways.
    for width in (390, 320):
        context, page = workspace('/internal/forms', width)
        page.get_by_role('button', name='Español', exact=True).click()
        expect(library(page, 'blank').locator('li').first).to_be_visible(); no_side_scroll(page, width); shot(page, f'blank-es-{width}')
        tab(page, 'saved'); page.locator('#cashout-code:visible').fill(TOKEN); page.locator('#cashout-code:visible').press('Enter')
        expect(rows(page)).to_have_count(2); no_side_scroll(page, width); shot(page, f'list-es-{width}')
        tab(page, 'files'); expect(library(page, 'files').locator('tbody tr')).to_have_count(4); no_side_scroll(page, width); shot(page, f'files-es-{width}')
        context.close()
    browser.close()
assert not errors, errors
assert not external, external
assert not writes, writes
print('PASS: one Forms destination, previews and colors, New form from blanks, shared draft/saved search, Files tab, old links, narrow Spanish')
