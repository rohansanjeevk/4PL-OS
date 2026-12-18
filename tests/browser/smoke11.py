import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type=='error' and 'ERR_TUNNEL' not in m.text and errs.append('console: '+m.text[:300]))
        await pg.add_init_script("window.__GLOBE_STATIC = true;")
        await pg.goto(BUNDLE + '')
        await pg.wait_for_timeout(1500)
        await pg.get_by_text('Generate 100 simulated shipments').click()
        await pg.wait_for_timeout(6000)
        await pg.goto(BUNDLE + '#twin'); await pg.wait_for_timeout(4000)
        print('outlook:', await pg.locator('h1').first.inner_text())
        await pg.screenshot(path='t1.png')
        await pg.get_by_role('button', name='Nhava Sheva strike, starting now').click(); await pg.wait_for_timeout(2000)
        print('scenario:', await pg.locator('h1').first.inner_text())
        await pg.screenshot(path='t2.png')
        await pg.get_by_role('button', name='Score the twin').click(); await pg.wait_for_timeout(6000)
        await pg.mouse.wheel(0, 3000); await pg.wait_for_timeout(500)
        await pg.screenshot(path='t3.png')
        await pg.goto(BUNDLE + '#data'); await pg.wait_for_timeout(1200)
        await pg.mouse.wheel(0, 5000); await pg.wait_for_timeout(500)
        await pg.screenshot(path='t4.png')
        print('errors', errs[:8])
        await b.close()
asyncio.run(main())
