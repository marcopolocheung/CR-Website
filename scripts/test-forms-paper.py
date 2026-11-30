"""The editable, read-only and printed forms copy the originals and keep every answer (synthetic data, loopback only).

Usage: python3 scripts/test-forms-paper.py http://127.0.0.1:3061 [--artifacts DIR]
The static export must be built with NEXT_PUBLIC_SCHEDULE_API=http://127.0.0.1:8787.
"""
import argparse
import json
import re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

args = argparse.ArgumentParser()
args.add_argument('base'); args.add_argument('--artifacts')
args = args.parse_args()
assert urlparse(args.base).hostname in ('127.0.0.1', 'localhost'), 'Local server required'
TOKEN = 'synthetic-paper-token'
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*'}
LONG = '\n'.join(f'Line {n:02}: synthetic words long enough to wrap at the edge of the sheet' for n in range(1, 31))
# Wording that must match the original files, and the stored fields each sheet must offer exactly once.
ORIGINAL = {
    'write-up': ['RECORD OF EMPLOYEE CORRECTIVE ACTION', 'MANAGER / SUPERVISOR', 'CONDUCT / BEHAVIOR', 'Type of Warning / Actions by Company :', "Incident Descriptions (Cont'd) :", 'OCT, 2025'],
    'injury-report': ['First Report of Injury', 'Date of Incidence:', 'Call Police', 'Witness (if any)', 'put into a ziplok bag and attach to this report', 'use the back as necessary', 'Revised 08/2017'],
    'customer-complaint': ['CUSTOMER COMPLAINT FORM', 'Shift Of Complaint :', 'Veggie Not Enough', 'Restroom Smell & Messy', 'Shift Manager Name :', 'REV A'],
    'payroll-change-request': ['Payroll Discrepancy / Change Information Request', 'Hour Short:', 'Full Name change has to submit copy of ID', '(W4 has to be filed in employee folder)', 'Office Approved'],
    'pay-rate-increase': ['APPLICATION FOR INCREASE IN SALARY / WAGES', 'CHINA ROSE #2', 'EMPLOYEE SSN :', 'FOR OFFICE USE ONLY', 'APPLICATION DENIED BY THE FOLLOWING :', 'CR / Nov, 2019'],
}
errors, external = [], []

