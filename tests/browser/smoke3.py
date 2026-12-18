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
        await pg.goto(BUNDLE + '#intake'); await pg.wait_for_timeout(2000)
        await pg.get_by_role('button', name='Import a file').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Ocean (DCSA)').click(); await pg.wait_for_timeout(600)
        await pg.screenshot(path='imp.png')
        await pg.get_by_role('button', name='Send').click(); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='review.png')
        await pg.get_by_role('button', name='Post').first.click(); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='posted.png')
        await pg.get_by_role('button', name='Read email').click(); await pg.wait_for_timeout(300)
        await pg.get_by_role('button', name='Use a sample carrier email').click(); await pg.get_by_role('button', name='Extract events').click(); await pg.wait_for_timeout(800)
        await pg.screenshot(path='email.png')
        await pg.goto(BUNDLE + '#exceptions'); await pg.wait_for_timeout(2000)
        await pg.get_by_role('button', name='Draft escalation').first.click(); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Draft with Claude').click(); await pg.wait_for_timeout(800)
        await pg.screenshot(path='esc.png')
        print('errors', errs[:10])
        await b.close()
asyncio.run(main())
