import { crewAfterYes, scoreHeldOut } from './scorecrew';
const m = await import(process.argv[2]);
for (const p of m.packs()) { if (!p.id.includes(process.argv[3])) continue;
  const { crew: c, said } = crewAfterYes(p.files); console.log(p.id, 'yes', said);
  for (const i of c.items) if (i.ask && (i.section === 'files' || i.id.startsWith('left:rows') || i.section==='rates')) console.log('  I', i.id, '|', i.ask.q, '—', i.ask.why, '|', i.options.map((o: any) => o.text).join(' / ').slice(0, 200));
  console.log(c.shipments.map((s) => JSON.stringify(s)).join('\n')); console.log(c.rates.size, 'rates');
  for (const x of c.files) console.log('  F', x.name, x.kind, x.took, x.problems.map((q) => q.msg).join('; '));
}
