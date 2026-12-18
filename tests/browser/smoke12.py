import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
import asyncio, sys
from playwright.async_api import async_playwright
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
async def main(fake):
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type=='error' and 'ERR_TUNNEL' not in m.text and errs.append('console: '+m.text[:300]))
        await pg.add_init_script("window.__GLOBE_STATIC = true;")
        if fake: await pg.add_init_script(FAKE)
        await pg.clock.install()
        await pg.goto(BUNDLE + ''); await pg.clock.run_for(1500)
        await pg.get_by_text('Generate 100 simulated shipments').click(); await pg.clock.run_for(6000)
        await pg.goto(BUNDLE + '#radar'); await pg.clock.run_for(2500)
        await pg.select_option('select[aria-label=Place]', 'INNSA')
        await pg.get_by_role('button', name='Trigger', exact=True).click(); await pg.clock.run_for(12*60*1000)
        await pg.goto(BUNDLE + '#ops'); await pg.clock.run_for(2500)
        print('incidents:', await pg.locator('aside .font-medium.leading-snug').all_inner_texts())
        await pg.get_by_role('button', name='Convene the room').first.click(); await pg.clock.run_for(15000)
        await pg.screenshot(path=f'o1_{fake}.png')
        btn = pg.get_by_role('button', name='Approve', exact=False).first
        print('approve label:', await btn.inner_text())
        await btn.click(); await pg.clock.run_for(4000)
        await pg.screenshot(path=f'o2_{fake}.png')
        print('status:', await pg.locator('section .bg-okbg').first.inner_text())
        await pg.clock.run_for(6*60*1000)
        await pg.goto(BUNDLE + '#exceptions'); await pg.clock.run_for(2500)
        print('mine tab:', await pg.get_by_role('button', name='Mine', exact=False).first.inner_text())
        print('errors', errs[:8])
        await b.close()
asyncio.run(main(int(sys.argv[1])))
