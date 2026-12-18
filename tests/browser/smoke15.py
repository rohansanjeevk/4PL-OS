import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
FAKE = r"""
(() => {
  const ids = (p, re) => [...p.matchAll(/^- (a\d+) \| [^|]+ \| [^|]+ \| ([^|]+) \|/gm)].filter(m => re.test(m[2])).map(m => m[1]);
  const sample = { json: async (p) => {
    await new Promise(r => setTimeout(r, 300));
    if (p.includes('Open the incident')) return { assessment: 'Nhava Sheva is jammed and our import boxes will sit. Protect the premium pharma freight and anything with a delivery inside the week.', priorities: ['Clear customs fast on boxes already discharged', 'Express the long hauls to Gurugram', 'Tell clients today, with dates'] };
    if (p.includes('priority-discharge and express')) { const x = ids(p, /Priority discharge|Express final leg/); return { say: 'Express pays on the long Gurugram hauls; priority discharge only where the box is not yet off the vessel.', pick: x.slice(0, 4), skip: x.slice(4, 5).map(id => ({ id, why: 'Short haul, little to gain' })), carrierAsk: 'Confirm berth window and which of our units can be prioritised off the vessel.' }; }
    if (p.includes('choose the priority-customs')) { const x = ids(p, /Priority customs/); return { say: 'Fast-track the filings where clearance is the next step.', pick: x.slice(0, 3), skip: [] }; }
    if (p.includes('The desks propose:')) { const x = [...p.split('The desks propose:')[1].matchAll(/(a\d+) \(/g)].map(m => m[1]); return { say: 'Approved bar one: the last move costs more than it protects.', approve: x.slice(0, -1), cut: x.slice(-1).map(id => ({ id, why: 'Costs more than the exposure it avoids' })) }; }
    if (p.includes('Write one advance notice per client')) { const cs = [...p.split('Clients:')[1].matchAll(/(\w+) = /g)].map(m => m[1]); return { say: 'Calm and specific.', notices: cs.map(c => ({ client: c, subject: 'Advance notice: congestion at Nhava Sheva', body: 'Nhava Sheva is congested. Your shipments are tracked individually and we are expediting where it helps. Revised dates are below and we will update you as things change.' })) }; }
    if (p.includes('Close the incident meeting')) return { summary: 'Fast-track customs, express the long hauls, tell clients today. It will not undo the strike but it claws back days where it matters.', watch: ['Berth reopening notice from the terminal', 'Truck availability out of JNPT'] };
    return {};
  } };
  window.claude = { use: async (name) => { if (name === 'sample') return sample; throw Object.assign(new Error('no'), { code: 'unavailable' }); } };
})();
"""

import asyncio
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)+' STACK '+str(e.stack)[:1800]))
        pg.on('console', lambda m: m.type=='error' and 'ERR_TUNNEL' not in m.text and errs.append('console: '+m.text[:300]))
        await pg.add_init_script("window.__GLOBE_STATIC = true;")
        await pg.add_init_script(FAKE)
        await pg.clock.install()
        await pg.goto(BUNDLE + ''); await pg.clock.run_for(2000)
        await pg.get_by_role('button', name='Guided demo').click(); await pg.clock.run_for(500)
        strip = pg.locator('[aria-label="Guided demo"]')
        async def show(tag):
            print(tag, '| errs', len(errs), '| hash', await pg.evaluate('location.hash'), '|', (await strip.inner_text()).replace('\n',' ')[22:60], '...', (await strip.inner_text()).replace('\n',' ')[-190:])
        await show('1')
        await pg.get_by_role('button', name='Load the demo data').click(); await pg.clock.run_for(20000)
        await show('1 after load')
        nxt = strip.get_by_role('button', name='Next')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(4000); await pg.evaluate("window.__globe && window.__globe.renderOnce(2)"); await show('2')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(800)
        await pg.get_by_role('button', name='Trigger the strike').click(); await pg.clock.run_for(3000); await show('3')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(5000); await pg.wait_for_timeout(1500); await pg.clock.run_for(3000); await show('4'); print('   twin h1:', (await pg.locator('main h1, main h2').first.inner_text())[:200]); print('   form place:', await pg.locator('select[aria-label="Place"]').input_value())
        await pg.screenshot(path='d4.png')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(90000); await show('5')
        for k in range(4):
            if 'Found' in await strip.inner_text(): break
            await pg.clock.run_for(30000)
        await show('5 later')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(4000); await pg.evaluate("window.__globe && window.__globe.renderOnce(4)"); await pg.clock.run_for(300); await pg.screenshot(path='d6.png'); await show('6')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(1500)
        await strip.get_by_role('button', name='Convene the room').click(); await pg.clock.run_for(15000); await show('7')
        await pg.screenshot(path='d7.png')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(2500); await show('8'); await pg.screenshot(path='d8.png')
        print('   emissions tile:', (await pg.locator('main').inner_text())[:90].replace('\n',' '))
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(2500); await show('9')
        await nxt.click(); await pg.wait_for_timeout(250); await pg.clock.run_for(1500)
        await pg.get_by_role('button', name='End the simulated strike').click(); await pg.clock.run_for(3000); await show('10')
        await strip.get_by_role('button', name='Finish').click(); await pg.clock.run_for(500)
        print('strip gone:', await strip.count() == 0)
        print('errors', errs[:8])
        await b.close()
asyncio.run(main())
