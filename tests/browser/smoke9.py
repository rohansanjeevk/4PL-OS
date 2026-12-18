import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type=='error' and 'ERR_TUNNEL' not in m.text and errs.append('console: '+m.text[:300]))
        await pg.add_init_script("window.__GLOBE_STATIC = true;")
        await pg.clock.install()
        await pg.goto(BUNDLE + '')
        await pg.clock.run_for(1500)
        await pg.get_by_text('Generate 100 simulated shipments').click()
        await pg.clock.run_for(6000)
        await pg.goto(BUNDLE + '#globe'); await pg.clock.run_for(5000)
        await pg.evaluate("window.__globe && window.__globe.renderOnce(3.0)")
        await pg.clock.run_for(400)
        await pg.screenshot(path='g1.png'); print('S1', len(errs))
        print('headline', (await pg.locator('h1').first.inner_text()))
        # zoom in on India
        await pg.evaluate("window.__globe.flyTo(19, 74, 1.9); window.__globe.renderOnce(5.0)")
        await pg.clock.run_for(300); await pg.screenshot(path='g2.png')
        # trigger a strike at Rotterdam from the Radar page
        await pg.goto(BUNDLE + '#radar'); await pg.clock.run_for(2500)
        await pg.get_by_role('button', name='Trigger', exact=True).click()
        for step in range(1, 5):
            await pg.clock.run_for(4*60*1000)
            print('errs', len(errs), 'after', step*4, 'min:', await pg.locator('section button .font-medium').all_inner_texts())
        await pg.screenshot(path='r2.png'); print('S2', len(errs))
        print('incidents after trigger:', await pg.locator('section button .font-medium').all_inner_texts())
        await pg.goto(BUNDLE + '#globe'); await pg.clock.run_for(4000)
        await pg.evaluate("window.__globe.flyTo(46, 8, 2.6); window.__globe.renderOnce(7.0)")
        await pg.clock.run_for(300); await pg.screenshot(path='g3.png')
        # replay
        await pg.locator('input[type=range]').fill('-204'); await pg.clock.run_for(1500)
        await pg.evaluate("window.__globe.flyTo(17, 66, 4.5); window.__globe.renderOnce(9.0)")
        await pg.clock.run_for(300); await pg.screenshot(path='g4.png')
        print('replay headline', (await pg.locator('h1').first.inner_text()))
        await pg.goto(BUNDLE + '#exceptions'); await pg.clock.run_for(2500)
        await pg.select_option('select[aria-label=Rule]', 'RADAR'); await pg.clock.run_for(600)
        rows = pg.locator('main tbody tr, main [role=row]')
        await pg.screenshot(path='e1.png'); print('S5', len(errs))
        await pg.goto(BUNDLE + '#radar'); await pg.clock.run_for(2500)
        await pg.get_by_role('button', name='Score the last 60 days').click(); await pg.clock.run_for(20000)
        await pg.mouse.wheel(0, 2000); await pg.clock.run_for(500)
        await pg.screenshot(path='r3.png')
        print('errors', errs[:10])
        await b.close()
asyncio.run(main())
