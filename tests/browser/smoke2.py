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
        await pg.screenshot(path='tower2.png')
        await pg.goto(BUNDLE + '#network'); await pg.wait_for_timeout(2500)
        await pg.screenshot(path='net2.png')
        await pg.goto(BUNDLE + '#data'); await pg.wait_for_timeout(2000)
        await pg.screenshot(path='data2.png', full_page=True)
        await pg.keyboard.press('Control+k'); await pg.keyboard.type('MAEU'); await pg.wait_for_timeout(500)
        await pg.screenshot(path='pal.png')
        print('errors', errs[:10])
        await b.close()
asyncio.run(main())
