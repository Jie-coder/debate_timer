"""Settings UI: npm run build, then python scripts/e2e-settings.py.
Requires Python Playwright with Chromium; CHROME_BIN can override the browser.
No external requests, voting service, credentials or saved profile are used.
"""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import os
import re

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]
THEMES = ['neo', 'arena', 'academy', 'soft', 'broadcast', 'terminal', 'poster', 'flip']


class Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def contrast(a, b):
    def luma(css):
        channels = [int(x)/255 for x in re.findall(r'\d+', css)[:3]]
        return sum(w * (x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4)
                   for w, x in zip((.2126, .7152, .0722), channels))
    x, y = sorted((luma(a), luma(b)))
    return (y + .05) / (x + .05)


def run(browser, url, width, height):
    with browser.new_context(viewport={'width': width, 'height': height},
                             has_touch=width < 900, reduced_motion='reduce') as ctx:
        ctx.route('**/*', lambda r: r.continue_() if r.request.url.startswith(('http://127.0.0.1:', 'file:'))
                  and not r.request.url.endswith('/config.js') else r.abort())
        page = ctx.new_page()
        errors = []
        page.on('pageerror', lambda e: errors.append(str(e)))
        page.set_default_timeout(3500)
        page.goto(url)
        find = page.locator
        press = page.keyboard.press

        def jump(target):
            find('[data-jump="' + target + '"]').click()
            heading = find('#' + target)
            expect(heading).to_be_focused()
            assert heading.bounding_box()['y'] >= find('.settings-head').bounding_box()['height'] - 1
            expect(heading).to_be_in_viewport()

        if width > 900:
            expect(find('.wordmark')).to_have_text("JIE'S DEBATE TIMER")
            find('#coverMatchStage').fill('校际决赛')
            find('#btnShortcuts').click()
            expect(find('#shortcutPanel')).to_be_visible()
            press('Escape')
        find('#btnNext').click()
        find('#btnSettings').click()
        expect(find('#drawerClose')).to_be_focused()
        press('Shift+Tab')
        expect(find('#showShortcuts')).to_be_focused()
        press('Tab')
        expect(find('#drawerClose')).to_be_focused()
        jump('appearanceSettings')
        accents = set()
        for theme in THEMES:
            selected = find('#themeGroup [data-theme="' + theme + '"]')
            selected.click()
            expect(selected).to_have_attribute('aria-pressed', 'true')
            expect(find('#themeGroup [aria-pressed=true]')).to_have_count(1)
            assert find('#drawer').evaluate('el => el.scrollWidth <= el.clientWidth')
            assert find('#stagesList .stage-name-input').nth(1).evaluate('el => el.clientWidth >= 65')
            thumb, track, label, foreground = page.evaluate("""() => {
              const sw = document.getElementById('swSound');
              const active = getComputedStyle(document.querySelector('#themeGroup .active'));
              return [getComputedStyle(sw,'::after').backgroundColor, getComputedStyle(sw).backgroundColor,
                      active.backgroundColor, active.color];
            }""")
            assert track == label and contrast(track, thumb) >= 3 and contrast(label, foreground) >= 4.5
            accents.add((track, thumb))
            expect(find('#resetBackground')).to_be_disabled()
            if width > 900:
                find('#chooseBackground').hover()
                assert find('#chooseBackground').evaluate('el => getComputedStyle(el).outlineStyle') != 'none'
        assert len(accents) == len(THEMES)
        expect(find('#timeDisplay .flap-digit')).to_have_count(4)
        if width > 900:
            press('Escape')
            with page.expect_popup() as popup:
                find('#btnProjector').click()
            audience = popup.value
            expect(audience.locator('.projector-wordmark')).to_have_text("JIE'S DEBATE TIMER")
            expect(audience.locator('#match')).to_have_text('校际决赛')
            for value, key, shown, color in [
                ('42', 'Escape', '03:00', 'rgb(248, 237, 218)'),
                ('11', 'Enter', '00:11', 'rgb(248, 237, 218)'),
                ('10', 'Enter', '00:10', 'rgb(255, 184, 107)'),
            ]:
                find('#timeDisplay').click()
                page.keyboard.type(value)
                press(key)
                for face in (find('#timeDisplay'), audience.locator('#projectorTime')):
                    expect(face).to_have_text(shown)
                    expect(face.locator('.flap-digit')).to_have_count(4)
                    expect(face).to_have_css('color', color)
            find('#btnSettings').click()
            jump('appearanceSettings')
            find('.chip[data-theme=neo]').click()
            expect(find('#timeDisplay .flap-digit')).to_have_count(0)
            expect(audience.locator('#projectorTime .flap-digit')).to_have_count(0)
            expect(audience.locator('#projectorTime')).to_have_text('00:10')
            audience.close()
            find('.chip[data-theme=flip]').click()
        jump('soundSettings')
        press('Tab')
        expect(find('#swSound')).to_be_focused()
        expect(find('#swSound')).to_have_css('outline-style', 'solid')
        for switch in ('swSound', 'swTick', 'swAutoFlow'):
            button = find('#' + switch)
            original = button.get_attribute('aria-checked')
            button.press('Space')
            assert button.get_attribute('aria-checked') != original
            button.press('Enter')
            expect(button).to_have_attribute('aria-checked', original)
        expect(find('#drawerClose')).to_be_in_viewport()
        find('#showShortcuts').click()
        expect(find('#shortcutPanel')).to_be_visible()
        press('Tab')
        expect(find('#shortcutPanel button')).to_be_focused()
        press('Escape')
        expect(find('#shortcutPanel')).to_be_hidden()
        expect(find('#btnSettings')).to_have_attribute('aria-expanded', 'true')
        jump('stageSettings')
        duration = find('.stage-dur-input').nth(1)
        duration.fill('120')
        press('Escape')
        expect(find('#btnSettings')).to_be_focused()
        press('3')
        expect(find('#timeDisplay')).to_have_text('02:00')
        find('#btnStart').click()
        find('#btnSettings').click()
        jump('presetSettings')
        find('.preset-item-builtin [data-action=load]').first.click()
        expect(find('#settingsNotice')).to_contain_text('正在计时')
        expect(find('#timeDisplay')).not_to_have_text('02:00', timeout=3000)
        jump('stageSettings')
        expect(duration).to_have_value('120')
        expect(find('#settingsNotice')).to_be_empty()
        find('#drawerClose').click()
        find('#btnStart').click()
        find('#btnSettings').click()
        jump('presetSettings')
        find('.preset-item-builtin').filter(has_text='雅哲杯').get_by_text('套用').click()
        jump('appearanceSettings')
        expect(find('#poolSize')).to_be_visible()
        assert find('#drawer').evaluate('el => el.scrollWidth <= el.clientWidth')
        assert not errors, errors
        print('PASS', url.split(':')[0], width, height, 'all themes')


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Quiet, directory=ROOT)) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever, daemon=True).start()
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROME_BIN'), args=['--disable-gpu'])
        for url in (f'http://127.0.0.1:{server.server_port}/index.html', (ROOT/'dist/debate-timer.single.html').as_uri()):
            for size in [(1280, 720), (390, 844), (320, 568), (844, 390)]:
                run(browser, url, *size)
        browser.close()
        server.shutdown()
