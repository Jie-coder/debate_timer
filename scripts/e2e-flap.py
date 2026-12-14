"""Run npm run build, then python scripts/e2e-flap.py (Python Playwright + Chromium).
Set CHROME_BIN to override the browser executable. No external requests.
"""
from pathlib import Path
import os
from playwright.sync_api import expect, sync_playwright

ENTRY = (Path(__file__).resolve().parents[1] / 'dist/debate-timer.single.html').as_uri()
WATCH = """id => {
  const el = document.getElementById(id);
  window.flapEvents = [];
  new MutationObserver(records => {
    for (const record of records) {
      for (const node of record.addedNodes) {
        if (node.nodeType !== 1 || !node.classList.contains('flap-motion')) continue;
        const tile = node.parentElement;
        window.flapEvents.push({
          second: Number(el.dataset.flapSecond),
          index: Array.from(el.children).indexOf(tile),
          char: tile.textContent,
          faces: Array.from(node.children, e => e.dataset.digit),
          animations: node.getAnimations({subtree: true}).map(a => Math.round(a.effect.getTiming().duration))
        });
      }
    }
  }).observe(el, {subtree: true, childList: true});
}"""


def prepare(browser, reduced):
    ctx = browser.new_context(viewport={'width': 1280, 'height': 720}, reduced_motion=reduced)
    ctx.route('http**', lambda route: route.abort())
    host = ctx.new_page()
    host.goto(ENTRY)
    host.locator('#btnSettings').click()
    host.get_by_role('button', name='翻牌钟', exact=True).click()
    host.locator('#drawerClose').click()
    host.locator('#btnNext').click()
    expect(host.locator('#timeDisplay')).to_have_text('03:00')
    with host.expect_popup() as event:
        host.locator('#btnProjector').click()
    projector = event.value
    expect(projector.locator('#projectorTime')).to_have_text('03:00')
    host.evaluate(WATCH, 'timeDisplay')
    projector.evaluate(WATCH, 'projectorTime')
    return ctx, host, projector


with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=os.getenv('CHROME_BIN'))
    ctx, host, projector = prepare(browser, 'no-preference')
    host.locator('#btnStart').click()
    for page, clock in [(host, '#timeDisplay'), (projector, '#projectorTime')]:
        page.wait_for_function('window.flapEvents.some(x => x.second === 178)')
        flips = page.evaluate('window.flapEvents')
        assert sorted(f['index'] for f in flips if f['second'] == 179) == [1, 3, 4], flips
        last = [f for f in flips if f['second'] == 178]
        assert len(last) == 1 and last[0]['index'] == 4 and last[0]['char'] == '8', last
        assert last[0]['faces'] == ['9', '9', '8'] and sorted(last[0]['animations']) == [150, 150, 150], last
        expect(page.locator(clock + ' .flap-motion')).to_have_count(0)
    host.locator('#btnStart').click()
    ctx.close()
    ctx, host, projector = prepare(browser, 'reduce')
    host.locator('#btnStart').click()
    for page, clock in [(host, '#timeDisplay'), (projector, '#projectorTime')]:
        expect(page.locator(clock)).not_to_have_text('03:00')
        assert page.evaluate('window.flapEvents') == []
        expect(page.locator(clock + ' .flap-motion')).to_have_count(0)
    ctx.close()
    browser.close()
print('Normal and reduced motion passed on host and projector; rollover animates changed digits only.')
