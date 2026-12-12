import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, isStaff, canManageTemplates } from "@/lib/auth";
import { saveClassAsTemplate } from "@/lib/actions";
import {
  INDICATOR_TYPE_LABELS, TEMPLATE_DESCRIPTION_MAX, TEMPLATE_ITEM_LIMIT, TEMPLATE_NAME_MAX, type IndicatorType,
} from "@/lib/constants";
import { Badge, Card, Field, PageHeader, btnGhost, btnPrimary, inputCls } from "@/components/ui";

const ERRORS: Record<string, string> = {
  invalid: "Give the template a name.",
  duplicate: "This center already has a template with that name. Choose a different name.",
  "none-selected": "Tick at least one indicator to include.",
  "too-many": `A template can hold up to ${TEMPLATE_ITEM_LIMIT} indicators. Untick some and try again.`,
};

export default async function SaveClassAsTemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; name?: string; description?: string; pick?: string | string[] }>;
}) {
  const { id } = await params;
  const { error, name, description, pick } = await searchParams;
  const user = await requireUser();
  if (!isStaff(user)) redirect("/dashboard");

  const cls = await prisma.classRoom.findUnique({
    where: { id },
    include: {
      center: { select: { name: true } },
      progressIndicators: {
        orderBy: { createdAt: "asc" },
        select: { id: true, type: true, title: true, description: true },
      },
    },
  });
  if (!cls) notFound();
  if (user.role !== "SUPER_ADMIN" && cls.centerId !== user.centerId) redirect("/classes");
  // Only the center's admins (or a super admin) add to the library; teachers are sent back.
  if (!canManageTemplates(user, cls.centerId)) redirect(`/classes/${id}`);

  const indicators = cls.progressIndicators;
  // After a validation error, restore the previous ticks; otherwise tick the first 10.
  const picked = error ? new Set(Array.isArray(pick) ? pick : pick ? [pick] : []) : null;
  const isTicked = (indicatorId: string, index: number) =>
    picked ? picked.has(indicatorId) : index < TEMPLATE_ITEM_LIMIT;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Save as template" subtitle={`From ${cls.name} · ${cls.center.name}`} />
      <Card>
        {indicators.length === 0 ? (
          <div className="space-y-3">
            <p className="text-sm text-ink-soft">This class has no progress indicators to save yet.</p>
            <Link href={`/classes/${id}`} className={btnGhost}>
              Back to class
            </Link>
          </div>
        ) : (
          <form action={saveClassAsTemplate} className="space-y-4">
            {error && ERRORS[error] && (
              <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                {ERRORS[error]}
              </p>
            )}
            <input type="hidden" name="classId" value={cls.id} />
            <Field label="Template name">
              <input
                name="name"
                required
                maxLength={TEMPLATE_NAME_MAX}
                defaultValue={error ? name : cls.name}
                className={inputCls}
              />
            </Field>
            <Field label="Description (optional)">
              <textarea
                name="description"
                rows={2}
                maxLength={TEMPLATE_DESCRIPTION_MAX}
                defaultValue={error ? description : cls.description ?? ""}
                className={inputCls}
              />
            </Field>

            <fieldset>
              <legend className="mb-1 text-sm font-semibold text-ink">Indicators to include</legend>
              <p className="mb-2 text-xs text-ink-soft">
                Only the type, title and details are copied — students&apos; progress stays with the class.
                {indicators.length > TEMPLATE_ITEM_LIMIT &&
                  ` This class has ${indicators.length} indicators; a template holds up to ${TEMPLATE_ITEM_LIMIT}, so the first ${TEMPLATE_ITEM_LIMIT} are ticked.`}
              </p>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {indicators.map((ind, i) => (
                  <li key={ind.id}>
                    <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-primary-soft/40">
                      <input
                        type="checkbox"
                        name="indicatorId"
                        value={ind.id}
                        defaultChecked={isTicked(ind.id, i)}
                        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-semibold">{ind.title}</span>
                        {ind.description && <span className="block text-xs text-ink-soft">{ind.description}</span>}
                      </span>
                      <Badge tone="green">{INDICATOR_TYPE_LABELS[ind.type as IndicatorType] ?? ind.type}</Badge>
                    </label>
                  </li>
                ))}
              </ul>
            </fieldset>

            <div className="flex flex-wrap gap-2">
              <button className={btnPrimary}>Save template</button>
              <Link href={`/classes/${id}`} className={btnGhost}>
                Cancel
              </Link>
            </div>
          </form>
        )}
      </Card>
    </div>
  );
}
