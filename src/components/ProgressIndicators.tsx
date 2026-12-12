import Link from "next/link";
import { saveIndicatorStatuses } from "@/lib/actions";
import {
  INDICATOR_TYPES, INDICATOR_TYPE_LABELS, INDICATOR_TYPE_PLURALS, type IndicatorType,
} from "@/lib/constants";
import { formatDate, fullName } from "@/lib/format";
import { Badge, btnGhost, btnPrimary } from "./ui";

type Indicator = { id: string; title: string; description: string | null; type: string };
type StatusRow = {
  studentId: string;
  status: string;
  completedAt: Date | null;
  note?: string | null;
  markedBy?: { name: string } | null;
};

/** Returns the valid active type from a ?type= query value, or undefined for "All". */
export function activeIndicatorType(raw: string | undefined): IndicatorType | undefined {
  return (INDICATOR_TYPES as readonly string[]).includes(raw ?? "") ? (raw as IndicatorType) : undefined;
}

/**
 * Pill tabs separating indicator types — plain links (?type=…) so they work without JS.
 * Rendered on class pages and on the student profile's course-progress card.
 */
export function IndicatorTypeTabs({
  indicators,
  active,
  hrefBase,
  extraParams = {},
}: {
  indicators: { type: string }[];
  active: IndicatorType | undefined;
  hrefBase: string;
  extraParams?: Record<string, string>;
}) {
  if (indicators.length === 0) return null;
  const href = (type?: IndicatorType) => {
    const qs = new URLSearchParams(extraParams);
    if (type) qs.set("type", type);
    const q = qs.toString();
    return q ? `${hrefBase}?${q}` : hrefBase;
  };
  const pill = (isActive: boolean) =>
    `rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
      isActive
        ? "border-primary bg-primary text-white"
        : "border-line-strong bg-mist text-ink hover:bg-primary-soft"
    }`;
  return (
    <nav aria-label="Indicator types" className="mb-3 flex flex-wrap gap-1.5">
      <Link href={href()} aria-current={active ? undefined : "page"} className={pill(!active)}>
        All ({indicators.length})
      </Link>
      {INDICATOR_TYPES.map((t) => {
        const count = indicators.filter((i) => i.type === t).length;
        if (count === 0) return null;
        return (
          <Link key={t} href={href(t)} aria-current={active === t ? "page" : undefined} className={pill(active === t)}>
            {INDICATOR_TYPE_PLURALS[t]} ({count})
          </Link>
        );
      })}
    </nav>
  );
}
type RosterStudent = { id: string; firstName: string; lastName: string };

const typeLabel = (type: string) => INDICATOR_TYPE_LABELS[type as IndicatorType] ?? type;

