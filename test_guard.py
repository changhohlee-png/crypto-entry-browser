from playwright.sync_api import sync_playwright
from pathlib import Path
import http.server,threading,os
server=http.server.ThreadingHTTPServer(('127.0.0.1',0),http.server.SimpleHTTPRequestHandler)
threading.Thread(target=server.serve_forever,daemon=True).start()
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.getenv('CHROME'),args=['--no-sandbox'])
 c=b.new_context(viewport={'width':390,'height':844})
 c.add_init_script("Date.now=()=>Date.UTC(2026,11,20,16)+Number(localStorage.getItem('offset')||0)*60000")
 p=c.new_page();p.set_default_timeout(3000)
 errors=[]
 p.on('pageerror',lambda e:errors.append(str(e)));p.on('dialog',lambda d:d.accept())
 p.goto('http://127.0.0.1:%s/'%server.server_port)
 print(errors,p.inner_text('body')[:300]);print('width',p.evaluate('document.body.scrollWidth'))
 p.screenshot(path='/tmp/mobile.png')
 p.fill('#price','45');p.fill('#stopPx','44.8')
 print(p.inner_text('#desk .ticket'));assert p.inner_text('#units')=='6.83 SOXL'
 p.fill('#held','50');assert '43.17' in p.inner_text('#room')
 p.select_option('#dir','-1');assert '—' in p.inner_text('#units')
 p.fill('#stopPx','45.2');assert '6.83' in p.inner_text('#units')
 p.fill('#price','0');assert '—' in p.inner_text('#units')
 p.select_option('#source','demo');p.click('#connect');print(p.inner_text('#signals'))
 assert p.locator('#tf60').count()==0;p.click('#tf15');p.click('#tf5')
 p.click('[data-tab=backtest]');p.click('#btBtn');print(p.inner_text('#btStatus'),p.inner_text('#btTable')[:120])
 assert 'EMA 3/9' in p.inner_text('#btTable')
 p.click("[data-tab=detail]");p.select_option("#source","live")
 t=c.new_page();t.goto(p.url)
 def log(v,amt='1.22'):
  p.click('#record');p.select_option('#outcome',str(v))
  if v:p.fill('#amount',amt)
  p.click('#settle .primary')
 def advance(m):
  p.evaluate("m=>localStorage.setItem('offset',Number(localStorage.offset||0)+m)",m);p.reload()
 def saved():return p.evaluate("JSON.parse(localStorage['entry.guard.3'])")
 p.fill("#price","45");p.fill("#stopPx","45.20")
 p.click('#begin');p.reload();assert not p.is_visible('#workspace')
 p.fill("#lastClose","44");p.fill("#lastAtr","0.1");p.click("#tighten");assert saved()["plan"]["trail"]==44.30
 p.fill("#lastClose","44.1");p.click("#tighten");assert saved()["plan"]["trail"]==44.30
 for m in [5,15,30]:
  log(-1);p.reload();assert not p.is_visible('#workspace') and not t.is_visible('#workspace')
  assert saved()['until']-p.evaluate('Date.now()')==m*60000
  advance(m);assert p.is_visible('#workspace')
 log(0);assert '3' in p.inner_text('#streak')
 log(1);assert '0' in p.inner_text('#streak') and not p.is_visible('#workspace')
 advance(1440);assert p.is_visible('#workspace')
 p.click('#guard summary');p.select_option('#profile','strict')
 log(-1,'7');assert saved()['until']-p.evaluate('Date.now()')==86400000
 advance(1440);log('liq');assert saved()['until']-p.evaluate('Date.now()')==86400000
 print(errors);assert not errors
 print('PASS')
 b.close()
