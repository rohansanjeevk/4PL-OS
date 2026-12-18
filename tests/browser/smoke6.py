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
        await pg.goto(BUNDLE + '#data'); await pg.wait_for_timeout(1000)
        await pg.get_by_role('button', name='Backfill 60 days of history (150 shipments)').click(); await pg.wait_for_timeout(9000)
        await pg.goto(BUNDLE + '#audit'); await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Publish rate cards from current market quotes').click(); await pg.wait_for_timeout(2500)
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(2500)
        await pg.get_by_role('button', name='60 days').click(); await pg.wait_for_timeout(800)
        await pg.screenshot(path='an1.png')
        await pg.mouse.move(400, 330); await pg.wait_for_timeout(300)
        await pg.screenshot(path='an1h.png')
        await pg.mouse.wheel(0, 700); await pg.wait_for_timeout(500)
        await pg.screenshot(path='an2.png')
        await pg.select_option('select[aria-label=Client]', 'KES'); await pg.get_by_role('button', name='Client report pack').click(); await pg.wait_for_timeout(800)
        await pg.screenshot(path='an3.png')
        print('errors', errs[:10])
        await b.close()
asyncio.run(main())