/** "3 of 5 completed" with a bar. */
export function CompletionBar({
  done,
  total,
  label = "completed",
  compact = false,
}: {
  done: number;
  total: number;
  label?: string;
  compact?: boolean;
}) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  return (
    <div className={compact ? "" : "mb-4"}>
      <div className={`mb-1.5 flex items-baseline justify-between ${compact ? "text-xs" : "text-sm"}`}>
        <span className="font-semibold">
          {done} of {total} {label}
        </span>
        <span className="text-ink-soft">{pct}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={`${done} of ${total} ${label}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className={`${compact ? "h-1.5" : "h-2"} overflow-hidden rounded-full bg-primary-soft`}
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** Who last marked this student, so overrides by admins are visible to the teacher. */
function MarkedLine({ row, className }: { row: StatusRow | undefined; className: string }) {
  if (!row) return null;
  const by = row.markedBy ? ` · by ${row.markedBy.name}` : "";
  if (row.status === "COMPLETED") {
    return (
      <span className={className}>
        Completed{row.completedAt ? ` ${formatDate(row.completedAt)}` : ""}{by}
        {row.note && <span className="block italic">&ldquo;{row.note}&rdquo;</span>}
      </span>
    );
  }
  return <span className={className}>Set back to pending{by}</span>;
}

function StatusBadge({ status }: { status: string }) {
  const completed = status === "COMPLETED";
  return <Badge tone={completed ? "green" : "amber"}>{completed ? "Completed" : "Pending"}</Badge>;
}

/**
 * One student's view of their class's indicators (student profile — parents and staff).
 * Each indicator carries only this student's status row, if any (none = pending).
 */
export function StudentIndicatorList({ indicators }: { indicators: (Indicator & { statuses: StatusRow[] })[] }) {
  if (indicators.length === 0) {
    return (
      <p className="py-2 text-sm text-ink-soft">
        The teacher hasn&apos;t added any milestones or goals for this class yet.
      </p>
    );
  }
  const done = indicators.filter((i) => i.statuses[0]?.status === "COMPLETED").length;
  return (
    <>
      <CompletionBar done={done} total={indicators.length} />
      <ul className="divide-y divide-line">
        {indicators.map((ind) => {
          const row = ind.statuses[0];
          return (
            <li key={ind.id} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-3">
              <div className="min-w-[12rem] flex-1">
                <p className="text-sm font-semibold">{ind.title}</p>
                {ind.description && <p className="mt-0.5 text-sm text-ink-soft">{ind.description}</p>}
                <p className="mt-1 text-xs text-ink-soft">
                  {typeLabel(ind.type)}
                  {row?.status === "COMPLETED" && row.completedAt && ` · Completed ${formatDate(row.completedAt)}`}
                </p>
                {row?.status === "COMPLETED" && row.note && (
                  <p className="mt-0.5 text-xs italic text-ink-soft">&ldquo;{row.note}&rdquo; — teacher&apos;s note</p>
                )}
              </div>
              <StatusBadge status={row?.status ?? "PENDING"} />
            </li>
          );
        })}
      </ul>
    </>
  );
}

/**
 * The class page list. Each indicator shows how many enrolled students have completed it
 * and expands to a per-student view: a Pending/Completed roll for those who can manage
 * the class (`canManage` — its teacher, center admins, super admins), read-only badges
 * for everyone else.
 */
export function ClassIndicatorList({
  classId,
  indicators,
  roster,
  canManage,
  openId,
  activeType,
}: {
  classId: string;
  indicators: (Indicator & { statuses: StatusRow[]; sourceTemplate?: { id: string; name: string } | null })[];
  roster: RosterStudent[];
  canManage: boolean;
  openId?: string;
  activeType?: string;
}) {
  if (indicators.length === 0) {
    return (
      <p className="py-3 text-sm text-ink-soft">
        {canManage
          ? "No progress indicators yet. Add the first one below."
          : "No progress indicators yet. The class teacher can add them."}
      </p>
    );
  }
  return (
    <ul className="divide-y divide-line">
      {indicators.map((ind) => {
        const byStudent = new Map(ind.statuses.map((s) => [s.studentId, s]));
        const done = roster.filter((s) => byStudent.get(s.id)?.status === "COMPLETED").length;
        return (
          <li key={ind.id} id={`indicator-${ind.id}`} className="scroll-mt-20 py-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-sm font-semibold">{ind.title}</p>
              {canManage && (
                <Link
                  href={`/classes/${classId}/indicators/${ind.id}`}
                  aria-label={`Edit or delete: ${ind.title}`}
                  className="shrink-0 text-xs font-semibold text-primary hover:underline"
                >
                  Edit
                </Link>
              )}
            </div>
            {ind.description && <p className="mt-0.5 text-sm text-ink-soft">{ind.description}</p>}
            <p className="mt-1 text-xs text-ink-soft">
              {typeLabel(ind.type)}
              {ind.sourceTemplate && (
                <>
                  {" · from "}
                  <Link href={`/library/${ind.sourceTemplate.id}`} className="font-semibold text-primary hover:underline">
                    {ind.sourceTemplate.name}
                  </Link>
                </>
              )}
            </p>
            {roster.length > 0 && (
              <div className="mt-2 max-w-sm">
                <CompletionBar done={done} total={roster.length} label="students completed" compact />
              </div>
            )}

            {roster.length === 0 ? (
              <p className="mt-2 text-xs text-ink-soft">No students enrolled yet.</p>
            ) : (
              <details open={openId === ind.id} className="group mt-2">
                <summary className="cursor-pointer list-none text-sm font-semibold text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 [&::-webkit-details-marker]:hidden">
                  <span className="group-open:hidden">{canManage ? "Mark students" : "View students"}</span>
                  <span className="hidden group-open:inline">Hide students</span>
                </summary>

                {openId === ind.id && canManage && (
                  <p role="status" className="mt-2 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
                    Saved.
                  </p>
                )}

                {canManage ? (
                  <form action={saveIndicatorStatuses} className="mt-2">
                    <input type="hidden" name="id" value={ind.id} />
                    {activeType && <input type="hidden" name="tab" value={activeType} />}
                    <ul className="divide-y divide-line rounded-lg border border-line">
                      {roster.map((s) => {
                        const row = byStudent.get(s.id);
                        const current = row?.status ?? "PENDING";
                        return (
                          <li
                            key={s.id}
                            className="px-3 py-2.5 [&:has(input[value=COMPLETED]:checked)_.completion-note]:block"
                          >
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                              <input type="hidden" name="studentId" value={s.id} />
                              <span className="text-sm font-semibold">
                                {fullName(s)}
                                <MarkedLine row={row} className="block text-xs font-normal text-ink-soft" />
                              </span>
                              <div
                                className="flex flex-wrap gap-1.5"
                                role="radiogroup"
                                aria-label={`${ind.title}: status for ${fullName(s)}`}
                              >
                                {(["PENDING", "COMPLETED"] as const).map((status) => (
                                  <label
                                    key={status}
                                    className="cursor-pointer rounded-full border border-line-strong bg-mist px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:bg-primary-soft has-checked:border-primary has-checked:bg-primary has-checked:text-white has-focus-visible:ring-2 has-focus-visible:ring-primary/60 has-focus-visible:ring-offset-1"
                                  >
                                    <input
                                      type="radio"
                                      name={`status_${s.id}`}
                                      value={status}
                                      defaultChecked={current === status}
                                      className="sr-only"
                                    />
                                    {status === "COMPLETED" ? "Completed" : "Pending"}
                                  </label>
                                ))}
                              </div>
                            </div>
                            <input
                              name={`note_${s.id}`}
                              defaultValue={row?.note ?? ""}
                              maxLength={300}
                              placeholder="Note (optional) — e.g. Recited with excellent tajweed"
                              aria-label={`${ind.title}: note for ${fullName(s)}`}
                              className="completion-note mt-2 hidden w-full rounded-lg border border-line px-3 py-1.5 text-xs focus:border-primary focus:outline-none"
                            />
                          </li>
                        );
                      })}
                    </ul>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button className={btnPrimary}>Save</button>
                      <button name="markAll" value="1" className={btnGhost}>
                        Mark everyone completed
                      </button>
                    </div>
                  </form>
                ) : (
                  <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
                    {roster.map((s) => {
                      const row = byStudent.get(s.id);
                      return (
                        <li key={s.id} className="flex items-center justify-between gap-2 px-3 py-2">
                          <span className="text-sm">
                            {fullName(s)}
                            <MarkedLine row={row} className="block text-xs text-ink-soft" />
                          </span>
                          <StatusBadge status={row?.status ?? "PENDING"} />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </details>
            )}
          </li>
        );
      })}
    </ul>
  );
}