def api(route):
    url = urlparse(route.request.url)
    if url.hostname not in ('127.0.0.1', 'localhost'): external.append(route.request.url); return route.abort()
    if url.port != 8787: return route.continue_()
    if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers=CORS)
    body = {'/api/auth/verify': {'ok': True}, '/api/writeups': {'writeUps': []}, '/api/forms': {'forms': []}}.get(url.path, {})
    route.fulfill(status=200, json=body, headers=CORS)

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    def sheet(kind, width=1440, touch=False):
        context = browser.new_context(viewport={'width': width, 'height': 1000}, has_touch=touch, is_mobile=touch, reduced_motion='reduce')
        context.route('**/*', api)
        page = context.new_page(); page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.base + '/internal/forms', wait_until='networkidle')
        page.locator(f'[data-forms-blank-new={kind}]').click()
        page.locator('#cashout-code:visible').fill(TOKEN); page.locator('#cashout-code:visible').press('Enter')
        page.locator('#form-draft-preparer').fill('Maria'); page.locator('#form-draft-store').select_option('CR2')
        page.get_by_role('dialog').locator('button[type=submit]').click()
        form = page.locator('[data-form-editor] [data-form-content]'); expect(form).to_be_visible()
        return context, page, form
    def stored(page):
        raw = page.evaluate("Object.entries(localStorage).filter(([k])=>k.startsWith('cr-internal-draft:')).map(([,v])=>v)")
        assert len(raw) == 1; form = json.loads(raw[0])['payload']['form']
        return form.get('fields', form)
    def shot(form, name):
        if args.artifacts:
            Path(args.artifacts).mkdir(parents=True, exist_ok=True); form.screenshot(path=f'{args.artifacts}/{name}.png')
    def flat(locator): return re.sub(r'\s+', ' ', locator.inner_text())

    for kind, wording in ORIGINAL.items():
        context, page, form = sheet(kind)
        for text in wording: assert text in flat(form), (kind, text, flat(form))
        # Every stored answer has one place on the sheet, and each control has its own name.
        missing = [key for key in stored(page) if form.locator(f'[id="form-field-{key}"]').count() != 1]
        assert not missing, (kind, missing)
        assert form.evaluate("f=>[...f.querySelectorAll('input,select,textarea')].every(e=>e.labels.length||e.ariaLabel)"), kind
        names = form.evaluate("f=>[...f.querySelectorAll('input,select,textarea')].map(e=>e.ariaLabel||e.labels[0].textContent.replace(' *','').trim())")
        if kind != 'customer-complaint': assert len(names) == len(set(names)), (kind, names)
        assert all(form.locator('img').evaluate_all('n=>n.map(i=>i.complete&&i.naturalWidth>100)')), kind
        # Fill every text box with its own value; none may end up in another field.
        expected = {}
        for element in form.locator('input:not([type=checkbox]):not([readonly]),textarea').all():
            key = element.get_attribute('id').removeprefix('form-field-')
            if key.startswith('location'): continue
            kind_of = element.get_attribute('type')
            value = {'date': '2026-10-06', 'time': '00:05'}.get(kind_of) or ('12.50' if element.get_attribute('inputmode') == 'decimal' else f'{key} answer')
            element.fill(value); expected[key] = value
        # The last long box gets a long answer, which must never be cut off.
        area = form.locator('textarea').first; area_key = area.get_attribute('id').removeprefix('form-field-')
        area.fill(LONG); expected[area_key] = LONG
        assert area.evaluate('e=>e.scrollHeight<=e.clientHeight+1'), (kind, 'long answer cut off')
        saved = stored(page); assert {key: saved[key] for key in expected} == expected, kind
        shot(form, kind)
        page.get_by_role('button', name='Review form', exact=True).click()
        review = page.locator('[data-form-review] [data-form-content]'); expect(review).to_be_visible()
        assert review.locator('input,select,textarea').count() == 0, kind
        for key, value in expected.items():
            shown = review.locator(f'[id="form-field-{key}"]').inner_text().strip()
            assert shown == {'2026-10-06': '10/06/2026', '00:05': '12:05 AM'}.get(value, value), (kind, key, shown)
        # Printing is English, complete and has no text boxes, even when the screen is Spanish.
        page.get_by_role('button', name='Español', exact=True).click()
        for text in wording: assert text not in flat(review) or text in ('REV A', 'OCT, 2025', 'CR / Nov, 2019', 'Revised 08/2017', 'CHINA ROSE #2'), (kind, text)
        page.emulate_media(media='print')
        paper = page.locator('[data-forms-print]'); expect(paper).to_be_visible()
        for text in wording: assert text in flat(paper), (kind, text)
        assert 'Line 30:' in paper.inner_text() and paper.locator('textarea,select,input:not([type=checkbox])').count() == 0, kind
        if kind != 'write-up': assert 'Prepared by' in paper.inner_text() and 'Maria' in paper.inner_text(), kind
        page.emulate_media(media='screen'); context.close()

    # Checkboxes save the original stored values, whatever the paper wording says.
    context, page, form = sheet('customer-complaint')
    for name in ('Veggie Not Enough', 'Restroom Smell & Messy', 'Incorrect Charges on Credit Card'): page.get_by_role('checkbox', name=name, exact=True).check()
    saved = stored(page)
    assert (saved['quantity'], saved['other'], saved['service']) == (['Vegetables not enough'], ['Restroom smells / messy'], ['Incorrect credit card charges']), saved
    page.get_by_role('checkbox', name='Veggie Not Enough', exact=True).press('Space'); assert stored(page)['quantity'] == []
    context.close()

    # One choice at a time; the three "Where" lines share one saved place that is never lost.
    context, page, form = sheet('injury-report')
    box = lambda name: form.get_by_role('checkbox', name=name, exact=True)
    box('Employee').check(); box('Others').check(); expect(box('Employee')).not_to_be_checked(); assert stored(page)['personType'] == 'Other'
    box('Others').uncheck(); assert stored(page)['personType'] == ''
    box('Call 911').check(); box('Call Police').check(); assert stored(page)['emergencyResponse'] == ['Called 911', 'Called police']
    where = lambda name: form.get_by_label(f'Where: {name}', exact=True)
    expect(form.get_by_label(re.compile('^Where: '))).to_have_count(3)
    where('Outside the Store').click(); page.keyboard.type('Back door')
    expect(where('Outside the Store')).to_be_focused(); expect(box('Outside the Store')).to_be_checked()
    place = lambda: (stored(page)['locationType'], stored(page)['location'])
    assert place() == ('Outside the store', 'Back door'), place()
    expect(where('Inside the Store')).to_have_count(0)
    box('Inside the Store').check(); expect(where('Inside the Store')).to_have_value('Back door'); assert place() == ('Inside the store', 'Back door')
    box('Inside the Store').uncheck(); assert place() == ('', 'Back door')
    expect(form.locator('#form-field-location')).to_have_value('Back door')
    # Missing answers show an error beside the line, and the summary link goes to it.
    page.get_by_role('button', name='Review form', exact=True).click()
    expect(form.locator('#form-field-employee')).to_be_focused()
    for key in ('employee', 'incidentDate', 'description'):
        expect(form.locator(f'#form-field-{key}')).to_have_attribute('aria-invalid', 'true'); expect(form.locator(f'#form-field-{key}-error')).to_be_visible()
    context.close()

    # The SSN line exists only for handwriting: there is nothing to type into and nothing stored.
    context, page, form = sheet('pay-rate-increase')
    assert form.get_by_label(re.compile('SSN')).count() == 0 and not any('ssn' in key.lower() for key in stored(page))
    form.locator('#form-field-payBasis').select_option('Hourly'); assert stored(page)['payBasis'] == 'Hourly'
    context.close()

    # Phones: English and Spanish fit without sideways scrolling, with finger-sized targets, even with doubled text.
    for kind in ORIGINAL:
        for width, size in ((390, '100%'), (320, '200%')):
            context, page, form = sheet(kind, width, touch=True)
            page.get_by_role('button', name='Español', exact=True).click()
            page.evaluate('size=>{document.documentElement.style.fontSize=size}', size)
            form.locator('textarea').first.fill(LONG); page.wait_for_timeout(100)
            assert page.evaluate('document.documentElement.scrollWidth') <= width, (kind, width, size)
            small = form.evaluate("f=>[...f.querySelectorAll('input:not([type=checkbox]),select,textarea,label:has([type=checkbox])')].map(e=>[e.id||e.textContent,e.getBoundingClientRect().height]).filter(([,h])=>h<42)")
            assert not small, (kind, width, small)
            assert form.locator('textarea').evaluate_all('n=>n.every(e=>e.scrollHeight<=e.clientHeight+1)'), (kind, width, 'cut off')
            shot(form, f'{kind}-es-{width}'); context.close()

    assert not errors, errors
    assert not external, external
    browser.close()
print('PASS original wording and logos; every answer saved, reviewed and printed; stored choices unchanged; one place for three Where lines; inline errors; no SSN entry; phone, Spanish and doubled text')
