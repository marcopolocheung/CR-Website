"""UX-04 browser checks. Requires a local server with the loopback API override.
Reduced VisualViewport coverage simulates keyboard occlusion; it is not a native OS keyboard test.
"""
import argparse
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
import cash_sheet_steps as steps

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('base', nargs='?', default='http://127.0.0.1:3027')
parser.add_argument('--api-base', default='http://127.0.0.1:8787', help='API URL intercepted with synthetic responses; never contacted')
parser.add_argument('--page-path', default='/internal/bookkeeping/', help='Use /internal/bookkeeping.html when serving out/ with a plain HTTP server')
args = parser.parse_args()
base = args.base
assert urlparse(base).hostname in ('127.0.0.1', 'localhost')
TOKEN = 'synthetic-entry-token'

def open_cash_detail(page, name):
    """Use the named secondary disclosure before exercising its original action."""
    detail = page.locator('[data-cash-' + name + ']')
    if detail.get_attribute('open') is None:
        detail.locator(':scope > summary').click()
    expect(detail).to_have_attribute('open', '')

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(viewport={'width': 768, 'height': 1024}, has_touch=True)
    errors, writes = [], []
    def api(route):
        headers = {'access-control-allow-origin': '*', 'access-control-allow-headers': 'Authorization,Content-Type', 'access-control-allow-methods': 'GET,PUT,OPTIONS'}
        request = route.request
        if request.method == 'OPTIONS': route.fulfill(status=204, headers=headers)
        elif request.headers.get('authorization') != 'Bearer ' + TOKEN: route.fulfill(status=401, json={'error':'unauthorized'}, headers=headers)
        elif request.method == 'PUT': writes.append(request.post_data_json); route.fulfill(status=200, json={'ok':True}, headers=headers)
        elif '/api/auth/verify' in request.url: route.fulfill(status=200, json={'ok':True}, headers=headers)
        else: route.fulfill(status=200, json={'days':[]}, headers=headers)
    def remote(route): errors.append('Unexpected production request: ' + route.request.url); route.abort()
    context.route('https://*.workers.dev/**', remote)
    context.route(args.api_base.rstrip('/')+'/**', api)
    page = context.new_page()
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(base + args.page_path); page.wait_for_load_state('networkidle')
    steps.start(page, 'cash-out', 'Keyboard fixture', 'CR3', '2026-10-24', token=TOKEN)
    name = page.get_by_label('Cashier name', exact=True).first
    name.fill('Keyboard cashier')
    name.press('Enter'); expect(page.locator('#am-0-10000')).to_be_focused()
    page.locator('#am-0-10000').fill('2')
    page.keyboard.press('Tab'); expect(page.locator('#am-0-10000-amount')).to_be_focused()
    page.keyboard.press('Shift+Tab'); expect(page.locator('#am-0-10000')).to_be_focused()
    page.keyboard.press('Enter'); expect(page.locator('#am-0-10000-amount')).to_be_focused()
    page.keyboard.press('Shift+Enter'); expect(page.locator('#am-0-10000')).to_be_focused()
    page.locator('#extra-money').focus(); page.keyboard.press('Enter')  # The paper's order: extra money, then the Z report.
    expect(page.locator('#z-report')).to_be_focused()
    page.keyboard.press('Enter')
    expect(page.locator('#cashout-review')).to_be_focused()
    assert not writes, 'Entry must not submit a cash-out'
    open_cash_detail(page, 'tools')
    page.get_by_role('button', name='Clear sheet', exact=True).click()
    expect(page.get_by_role('dialog')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.get_by_role('button', name='Clear sheet', exact=True)).to_be_focused()
    expect(name).to_have_value('Keyboard cashier')
    # Tabs and the Still open button work by keyboard and touch, and entries stay mounted.
    steps.start(page, 'sales', 'Retained input', 'CR3', '2026-10-24')
    page.locator('#sc-first').fill('Retained tab input')
    visible_tab = lambda name: page.locator(f'[data-internal-workspace=bookkeeping] nav a[href="#{name}"]')
    visible_tab('cash-out').focus(); page.keyboard.press('Tab'); expect(visible_tab('saved')).to_be_focused()
    page.keyboard.press('Enter'); expect(visible_tab('saved')).to_have_attribute('aria-current', 'page')
    page.locator('[data-still-open]').focus(); page.keyboard.press('Enter')
    page.locator('[data-still-open-item=cash-out]').focus(); page.keyboard.press('Enter')
    expect(name).to_have_value('Keyboard cashier')
    page.locator('[data-still-open]').tap(); page.locator('[data-still-open-item=sales]').tap()
    expect(page.locator('#sc-first')).to_have_value('Retained tab input')
    visible_tab('cash-out').tap(); steps.reopen(page, 'cash-out')
    # Both languages retain entry values and focus when moving through fields.
    page.get_by_role('button', name='Español', exact=True).tap()
    page.locator('#am-0-10000').focus(); page.keyboard.press('Enter')
    expect(page.locator('#am-0-10000-amount')).to_be_focused()
    expect(page.locator('[data-entry-summary]')).to_contain_text('Intro nunca guarda')
    expect(page.locator('#am-0-10000')).to_have_value('2')
    # Small tablet visual viewport with an offset, like a panned native keyboard.
    page.evaluate('''() => {
      const viewport = new EventTarget(); viewport.height = 430; viewport.offsetTop = 24;
      Object.defineProperty(window, 'visualViewport', {configurable: true, value: viewport});
      window.visualViewport.dispatchEvent(new Event('resize'));
    }''')
    page.locator('#pm-0-1').focus()
    page.wait_for_function('''() => {
      const box = document.activeElement.getBoundingClientRect();
      const summary = document.querySelector('[data-entry-summary]').getBoundingClientRect();
      const banner = document.querySelector('[data-internal-banner]').getBoundingClientRect();
      const sticky = getComputedStyle(document.querySelector('[data-internal-banner]')).position === 'sticky';
      const obstruction = sticky ? banner.height : 0;
      return box.top >= 24 + summary.height + obstruction + 16 && box.bottom <= 430 && summary.top >= (sticky ? banner.bottom : 0);
    }''')
    # Frequent controls and count fields have 44px touch targets. No drag gesture is required.
    assert page.locator('#pm-0-1').bounding_box()['height'] >= 44
    for locator in [page.locator('#am-add-cashier'),
                    page.locator('[data-cashier-card="pm-0"]').get_by_role('button', name='Eliminar cajero', exact=True),
                    visible_tab('cash-out'), page.locator('[data-still-open]')]:
        assert locator.bounding_box()['height'] >= 44
    page.set_viewport_size({'width': 390, 'height': 844})
    page.locator('#am-0-10000').focus()
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), 'Horizontal page overflow'
    page.screenshot(path='/tmp/ux-04-phone.png', full_page=True)
    # New interaction furniture is omitted from the familiar print layout.
    page.emulate_media(media='print')
    expect(page.locator('[data-entry-summary]')).not_to_be_visible()
    expect(page.locator('#am-0-10000')).to_have_value('2')
    page.emulate_media(media='screen')
    assert not errors, '\n'.join(errors)
    browser.close()
    print('PASS UX-04: Enter/Tab/reverse entry, no implicit save, Escape focus, roving/touch tabs, mounted inputs, EN/ES, 44px targets, keyboard-sized VisualViewport, phone overflow and print exclusion')
