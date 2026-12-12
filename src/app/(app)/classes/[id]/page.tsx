import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, isStaff, canManageClassIndicators, canManageTemplates } from "@/lib/auth";
import { fullName } from "@/lib/format";
import { createProgressIndicator } from "@/lib/actions";
import { INDICATOR_TYPES, INDICATOR_TYPE_LABELS } from "@/lib/constants";
import { ClassIndicatorList, IndicatorTypeTabs, activeIndicatorType } from "@/components/ProgressIndicators";
import { ApplyTemplatePanel } from "@/components/ApplyTemplatePanel";
import { usedByClassIds, usedByLabel } from "@/lib/templates";
import { Card, Field, PageHeader, btnPrimary, inputCls } from "@/components/ui";

export default async function ClassPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    indicator?: string;
    saved?: string;
    type?: string;
    template?: string;
    applied?: string;
    skipped?: string;
    from?: string;
    error?: string;
  }>;
}) {
  const { id } = await params;
  const {
    indicator: indicatorFlag, saved, type, template: previewId, applied, skipped, from, error: applyError,
  } = await searchParams;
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
          sourceTemplate: { select: { id: true, name: true } },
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

  // Library templates this class's indicators came from, with how many classes use each.
  const sourceTemplates = [
    ...new Map(
      cls.progressIndicators.filter((i) => i.sourceTemplate).map((i) => [i.sourceTemplate!.id, i.sourceTemplate!])
    ).values(),
  ];
  const templateUsage = sourceTemplates.length
    ? await prisma.progressIndicator.findMany({
        where: { sourceTemplateId: { in: sourceTemplates.map((t) => t.id) } },
        select: { sourceTemplateId: true, classId: true },
      })
    : [];
  const usedByCount = (templateId: string) =>
    usedByClassIds(templateUsage.filter((u) => u.sourceTemplateId === templateId)).length;

  // "Apply a template": only for people who can manage this class's indicators, and only
  // with templates (that have items) from the class's own center.
  const [applyOptions, preview, appliedFrom] = await Promise.all([
    canManage
      ? prisma.indicatorTemplate.findMany({
          where: { centerId: cls.centerId, items: { some: {} } },
          orderBy: { name: "asc" },
          select: { id: true, name: true, _count: { select: { items: true } } },
        })
      : [],
    canManage && previewId
      ? prisma.indicatorTemplate.findFirst({
          where: { id: previewId, centerId: cls.centerId },
          select: {
            id: true,
            name: true,
            description: true,
            items: { orderBy: { position: "asc" }, select: { id: true, type: true, title: true, description: true } },
          },
        })
      : null,
    applied && from
      ? prisma.indicatorTemplate.findFirst({ where: { id: from, centerId: cls.centerId }, select: { name: true } })
      : null,
  ]);
  const addedCount = Number(applied) || 0;
  const skippedCount = Number(skipped) || 0;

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
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="indicators" className="scroll-mt-20 font-display text-lg">
            Progress indicators
          </h2>
          {canManageTemplates(user, cls.centerId) && cls.progressIndicators.length > 0 && (
            <Link
              href={`/classes/${cls.id}/save-template`}
              className="text-sm font-semibold text-primary hover:underline"
            >
              Save as template
            </Link>
          )}
        </div>
        <p className="mb-2 text-sm text-ink-soft">
          Milestones, achievements, skills and goals for this class, tracked for each student. Parents see their
          own child&apos;s status.
        </p>
        {sourceTemplates.length > 0 && (
          <div className="mb-3 rounded-lg border border-line bg-mist/60 px-3 py-2 text-sm">
            <span className="font-semibold">Templates used:</span>
            <ul className="mt-0.5 space-y-0.5">
              {sourceTemplates.map((t) => (
                <li key={t.id}>
                  <Link href={`/library/${t.id}`} className="font-semibold text-primary hover:underline">
                    {t.name}
                  </Link>
                  <span className="text-ink-soft"> · {usedByLabel(usedByCount(t.id)).toLowerCase()}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {appliedFrom && addedCount > 0 && (
          <p role="status" className="mb-2 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
            Added {addedCount} indicator{addedCount === 1 ? "" : "s"} from &ldquo;{appliedFrom.name}&rdquo;
            {skippedCount > 0 && ` · ${skippedCount} skipped (already in class)`}.
          </p>
        )}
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

      {canManage && (
        <ApplyTemplatePanel
          classId={cls.id}
          templates={applyOptions.map((t) => ({ id: t.id, name: t.name, itemCount: t._count.items }))}
          preview={preview && preview.items.length > 0 ? preview : null}
          existing={cls.progressIndicators}
          error={applyError}
          canCreateTemplates={canManageTemplates(user, cls.centerId)}
        />
      )}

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
