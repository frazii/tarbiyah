import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, canViewTemplateLibrary, canManageTemplates } from "@/lib/auth";
import { updateTemplateItem } from "@/lib/actions";
import { INDICATOR_TYPES, INDICATOR_TYPE_LABELS } from "@/lib/constants";
import { Card, Field, PageHeader, btnGhost, btnPrimary, inputCls } from "@/components/ui";

export default async function EditTemplateItemPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string; itemId: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id, itemId } = await params;
  const { error } = await searchParams;
  const user = await requireUser();
  if (!canViewTemplateLibrary(user)) redirect("/dashboard");

  const item = await prisma.indicatorTemplateItem.findUnique({
    where: { id: itemId },
    include: { template: { include: { center: { select: { name: true } } } } },
  });
  if (!item || item.templateId !== id) notFound();
  if (user.role !== "SUPER_ADMIN" && item.template.centerId !== user.centerId) redirect("/library");
  // Teachers can read the template but not edit it.
  if (!canManageTemplates(user, item.template.centerId)) redirect(`/library/${id}`);

  const backHref = `/library/${id}#item-${item.id}`;

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Edit template indicator" subtitle={`${item.template.name} · ${item.template.center.name}`} />
      <Card>
        <form action={updateTemplateItem} className="space-y-4">
          {error === "invalid" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              Give the indicator a title and choose a type.
            </p>
          )}
          {error === "duplicate" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              This template already has another indicator with that type and title.
            </p>
          )}
          <input type="hidden" name="itemId" value={item.id} />
          <Field label="Type">
            <select name="type" defaultValue={item.type} className={inputCls}>
              {INDICATOR_TYPES.map((t) => (
                <option key={t} value={t}>{INDICATOR_TYPE_LABELS[t]}</option>
              ))}
            </select>
          </Field>
          <Field label="Title">
            <input name="title" required maxLength={120} defaultValue={item.title} className={inputCls} />
          </Field>
          <Field label="Details (optional)">
            <input name="description" maxLength={500} defaultValue={item.description ?? ""} className={inputCls} />
          </Field>
          <p className="text-xs text-ink-soft">
            Changes apply to the template only — classes that already used it keep their indicators as they are.
          </p>
          <div className="flex flex-wrap gap-2">
            <button className={btnPrimary}>Save changes</button>
            <Link href={backHref} className={btnGhost}>
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
