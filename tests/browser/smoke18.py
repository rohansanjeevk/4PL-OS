import os
BUNDLE = 'file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'bundle.html'))
# Analytics, Explain tab: why a figure moved, and where the hours go.
import asyncio
from playwright.async_api import async_playwright

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width': 1440, 'height': 1000})
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
        pg.on('console', lambda m: m.type == 'error' and 'ERR_' not in m.text and errs.append('console: ' + m.text[:200]))
        await pg.add_init_script("window.__GLOBE_STATIC = true;")
        await pg.goto(BUNDLE); await pg.wait_for_timeout(1500)
        say = lambda *a: print(*a, flush=True)
        main_ = pg.locator('main')
        await pg.get_by_role('button', name='Guided demo').click(); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Load the demo data').click(); await pg.wait_for_timeout(14000)
        await pg.get_by_role('button', name='Exit the guided demo').click()
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(1000)
        await main_.get_by_role('button', name='Why did it move?').first.click(); await pg.wait_for_timeout(900)
        say('opened from the tile:', await main_.get_by_label('Figure to explain').input_value())
        say('sentence:', (await main_.locator('section').first.locator('p').first.inner_text())[:230])
        say('verdict:', (await main_.locator('section').first.locator('p').nth(1).inner_text())[:120])
        if await main_.get_by_role('button', name='Show the split anyway').count():
            await main_.get_by_role('button', name='Show the split anyway').click(); await pg.wait_for_timeout(300)
        say('driver rows:', await main_.locator('section').first.locator('tbody tr').count())
        await pg.screenshot(path='e1.png')
        for mid in ['delay', 'shipments', 'co2', 'intensity', 'exceptions', 'weight', 'costPerKg', 'cost', 'onTime']:
            await main_.get_by_label('Figure to explain').select_option(mid); await pg.wait_for_timeout(250)
            if await main_.get_by_role('button', name='Show the split anyway').count():
                await main_.get_by_role('button', name='Show the split anyway').click(); await pg.wait_for_timeout(150)
        for d in ['client', 'lane', 'carrier', 'mode', 'trade', 'origin', 'destination', 'auto']:
            await main_.get_by_label('Split by').select_option(d); await pg.wait_for_timeout(200)
        lanes = await main_.get_by_label('Lane').locator('option').count()
        say('lanes offered:', lanes, '| stage rows:', await main_.locator('[aria-label="Hours by stage of the journey, actual against planned"] > div').count() - 1)
        say('stage sentence:', (await main_.locator('section').nth(1).locator('p').first.inner_text())[:220])
        await main_.get_by_label('Lane').select_option('*'); await pg.wait_for_timeout(300)
        await main_.get_by_label('Lane').select_option(index=1); await pg.wait_for_timeout(300)
        await pg.screenshot(path='e2.png', full_page=False)
        await pg.evaluate("document.querySelector('main .overflow-y-auto').scrollTo(0, 99999)"); await pg.wait_for_timeout(300)
        await pg.screenshot(path='e3.png')
        for r in ['60 days', '90 days', 'Month to date', 'Last 30 days']:
            await main_.get_by_role('button', name=r).click(); await pg.wait_for_timeout(350)
        await pg.goto(BUNDLE + '#tower'); await pg.wait_for_timeout(500)
        say('errors', errs[:6])
        await b.close()
asyncio.run(main())
