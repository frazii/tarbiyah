import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, isStaff, canManageClassIndicators } from "@/lib/auth";
import { fullName } from "@/lib/format";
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
      students: { orderBy: [{ lastName: "asc" }], include: { parent: true } },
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
            roster={cls.students}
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
        <h2 className="mb-3 font-display text-lg">Roster ({cls.students.length})</h2>
        <ul className="divide-y divide-line">
          {cls.students.map((s) => (
            <li key={s.id} className="flex items-center justify-between py-2.5">
              <div>
                <Link href={`/students/${s.id}`} className="font-semibold hover:text-primary">
                  {fullName(s)}
                </Link>
                <p className="text-xs text-ink-soft">{s.parent ? `Parent: ${s.parent.name}` : "No parent linked"}</p>
              </div>
              <Link href={`/students/${s.id}`} className="text-sm font-semibold text-primary hover:underline">
                Profile
              </Link>
            </li>
          ))}
          {cls.students.length === 0 && <li className="py-3 text-sm text-ink-soft">No students enrolled yet.</li>}
        </ul>
      </Card>
    </div>
  );
}
