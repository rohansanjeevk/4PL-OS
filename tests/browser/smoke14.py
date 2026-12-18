import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type=='error' and 'ERR_TUNNEL' not in m.text and errs.append('console: '+m.text[:300]))
        await pg.goto(BUNDLE + '#orders'); await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Generate 12 sample orders').click(); await pg.wait_for_timeout(2500)
        await pg.locator('tbody input[type=checkbox]').first.check(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Plan load').first.click(); await pg.wait_for_timeout(600)
        await pg.get_by_role('button', name='Plan load').last.click(); await pg.wait_for_timeout(2500)
        await pg.screenshot(path='c3.png')
        heads = await pg.locator('th').all_inner_texts()
        print('has CO2e col:', 'CO2e' in heads)
        inp = pg.locator('input[placeholder="2500"]')
        if await inp.count():
            before = await pg.locator('tbody tr td:nth-child(2)').all_inner_texts()
            await inp.fill('20000'); await pg.wait_for_timeout(600)
            after = await pg.locator('tbody tr td:nth-child(2)').all_inner_texts()
            print('rank changed with carbon price:', before[:6] != after[:6])
            await pg.screenshot(path='c4.png')
        print('errors', errs[:8])
        await b.close()
asyncio.run(main())
