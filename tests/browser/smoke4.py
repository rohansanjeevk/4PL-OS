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
        await pg.goto(BUNDLE + '')
        await pg.wait_for_timeout(1200)
        await pg.get_by_text('Generate 100 simulated shipments').click()
        await pg.wait_for_timeout(5000)
        await pg.goto(BUNDLE + '#orders'); await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Generate 12 sample orders').click(); await pg.wait_for_timeout(1500)
        boxes = pg.locator('tbody input[type=checkbox]')
        await boxes.nth(0).check(); await pg.wait_for_timeout(200)
        await pg.screenshot(path='orders.png')
        await pg.get_by_role('button', name='Plan load').click(); await pg.wait_for_timeout(500)
        await pg.screenshot(path='plan.png')
        await pg.locator('[role=dialog] input[type=checkbox]').nth(1).check()
        await pg.get_by_role('button', name='Plan and start tendering').click(); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='load.png')
        await pg.get_by_role('button', name='Carrier scorecards').click(); await pg.wait_for_timeout(500)
        await pg.screenshot(path='carriers.png')
        print('errors', errs[:10])
        await b.close()
asyncio.run(main())
