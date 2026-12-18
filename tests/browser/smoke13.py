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
        await pg.goto(BUNDLE + ''); await pg.wait_for_timeout(1500)
        await pg.get_by_text('Generate 100 simulated shipments').click(); await pg.wait_for_timeout(5000)
        await pg.goto(BUNDLE + '#data'); await pg.wait_for_timeout(1000)
        await pg.get_by_role('button', name='Backfill 60 days of history (150 shipments)').click(); await pg.wait_for_timeout(9000)
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(2000)
        await pg.get_by_role('button', name='60 days').click()
        await pg.get_by_role('button', name='Emissions').click(); await pg.wait_for_timeout(800)
        await pg.screenshot(path='c1.png')
        await pg.select_option('select[aria-label=Client]', 'AUR'); await pg.get_by_role('button', name='Client report pack').click(); await pg.wait_for_timeout(800)
        txt = await pg.locator('article').inner_text()
        i = txt.find('Emissions from your freight'); print('report:', txt[i:i+330].replace('\n',' | '))
        await pg.goto(BUNDLE + '#shipments'); await pg.wait_for_timeout(1500)
        await pg.locator('tbody tr').first.click(); await pg.wait_for_timeout(800)
        print('detail carbon:', await pg.locator('text=tonne-km').first.inner_text())
        # orders: sample orders -> plan a load -> tender table
        await pg.goto(BUNDLE + '#orders'); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='c2.png')
        print('errors', errs[:8])
        await b.close()
asyncio.run(main())
