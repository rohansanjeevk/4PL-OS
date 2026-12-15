import os
BUNDLE = 'file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'bundle.html'))
# Demurrage and detention: clocks, ranking, the free-time exception, recording an empty return.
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
        await pg.goto(BUNDLE + '#audit'); await pg.wait_for_timeout(900)
        await main_.get_by_role('button', name='Demurrage and detention').click(); await pg.wait_for_timeout(700)
        say('tiles, default terms:', (await main_.locator('.grid').first.inner_text()).replace('\n', ' ')[:300])
        say('default-terms note:', await main_.get_by_text('default terms (4 free days').count() > 0)
        await main_.get_by_role('button', name='Rate cards').click(); await pg.wait_for_timeout(400)
        await main_.get_by_role('button', name='Publish rate cards from current market quotes').click(); await pg.wait_for_timeout(3000)
        await main_.get_by_role('button', name='Demurrage and detention').click(); await pg.wait_for_timeout(900)
        say('tiles, rate-card terms:', (await main_.locator('.grid').first.inner_text()).replace('\n', ' ')[:300])
        say('tab label:', await main_.get_by_role('button', name='Demurrage and detention').inner_text())
        n = await main_.locator('tbody tr').count()
        say('running rows:', n, '| first:', (await main_.locator('tbody tr').first.inner_text()).replace('\n', ' ').replace('\t', ' | ')[:300] if n else '')
        await pg.screenshot(path='d1.png')
        out = main_.get_by_role('button', name='Empty returned')
        k = await out.count()
        say('boxes out with a detention clock:', k)
        if k:
            await out.first.click(); await pg.wait_for_timeout(900)
            say('after recording a return:', await main_.get_by_role('button', name='Empty returned').count(), 'left')
        closed = main_.get_by_role('button').filter(has_text='Closed with charges')
        say('closed tab:', await closed.inner_text()); await closed.click(); await pg.wait_for_timeout(400)
        await pg.goto(BUNDLE + '#exceptions'); await pg.wait_for_timeout(900)
        txt = await main_.inner_text()
        say('free-time exceptions listed:', txt.count('Free time at') + txt.count('Demurrage running') + txt.count('Detention running'))
        await pg.goto(BUNDLE + '#audit'); await pg.wait_for_timeout(700)
        say('invoices tab still works:', (await main_.inner_text())[:60].replace('\n', ' '))
        say('errors', errs[:6])
        await b.close()
asyncio.run(main())
