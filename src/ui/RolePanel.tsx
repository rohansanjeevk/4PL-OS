import { useKernel } from '@/kernel/kernel';
import { ADMIN_ONLY, ROLE_LABEL, type Role } from '@/kernel/roles';
import { cx, Intro } from './bits';

const ADMIN_WORDS = 'SLA thresholds, lateness costs, client rates, rate cards, exchange rates, reference data, approving client invoices and credit notes, approving carrier invoices and settlements, tender awards, promoting self-written code, adopting a rewritten strategy, the limits for the ops room acting alone, and who is on the team';

/** Who can do what (#99), and for an admin, a way to see the app as a contributor or viewer. */
export function RolePanel() {
  const k = useKernel();
  const roles: Role[] = ['admin', 'contributor', 'viewer'];
  return (
    <section aria-label="Roles" className="mt-5">
      <h2 className="text-[13px] font-semibold">Roles</h2>
      <Intro
        className="mt-0.5 text-small text-muted"
        more={
          <>
            Contributors handle exceptions, shipments, orders, intake, claims, the ops room within its limits, and drafts of invoices, credit notes and tenders. Admins also change what the business has agreed or decided: {ADMIN_WORDS} ({ADMIN_ONLY.size} kinds of change). The kernel refuses a change the role does not allow, whatever the screen shows.
          </>
        }
      >
        Viewers read everything and change nothing. Contributors run the day. Admins also change agreed values and approve money.
      </Intro>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-[12.5px]">
        <span>
          You are {k.actualRole === 'admin' ? 'an' : 'a'} <span className="font-medium">{ROLE_LABEL[k.actualRole].toLowerCase()}</span>
          {k.role !== k.actualRole && <>, seeing the app as a <span className="font-medium">{ROLE_LABEL[k.role].toLowerCase()}</span></>}.
        </span>
        {k.actualRole === 'admin' && (
          <div className="flex max-w-full flex-wrap overflow-hidden rounded-[4px] border border-line" role="group" aria-label="See the app as">
            {roles.map((r) => (
              <button key={r} onClick={() => k.setPreviewRole(r === 'admin' ? null : r)} className={cx('h-7 px-2.5 text-[12px]', k.role === r ? 'bg-ink text-bg' : 'bg-raise hover:bg-hover')}>
                See as {ROLE_LABEL[r].toLowerCase()}
              </button>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

/** A reminder in the top bar while an admin is previewing a lower role. */
export function RolePreviewChip() {
  const k = useKernel();
  if (k.role === k.actualRole) return null;
  return (
    <button onClick={() => k.setPreviewRole(null)} className="h-7 rounded-[4px] bg-amberbg px-2.5 text-[12.5px] text-amber hover:opacity-90" title="Return to your own role">
      Seeing as {ROLE_LABEL[k.role].toLowerCase()} · back to admin
    </button>
  );
}
