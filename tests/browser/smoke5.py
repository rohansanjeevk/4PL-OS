import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
import re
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
        await pg.goto(BUNDLE + '#audit'); await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Publish rate cards from current market quotes').click(); await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Simulate carrier invoices').click(); await pg.wait_for_timeout(2000)
        await pg.get_by_role('button', name='To review', exact=True).click(); await pg.wait_for_timeout(500); await pg.locator('ul button').nth(2).click(); await pg.wait_for_timeout(300)
        await pg.screenshot(path='audit.png')
        await pg.get_by_role('button', name=re.compile(r'^Dispute \d')).first.click(); await pg.wait_for_timeout(500)
        await pg.screenshot(path='dispute.png')
        await pg.get_by_role('button', name='Record dispute').click(); await pg.wait_for_timeout(800)
        await pg.get_by_role('button', name='Accruals', exact=True).click(); await pg.wait_for_timeout(600)
        await pg.screenshot(path='accruals.png')
        await pg.get_by_role('button', name='Rate cards', exact=False).click(); await pg.wait_for_timeout(600)
        await pg.screenshot(path='cards.png')
        print('errors', errs[:10])
        await b.close()
asyncio.run(main())
