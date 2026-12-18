// DuckDB seam (#312): our time functions are rewritten outside quotes, only one SELECT or WITH runs, and file
// names become safe table names. (The engine itself is tested in the browser: tests/browser/duckdb.spec.ts.)
import { ok, done } from './_ok';
import { checkStatement, rewrite, tableNameFor } from '../../src/kernel/duck';

ok('time functions become our macros', rewrite('select week(delivered_at), MONTH (x), days(a-b) from t') === 'select fpl_week(delivered_at), fpl_month (x), fpl_days(a-b) from t');
ok('text in quotes is left alone', rewrite("select 'week(x)' as w, \"date(\" from t where s = 'days(1)'") === "select 'week(x)' as w, \"date(\" from t where s = 'days(1)'");
ok('a qualified or longer name is not a call to ours', rewrite('select t.week(x), myweek(x), weekday(x)') === 'select t.week(x), myweek(x), weekday(x)');
ok('SELECT and WITH run', checkStatement('select 1') === null && checkStatement('  WITH a as (select 1) select * from a;') === null);
ok('anything else is refused', /Only a SELECT/.test(checkStatement('delete from shipments') ?? '') && /Only a SELECT/.test(checkStatement('copy shipments to x') ?? '') && /Only a SELECT/.test(checkStatement('install httpfs') ?? ''));
ok('a second statement is refused', /One query/.test(checkStatement('select 1; drop table shipments') ?? ''));
ok('a semicolon inside quotes is fine', checkStatement("select 'a;b'") === null);
ok('file names become table names', tableNameFor('Lane targets (2026).csv', []) === 'file_lane_targets_2026' && tableNameFor('x.csv', ['file_x']) === 'file_x_2' && tableNameFor('—.csv', []) === 'file_data');
done();
