import os
BUNDLE = os.environ.get('ARTIFACT_URL', 'http://127.0.0.1:4173/app/index.html')  # pnpm serve:artifact first
import asyncio, json
from playwright.async_api import async_playwright
FAKE = r"""
(() => {
  let n = 0;
  const eta = (k) => ({ title: 'Blend estimate with lane history ' + k, rationale: 'Uses the carrier estimate when present and shrinks lane median by sample size.', code: `function predictDelayH(f){ var base = f.estDelayH != null ? f.estDelayH : f.carriedDelayH; var w = Math.min(1, f.laneStats.n / 12); var prior = w * f.laneStats.medianH * (1 - f.fractionDone); var od = f.overdue.length ? Math.max.apply(null, f.overdue.map(function(o){return o.lateH;})) * 0.3 : 0; return Math.max(base, base * 0.7 + prior + od * ${k}); }` });
  const sample = {
    json: async (p) => {
      await new Promise(r => setTimeout(r, 200));
      n++;
      if (p.includes('maintain the improvement strategy')) return { text: '- Blend the carrier estimate with lane history.\n- Shrink priors when lane n is small.\n- Penalise overdue milestones.\n- Keep code short and commented.', rationale: 'Blending won; hard switches lost.' };
      if (p.includes('function predictDelayH')) return n % 2 === 1 ? { title: 'Lane median floor', rationale: 'Never predict less than the lane median scaled by remaining journey.', code: 'function predictDelayH(f){ return f.carriedDelayH*0.85 + 0.35*Math.max(0,f.laneStats.medianH)*(1-f.fractionDone); }' } : eta(n % 3 === 0 ? 0 : 1);
      if (p.includes('function warn')) return { title: 'Warn on lane risk plus drift', rationale: 'Adds lane late share and overdue milestones.', code: `function warn(f){ var risk = f.carriedDelayH + (f.laneStats.lateShare > 0.3 ? f.laneStats.p75H * (1 - f.fractionDone) : 0); if (risk > f.lateThresholdH * 0.8 || f.overdue.some(function(o){return o.lateH > f.lateThresholdH;})) return { severity: risk > f.lateThresholdH * 2 ? 'high' : 'medium', title: 'Likely late delivery', detail: 'Risk ' + Math.round(risk) + ' h' }; return null; }` };
      if (p.includes('view(data)')) return { title: 'Late deliveries by lane', rationale: 'Counts deliveries later than plan by lane.', code: `function view(data){ var m = {}; data.shipments.forEach(function(s){ if (s.deliveredAt && s.deliveredAt > s.plannedEta) m[s.lane] = (m[s.lane]||0) + 1; }); var bars = Object.keys(m).map(function(k){return {label:k, value:m[k]};}).sort(function(a,b){return b.value-a.value;}); return { kind: 'bar', title: 'Late deliveries by lane', bars: bars, note: 'All time' }; }` };
      if (p.includes('detect(headers)')) return { title: 'Acme tracker export', rationale: 'Maps Box/Event/When/Where.', code: `function detect(h){ return h.indexOf('Box') >= 0 && h.indexOf('Event') >= 0; } function mapRow(r){ if (!r.Box) return null; return { refType: 'container', ref: r.Box, status: r.Event, date: r.When, location: r.Where, classifier: 'ACT' }; }` };
      return {};
    }
  };
  window.claude = { use: async (name) => { if (name === 'sample') return sample; throw Object.assign(new Error('no'), { code: 'unavailable' }); } };
})();
"""
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        pg = await b.new_page(viewport={'width':1440,'height':900})
        errs=[]
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type=='error' and errs.append('console: '+m.text[:200]))
        await pg.add_init_script(FAKE)
        await pg.goto(BUNDLE + '')
        await pg.wait_for_timeout(1500)
        await pg.get_by_text('Generate 100 simulated shipments').click()
        await pg.wait_for_timeout(4000)
        await pg.goto(BUNDLE + '#evolution'); await pg.wait_for_timeout(1500)
        import time; t=time.time()
        await pg.get_by_role('button', name='Generate the world').click()
        await pg.wait_for_selector('text=Delivered late', timeout=120000)
        print('world built in', round(time.time()-t,1),'s')
        await pg.screenshot(path='w1.png')
        await pg.get_by_role('button', name='Rewrite the ETA predictor').click(); await pg.wait_for_timeout(15000)
        print('log1', (await pg.locator('ol').first.inner_text())[:1500])
        await pg.get_by_role('button', name='Rewrite the early-warning rule').click(); await pg.wait_for_timeout(15000)
        print('log2', (await pg.locator('ol').first.inner_text())[:1500])
        rows = pg.locator('tbody tr')
        print('rows', await rows.count())
        # open first proposed row
        rows = pg.locator('tbody tr')
        print('rows', await rows.count())
        pr = rows.filter(has_text='passed')
        if await pr.count(): await pr.first.click(); await pg.wait_for_timeout(600)
        await pg.screenshot(path='evo3.png', full_page=False)
        btn = pg.get_by_role('button', name='Approve and ship live')
        if await btn.count() and await btn.is_enabled():
            await btn.click(); await pg.wait_for_timeout(3000)
            print('promoted')
        # autonomous on
        await pg.get_by_label('Autonomous evolution').check(); await pg.wait_for_timeout(25000)
        print('log3', (await pg.locator('ol').first.inner_text())[:900]); print('err', await pg.locator('.text-red').first.inner_text() if await pg.locator('.text-red').count() else '')
        await pg.mouse.wheel(0, 0)
        await pg.screenshot(path='evo4.png')
        await pg.get_by_label('Autonomous evolution').uncheck()
        # exceptions show evolved
        await pg.goto(BUNDLE + '#exceptions'); await pg.wait_for_timeout(2500)
        txt = await pg.locator('main').inner_text()
        print('evolved exc in list:', 'Likely late delivery' in txt)
        await pg.goto(BUNDLE + '#evolution'); await pg.wait_for_timeout(2500)
        print('headline', (await pg.locator('main').inner_text())[:500].replace('\n',' | '))
        # generated view
        await pg.goto(BUNDLE + '#analytics'); await pg.wait_for_timeout(1500)
        await pg.get_by_role('button', name='Generated views').click()
        await pg.get_by_placeholder('e.g. Which lanes').fill('Which lanes had the most late deliveries?')
        await pg.get_by_role('button', name='Build view').click(); await pg.wait_for_timeout(2500)
        await pg.get_by_role('button', name='Pin to Analytics').click(); await pg.wait_for_timeout(2000)
        await pg.screenshot(path='evo5.png')
        # intake: unknown format
        await pg.goto(BUNDLE + '#intake'); await pg.wait_for_timeout(1200)
        tabs = pg.get_by_role('button', name='Import a file')
        if await tabs.count(): await tabs.first.click(); await pg.wait_for_timeout(500)
        ref = await pg.evaluate("() => 1")
        csv = 'Box,Event,When,Where\nMSKU1234565,Departed,13-12-2026 10:00,INNSA\nMSKU1234565,Arrived,14-12-2026 11:00,NLRTM\n'
        open('/tmp/acme.csv','w').write(csv)
        await pg.set_input_files('input[type=file]', '/tmp/acme.csv'); await pg.wait_for_timeout(800)
        await pg.get_by_role('button', name='Teach the OS this format').click(); await pg.wait_for_timeout(2500)
        await pg.screenshot(path='evo6.png')
        await pg.get_by_role('button', name='Use this importer').click(); await pg.wait_for_timeout(2500)
        sel = await pg.locator('select[aria-label=Format]').input_value()
        print('format now', sel)
        await pg.screenshot(path='evo7.png')
        print('errors', errs[:10])
        await b.close()
asyncio.run(main())
