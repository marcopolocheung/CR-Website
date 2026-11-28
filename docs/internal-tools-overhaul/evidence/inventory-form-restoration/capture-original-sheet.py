import json
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
ROOT=Path('/home/unusn/CR'); ART=ROOT/'docs/internal-tools-overhaul/evidence/inventory-form-restoration/screens'
with sync_playwright() as p:
 b=p.chromium.launch(headless=True)
 c=b.new_context(viewport={'width':1440,'height':1100},service_workers='block',reduced_motion='reduce')
 c.add_init_script('localStorage.setItem("cr-inventory",JSON.stringify({date:"2026-11-18",counts:{}}));window.print=()=>window.dispatchEvent(new Event("beforeprint"))')
 external=[]; errors=[]
 def guard(route):
  if urlparse(route.request.url).hostname in ('127.0.0.1','localhost'):route.continue_()
  else:external.append(route.request.url);route.abort()
 def api(route):
  u=urlparse(route.request.url);headers={'access-control-allow-origin':'*','access-control-allow-headers':'Authorization,Content-Type','access-control-allow-methods':'GET,PUT,OPTIONS'}
  if route.request.method=='OPTIONS':route.fulfill(status=204,headers=headers);return
  assert route.request.method=='GET' or u.path=='/api/auth/verify'
  body={'ok':True} if u.path=='/api/auth/verify' else {'rev':0,'sheets':None} if u.path.endswith('/list') else {'days':[{'date':f'2026-11-{day}','counts':{'fortune-cookies':{'inv':'1/2','order':'1'}},'updatedAt':f'2026-11-{day}T12:00:00Z'} for day in (17,16,15,14)]}
  route.fulfill(status=200,json=body,headers=headers)
 c.route('**/*',guard);c.route('http://127.0.0.1:8787/**',api)
 page=c.new_page();page.on('pageerror',lambda error:errors.append(str(error)))
 page.goto('http://127.0.0.1:3049/internal/inventory/');page.locator('#cashout-code').fill('synthetic-original-sheet');page.get_by_role('button',name='Unlock',exact=True).click()
 field=page.locator('#inventory-on-hand-fortune-cookies');expect(field).to_be_enabled();field.fill('1/2')
 page.get_by_role('button',name='CUP HOLDER: Enough',exact=True).click()
 expect(page.locator('#inventory-order-fortune-cookies')).to_have_value('1')
 assert page.locator('[data-count-id="cup-holder"]').evaluate('(node)=>getComputedStyle(node).backgroundColor')=='rgb(201, 201, 201)'
 count=page.locator('[data-count-id]').count()
 for width,name in ((1440,'original-sheet-desktop'),(375,'original-sheet-phone')):
  page.set_viewport_size({'width':width,'height':1100})
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
  page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(ART/(name+'.png')))
 page.set_viewport_size({'width':1440,'height':1100});page.locator('[data-print-full]').click();page.pdf(path=str(ART/'original-catalog-full.pdf'),format='Letter',print_background=False);page.evaluate('window.dispatchEvent(new Event("afterprint"))')
 assert not errors and not external
 (ART/'original-catalog.json').write_text(json.dumps({'fixture':'Built-in CR3 catalog; synthetic count fields and history only','items':count,'page_errors':errors,'external_attempts':external,'viewports':[1440,375]},indent=2))
 b.close()
print(f'PASS original catalog: {count} rows, gray shading, suggestion, bounded phone layout and full PDF')
