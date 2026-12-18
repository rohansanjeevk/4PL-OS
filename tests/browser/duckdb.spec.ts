// DuckDB in the workbench (#312): loads on demand from the artifact folder, gives the same answer as the built-in
// engine on a saved-style query, joins tables, takes a CSV file, and cannot read files or addresses or run
// anything but a query.
import { test, expect, loadDemo } from './fixtures';

test('workbench on DuckDB: same answers, joins, CSV files, and no way out', async ({ app }) => {
  const { page } = app;
  test.setTimeout(240_000);
  await loadDemo(app);
  await app.open('analytics');
  await page.getByRole('button', { name: 'Workbench', exact: true }).click();
  const view = page.locator('[aria-label="Workbench"].scroll-y');
  const box = view.getByLabel('Query', { exact: true });
  const runIt = async (sql: string) => {
    await box.fill(sql);
    await view.getByRole('button', { name: 'Run', exact: true }).click();
    await expect(view.getByRole('button', { name: 'Run', exact: true })).toBeEnabled({ timeout: 90_000 });
  };
  const result = page.getByRole('table', { name: 'Query result' });
  const q = 'select week(delivered_at) as week, count(*) as delivered from shipments where delivered_at is not null group by week order by week';
  await runIt(q);
  const small = await result.innerText();

  await view.getByLabel('Engine').getByRole('button', { name: 'DuckDB' }).click();
  await runIt(q);
  await expect(page.getByTestId('wb-result')).toContainText(/\d+ rows in \d+ ms/);
  expect(await result.innerText(), 'the same weeks and counts on both engines').toBe(small);

  // a join and a window function, which the built-in engine cannot do
  await runIt('select s.carrier, count(e.id) as exceptions, rank() over (order by count(e.id) desc) as place from shipments s left join exceptions e on e.shipment_id = s.id group by s.carrier order by place');
  await expect(result).toContainText(/Maersk|Hapag|MSC|CMA|DHL|FedEx|UPS|Blue Dart|Delhivery|ONE|Evergreen/);

  // a CSV file becomes a table that joins to ours
  await view.getByLabel('Add a CSV file').setInputFiles({ name: 'Lane targets.csv', mimeType: 'text/csv', buffer: Buffer.from('mode,target_days\nocean,30\nair,4\nroad,3\nrail,9\n') });
  await expect(view.getByLabel('Your files')).toContainText('file_lane_targets');
  await runIt('select t.mode, t.target_days, count(s.id) as shipments from file_lane_targets t left join shipments s on s.mode = t.mode group by all order by t.mode');
  await expect(result).toContainText(/ocean\s*30\s*\d+/);

  // nothing but a query, and no files or addresses
  await runIt('delete from shipments');
  await expect(view.getByRole('alert')).toContainText('Only a SELECT');
  await runIt("select * from read_csv('https://example.com/x.csv')");
  await expect(view.getByRole('alert')).toContainText(/disabled|Permission/i);
  await runIt("select * from 't_shipments.csv'");
  await expect(view.getByRole('alert')).toContainText(/disabled|Permission/i);
  await runIt('select 1; select 2');
  await expect(view.getByRole('alert')).toContainText('One query at a time');
  expect(app.outside.filter((u) => !/fonts\.|cdnjs/.test(u)), 'no outside requests').toEqual([]);
  expect(app.errors).toEqual([]);
});
