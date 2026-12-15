import os
BUNDLE = 'file://' + os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'bundle.html'))
# Value delivered: overbilling measured from simulated invoices, warnings counted, hours from stated minutes.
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
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(900)
        await main_.get_by_role('button', name='Value delivered').click(); await pg.wait_for_timeout(600)
        say('before any invoices:', (await main_.locator('h2').first.inner_text())[:120])
        await pg.goto(BUNDLE + '#audit'); await pg.wait_for_timeout(700)
        await main_.get_by_role('button', name='Publish rate cards from current market quotes').click(); await pg.wait_for_timeout(3000)
        await main_.get_by_role('button', name='Simulate carrier invoices').click(); await pg.wait_for_timeout(4000)
        say('audit after simulating:', (await main_.get_by_role('button').filter(has_text='Invoices').first.inner_text()), '| rows', await main_.locator('tbody tr').count())
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(900)
        await main_.get_by_role('button', name='Value delivered').click(); await pg.wait_for_timeout(700)
        say('headline:', (await main_.locator('h2').first.inner_text())[:200])
        say('tiles:', (await main_.locator('.grid').first.inner_text()).replace('\n', ' ')[:260])
        say('overbilling rows open by default:', await main_.locator('section').first.locator('tbody tr').count())
        await pg.screenshot(path='v1.png')
        for name in ['Delay cost avoided by approved plans', 'Early warnings raised', 'Manual work replaced']:
            await main_.locator('section').get_by_role('button').filter(has_text=name).click(); await pg.wait_for_timeout(250)
        h0 = (await main_.locator('.grid button').nth(3).inner_text()).replace('\n', ' ')
        await main_.get_by_label('Minutes to check one invoice').fill('30'); await pg.wait_for_timeout(300)
        h1 = (await main_.locator('.grid button').nth(3).inner_text()).replace('\n', ' ')
        say('hours at 12 min:', h0[-8:], '| at 30 min:', h1[-8:])
        await main_.get_by_label('Client').select_option(index=1); await pg.wait_for_timeout(500)
        say('one client:', (await main_.locator('.grid').first.inner_text()).replace('\n', ' ')[:200])
        say('errors', errs[:6])
        await b.close()
asyncio.run(main())
