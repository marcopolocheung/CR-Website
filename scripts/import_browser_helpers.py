"""Shared acceptance helpers for explicit source-replacement confirmation."""
import re
from playwright.sync_api import expect
import cash_sheet_steps as steps

STAGES = ['files', 'review', 'report']
BACK = {'review': re.compile('^(Edit sheet|Editar hoja)$'), 'report': re.compile('^(Back to Review|Volver a Revisión)$')}

def go_to_stage(page, kind, prefix, stage):
    """Use the sheet's own Review, Accept, Edit and Back buttons, one step at a time."""
    sheet = page.locator(f'[data-{kind}-stage]')
    for _ in STAGES:
        now = sheet.get_attribute(f'data-{kind}-stage')
        if now == stage: break
        if STAGES.index(stage) > STAGES.index(now): page.locator(f'#{prefix}-' + ('prepare' if now == 'files' else 'accept')).click()
        else: sheet.get_by_role('button', name=BACK[now]).filter(visible=True).click()
        expect(sheet).not_to_have_attribute(f'data-{kind}-stage', now)
    expect(sheet).to_have_attribute(f'data-{kind}-stage', stage)

def confirm_replacement(page):
    dialog = page.get_by_role('dialog')
    expect(dialog).to_be_visible()
    dialog.locator('button').last.click()

def set_source(page, selector, payload):
    control = page.locator(selector)
    replacement = control.get_attribute('data-has-file') == 'true'
    if str(selector).startswith('#sc-file') and page.locator('#sales-review-title').count():
        replacement = True
    control.set_input_files(payload)
    if replacement:
        confirm_replacement(page)

def hours_stage(page, stage):
    go_to_stage(page, 'hours', 'hc', stage)

def hours_review(page, details=False):
    if page.locator('[data-hours-stage]').count() and page.locator('[data-hours-stage]').get_attribute('data-hours-stage') != 'review':
        page.locator('#hc-prepare').click()
    if details:
        steps.show(page, '[data-hours-checks]'); steps.show(page, '#hours-source-details')

def hours_report(page):
    if page.locator('[data-hours-stage]').count() and page.locator('[data-hours-stage]').get_attribute('data-hours-stage') != 'report':
        page.locator('#hc-accept').click()
        expect(page.locator('[data-hours-stage]')).to_have_attribute('data-hours-stage', 'report')

def hours_copies(page):
    detail=page.locator('[data-hours-copies]')
    if detail.get_attribute('open') is None:
        detail.locator(':scope > summary').click()

def sales_stage(page, stage):
    go_to_stage(page, 'sales', 'sc', stage)

def sales_report(page):
    if page.locator('[data-sales-stage]').count() and page.locator('[data-sales-stage]').get_attribute('data-sales-stage') != 'report':
        page.locator('#sc-accept').click()
        expect(page.locator('[data-sales-stage]')).to_have_attribute('data-sales-stage', 'report')
