import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, canManageClassIndicators } from "@/lib/auth";
import { deleteProgressIndicator, updateProgressIndicator } from "@/lib/actions";
import { INDICATOR_TYPES, INDICATOR_TYPE_LABELS } from "@/lib/constants";
import { Card, Field, PageHeader, btnGhost, btnPrimary, inputCls } from "@/components/ui";

export default async function EditIndicatorPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; indicatorId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id, indicatorId } = await params;
  const { error } = await searchParams;
  const user = await requireUser();

  const indicator = await prisma.progressIndicator.findUnique({
    where: { id: indicatorId },
    include: {
      class: { include: { center: true } },
      _count: { select: { statuses: { where: { status: "COMPLETED" } } } },
    },
  });
  if (!indicator || indicator.classId !== id) notFound();
  // Same people who can create: the class teacher, its center's admins, super admins.
  if (!canManageClassIndicators(user, indicator.class)) redirect(`/classes/${id}`);

  const completed = indicator._count.statuses;
  const classHref = `/classes/${id}#indicator-${indicator.id}`;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="Edit progress indicator"
        subtitle={`${indicator.class.name} · ${indicator.class.center.name}`}
      />

      <Card>
        <form action={updateProgressIndicator} className="space-y-4">
          {error === "invalid" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              Give the indicator a title and choose a type.
            </p>
          )}
          <input type="hidden" name="id" value={indicator.id} />
          <Field label="Type">
            <select name="type" defaultValue={indicator.type} className={inputCls}>
              {INDICATOR_TYPES.map((t) => (
                <option key={t} value={t}>{INDICATOR_TYPE_LABELS[t]}</option>
              ))}
            </select>
          </Field>
          <Field label="Title">
            <input name="title" required maxLength={120} defaultValue={indicator.title} className={inputCls} />
          </Field>
          <Field label="Details (optional)">
            <input name="description" maxLength={500} defaultValue={indicator.description ?? ""} className={inputCls} />
          </Field>
          <p className="text-xs text-ink-soft">Students&apos; Pending / Completed statuses are kept when you save.</p>
          <div className="flex flex-wrap gap-2">
            <button className={btnPrimary}>Save changes</button>
            <Link href={classHref} className={btnGhost}>
              Cancel
            </Link>
          </div>
        </form>
      </Card>

      <Card className="mt-4 border-danger/30">
        <h2 className="font-display text-lg text-danger">Delete indicator</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Removes &ldquo;{indicator.title}&rdquo; from the class and deletes every student&apos;s status on it
          {completed > 0
            ? ` — it is currently completed for ${completed} student${completed === 1 ? "" : "s"}`
            : ""}
          . Parents will no longer see it. This can&apos;t be undone.
        </p>
        <p className="mt-1 text-sm text-ink-soft">
          Added to the wrong class? Delete it here, then add it on the right class.
        </p>
        <form action={deleteProgressIndicator} className="mt-4 space-y-3">
          {error === "confirm" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              Tick the box to confirm you want to delete this indicator.
            </p>
          )}
          <input type="hidden" name="id" value={indicator.id} />
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" name="confirm" required className="mt-0.5 h-4 w-4 accent-danger" />
            <span>Yes, delete this indicator and all student statuses on it</span>
          </label>
          <button className="inline-flex items-center justify-center rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white hover:bg-danger/90 focus:outline-none focus:ring-2 focus:ring-danger/50 focus:ring-offset-2">
            Delete indicator
          </button>
        </form>
      </Card>
    </div>
  );
}
