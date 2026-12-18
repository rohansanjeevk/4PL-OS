import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
SHOTS = os.environ.get('SHOTS', '')
# Process map: the flow diagram draws, a path and a connection can be selected to list their shipments,
# filters narrow it, and leaving the plan is counted per carrier.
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
        shot = lambda name: pg.screenshot(path=os.path.join(SHOTS, name)) if SHOTS else pg.wait_for_timeout(1)
        main_ = pg.locator('main')
        await pg.get_by_role('button', name='Guided demo').click(); await pg.wait_for_timeout(400)
        await pg.get_by_role('button', name='Load the demo data').click(); await pg.wait_for_timeout(14000)
        await pg.get_by_role('button', name='Exit the guided demo').click()
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(900)
        await main_.get_by_role('button', name='Process map').click(); await pg.wait_for_timeout(900)
        say('headline:', (await main_.locator('h2').first.inner_text())[:220])
        svg = main_.locator('svg[role="img"]')
        say('drawn:', await svg.locator('[data-node]').count(), 'steps,', await svg.locator('[data-edge]').count(), 'connections |', (await svg.get_attribute('aria-label'))[:90])
        await shot('p1.png')
        # steps never overlap
        boxes = await svg.locator('[data-node] rect').evaluate_all("els => els.map(e => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; })")
        clash = sum(1 for i, a in enumerate(boxes) for c in boxes[i + 1:] if a[0] < c[0] + c[2] and c[0] < a[0] + a[2] and a[1] < c[1] + c[3] and c[1] < a[1] + a[3])
        say('overlapping steps:', clash, '| widest point of the drawing', round(max(x[0] + x[2] for x in boxes)), 'px of', 1440)
        # hover a connection, then a step
        await svg.locator('[data-edge]').first.hover(force=True); await pg.wait_for_timeout(200)
        say('hover connection:', (await main_.get_by_test_id('process-readout').inner_text())[:230])
        await svg.locator('[data-node]').nth(3).hover(); await pg.wait_for_timeout(200)
        say('hover step:', (await main_.get_by_test_id('process-readout').inner_text())[:160])
        # every path, then colour by time over plan
        for name in ['Most paths', 'Every path']:
            await main_.get_by_role('button', name=name).click(); await pg.wait_for_timeout(400)
            say(name + ':', await svg.locator('[data-edge]').count(), 'connections,', await svg.locator('[data-node]').count(), 'steps')
        await shot('p2.png')
        await main_.get_by_label('What the colour of a connection shows').select_option('over'); await pg.wait_for_timeout(300)
        await shot('p3.png')
        await main_.get_by_role('button', name='Main paths').click(); await pg.wait_for_timeout(300)
        # select a path: it is traced on the map and its shipments are listed
        rows = main_.locator('section').filter(has_text='The paths taken').locator('tbody tr')
        say('paths listed:', await rows.count(), '| first:', (await rows.first.inner_text()).replace('\n', ' ').replace('\t', ' | ')[:150])
        second = rows.nth(2)
        want = (await second.locator('td').nth(2).inner_text()).strip()
        await second.click(); await pg.wait_for_timeout(500)
        drill = main_.locator('section').filter(has_text='latest against plan first')
        say('path selected:', (await drill.locator('h2').inner_text())[:170], '| rows listed', await drill.locator('tbody tr').count(), '| expected', want)
        dim = await svg.locator('[data-edge][opacity="0.12"]').count()
        say('connections dimmed while a path is traced:', dim, 'of', await svg.locator('[data-edge]').count())
        await shot('p4.png')
        await drill.get_by_role('button', name='Close').click(); await pg.wait_for_timeout(200)
        # select a connection on the drawing
        e0 = svg.locator('[data-edge]').first
        n0 = await e0.get_attribute('data-n')
        await e0.click(force=True); await pg.wait_for_timeout(400)
        say('connection selected:', (await drill.locator('h2').inner_text())[:150], '| expected', n0)
        await drill.get_by_role('button', name='Close').click()
        # by carrier
        car = main_.locator('section').filter(has_text='Leaving the plan, by carrier').locator('tbody tr')
        say('carriers:', await car.count(), '| first:', (await car.first.inner_text()).replace('\n', ' ').replace('\t', ' | ')[:150])
        # filters
        await main_.get_by_label('Carrier', exact=True).select_option(index=1); await pg.wait_for_timeout(500)
        say('one carrier:', (await main_.locator('h2').first.inner_text())[:110], '|', await svg.locator('[data-node]').count(), 'steps')
        await main_.get_by_role('button', name='Clear', exact=True).click(); await pg.wait_for_timeout(300)
        await main_.get_by_label('Lane', exact=True).select_option(index=1); await pg.wait_for_timeout(500)
        say('one lane:', (await main_.locator('h2').first.inner_text())[:110], '|', await svg.locator('[data-node]').count(), 'steps')
        await shot('p5.png')
        await main_.get_by_role('button', name='Clear', exact=True).click(); await pg.wait_for_timeout(300)
        # the table view, and the hand-over to Shipments
        await main_.get_by_role('button', name='The same connections as a table').click(); await pg.wait_for_timeout(300)
        say('table rows:', await main_.locator('section').first.locator('tbody tr').count())
        await rows.first.click(); await pg.wait_for_timeout(300)
        await drill.get_by_role('button', name='in Shipments').click(); await pg.wait_for_timeout(700)
        txt = await main_.inner_text()
        say('handed to Shipments:', (await pg.evaluate('location.hash')), '| label shown:', 'Process map:' in txt, '| rows', await main_.locator('tbody tr').count())
        # narrow screen
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(600)
        await pg.set_viewport_size({'width': 900, 'height': 900})
        await main_.get_by_role('button', name='Process map').click(); await pg.wait_for_timeout(700)
        say('at 900 px: drawing', await svg.get_attribute('width'), 'px wide inside a scrolling frame; page scrolls sideways:', await pg.evaluate('document.documentElement.scrollWidth > innerWidth'))
        await shot('p6.png')
        if SHOTS:
            await pg.set_viewport_size({'width': 1440, 'height': 1000})
            await pg.emulate_media(color_scheme='dark'); await pg.wait_for_timeout(500)
            await shot('p7.png')
        say('errors', errs[:6])
        await b.close()
asyncio.run(main())
