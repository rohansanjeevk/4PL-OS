import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg = await b.new_page(viewport={'width':1280,'height':760})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type in ('error','warning') and 'ERR_TUNNEL' not in m.text and errs.append(m.type+': '+m.text[:300]))
        await pg.goto(BUNDLE + '#globe')
        await pg.wait_for_timeout(7000)
        await pg.mouse.move(600, 400); await pg.mouse.down(); await pg.mouse.move(700, 430, steps=5); await pg.mouse.up()
        await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Replay 14 days').click(); await pg.wait_for_timeout(5000)
        await pg.screenshot(path='g5.png')
        fps = await pg.evaluate("new Promise(r=>{let n=0;const t0=performance.now();function f(){n++; if(performance.now()-t0<2000) requestAnimationFrame(f); else r(n/2)}; requestAnimationFrame(f)})")
        print('fps (software GL)', fps, 'errors', errs[:8])
        # narrow viewport
        await pg.set_viewport_size({'width':420,'height':760}); await pg.wait_for_timeout(1500)
        await pg.screenshot(path='g6.png')
        await b.close()
asyncio.run(main())
