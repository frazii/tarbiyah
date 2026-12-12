import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, isAdmin, isStaff, canManageClassIndicators } from "@/lib/auth";
import { formatDate, fullName } from "@/lib/format";
import { ACTIVE_ENROLLMENT } from "@/lib/enrollment";
import { createProgressIndicator } from "@/lib/actions";
import { INDICATOR_TYPES, INDICATOR_TYPE_LABELS } from "@/lib/constants";
import { ClassIndicatorList, IndicatorTypeTabs, activeIndicatorType } from "@/components/ProgressIndicators";
import { Card, Field, PageHeader, btnPrimary, inputCls } from "@/components/ui";

export default async function ClassPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ indicator?: string; saved?: string; type?: string }>;
}) {
  const { id } = await params;
  const { indicator: indicatorFlag, saved, type } = await searchParams;
  const user = await requireUser();
  if (!isStaff(user)) redirect("/dashboard");

  const cls = await prisma.classRoom.findUnique({
    where: { id },
    include: {
      teacher: true,
      center: true,
      enrollments: {
        where: ACTIVE_ENROLLMENT,
        include: { student: { include: { parent: true } } },
        orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }],
      },
      progressIndicators: {
        orderBy: { createdAt: "asc" },
        include: {
          statuses: {
            select: { studentId: true, status: true, completedAt: true, note: true, markedBy: { select: { name: true } } },
          },
        },
      },
    },
  });
  if (!cls) notFound();
  if (user.role !== "SUPER_ADMIN" && cls.centerId !== user.centerId) redirect("/classes");
  // Class teacher, center admins and super admins manage indicators; other staff read only.
  const canManage = canManageClassIndicators(user, cls);
  const roster = cls.enrollments.map((e) => e.student); // actively enrolled students
  const canManageEnrolment = isAdmin(user); // center admins (own center, checked above) and super admins

  // Students who left this class (transferred out / withdrawn) and haven't re-joined it;
  // newest first, one line per student.
  const currentIds = new Set(roster.map((s) => s.id));
  const leftRows = await prisma.enrollment.findMany({
    where: { classId: id, status: { not: "ACTIVE" }, studentId: { notIn: [...currentIds] } },
    include: { student: true, transferredTo: { include: { class: true } } },
    orderBy: { endedAt: "desc" },
  });
  const formerStudents = leftRows.filter((r, i) => leftRows.findIndex((x) => x.studentId === r.studentId) === i);
  const activeType = activeIndicatorType(type);
  const visibleIndicators = activeType
    ? cls.progressIndicators.filter((i) => i.type === activeType)
    : cls.progressIndicators;

  return (
    <div>
      <PageHeader
        title={cls.name}
        subtitle={`${cls.schedule ?? "No schedule"} · ${cls.teacher?.name ?? "No teacher assigned"} · ${cls.center.name}`}
        action={
          <Link href={`/attendance?classId=${cls.id}`} className={btnPrimary}>
            Mark roll
          </Link>
        }
      />
      {cls.description && <p className="-mt-3 mb-5 text-sm text-ink-soft">{cls.description}</p>}

      <Card className="mb-4">
        <h2 className="font-display text-lg">Progress indicators</h2>
        <p className="mb-2 text-sm text-ink-soft">
          Milestones, achievements, skills and goals for this class, tracked for each student. Parents see their
          own child&apos;s status.
        </p>
        {(indicatorFlag === "updated" || indicatorFlag === "deleted") && (
          <p role="status" className="mb-2 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
            {indicatorFlag === "updated" ? "Indicator updated." : "Indicator deleted."}
          </p>
        )}
        <IndicatorTypeTabs
          indicators={cls.progressIndicators}
          active={activeType}
          hrefBase={`/classes/${cls.id}`}
        />
        {activeType && visibleIndicators.length === 0 ? (
          <p className="py-3 text-sm text-ink-soft">
            No {INDICATOR_TYPE_LABELS[activeType].toLowerCase()} indicators yet.
          </p>
        ) : (
          <ClassIndicatorList
            classId={cls.id}
            indicators={visibleIndicators}
            roster={roster}
            canManage={canManage}
            openId={saved}
            activeType={activeType}
          />
        )}

        {canManage && (
          <form action={createProgressIndicator} className="mt-4 space-y-3 border-t border-line pt-4">
            <p className="text-sm font-semibold">Add progress indicator</p>
            {indicatorFlag === "invalid" && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                Give the indicator a title and choose a type.
              </p>
            )}
            <input type="hidden" name="classId" value={cls.id} />
            <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
              <Field label="Type">
                <select key={activeType ?? "ALL"} name="type" defaultValue={activeType} className={inputCls}>
                  {INDICATOR_TYPES.map((t) => (
                    <option key={t} value={t}>{INDICATOR_TYPE_LABELS[t]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Title">
                <input
                  name="title"
                  required
                  maxLength={120}
                  className={inputCls}
                  placeholder="e.g. Complete Chapter 3: Noon Sakinah rules"
                />
              </Field>
            </div>
            <Field label="Details (optional)">
              <input
                name="description"
                maxLength={500}
                className={inputCls}
                placeholder="e.g. Can recite with correct idgham and ikhfa"
              />
            </Field>
            <button className={btnPrimary}>Add indicator</button>
          </form>
        )}
      </Card>

      <Card>
        <h2 className="mb-3 font-display text-lg">Roster ({roster.length})</h2>
        <ul className="divide-y divide-line">
          {cls.enrollments.map(({ id: enrollmentId, student: s }) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <div>
                <Link href={`/students/${s.id}`} className="font-semibold hover:text-primary">
                  {fullName(s)}
                </Link>
                <p className="text-xs text-ink-soft">{s.parent ? `Parent: ${s.parent.name}` : "No parent linked"}</p>
              </div>
              <div className="flex items-center gap-4">
                {canManageEnrolment && (
                  <Link
                    href={`/students/${s.id}/enrolment#enrollment-${enrollmentId}`}
                    aria-label={`Transfer or withdraw ${fullName(s)}`}
                    className="text-sm font-semibold text-primary hover:underline"
                  >
                    Transfer / withdraw
                  </Link>
                )}
                <Link href={`/students/${s.id}`} className="text-sm font-semibold text-primary hover:underline">
                  Profile
                </Link>
              </div>
            </li>
          ))}
          {roster.length === 0 && <li className="py-3 text-sm text-ink-soft">No students enrolled yet.</li>}
        </ul>

        {formerStudents.length > 0 && (
          <details className="group mt-3 border-t border-line pt-3">
            <summary className="cursor-pointer list-none text-sm font-semibold text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 [&::-webkit-details-marker]:hidden">
              <span className="group-open:hidden">Show former students ({formerStudents.length})</span>
              <span className="hidden group-open:inline">Hide former students</span>
            </summary>
            <ul className="mt-2 divide-y divide-line" aria-label="Former students">
              {formerStudents.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <Link href={`/students/${r.studentId}`} className="text-sm font-semibold hover:text-primary">
                    {fullName(r.student)}
                  </Link>
                  <span className="text-xs text-ink-soft">
                    {r.status === "TRANSFERRED" && r.transferredTo
                      ? `Transferred to ${r.transferredTo.class.name}`
                      : "Withdrawn"}
                    {r.endedAt && ` · ${formatDate(r.endedAt)}`}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </Card>
    </div>
  );
}
