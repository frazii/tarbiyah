import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, canViewTemplateLibrary, canManageTemplates } from "@/lib/auth";
import { createTemplate } from "@/lib/actions";
import { TEMPLATE_DESCRIPTION_MAX, TEMPLATE_NAME_MAX } from "@/lib/constants";
import { Card, Field, PageHeader, btnGhost, btnPrimary, inputCls } from "@/components/ui";

export default async function NewTemplatePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; name?: string; description?: string; center?: string }>;
}) {
  const user = await requireUser();
  if (!canViewTemplateLibrary(user)) redirect("/dashboard");
  const isSuper = user.role === "SUPER_ADMIN";
  // Only center admins (own center) and super admins create templates; teachers browse.
  if (!isSuper && !(user.centerId && canManageTemplates(user, user.centerId))) redirect("/library");

  const { error, name, description, center } = await searchParams;
  const centers = isSuper ? await prisma.center.findMany({ orderBy: { name: "asc" } }) : [];

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader
        title="New template"
        subtitle={isSuper ? "Add a reusable set of indicators to a center's library" : `For ${user.center?.name}'s library`}
      />
      <Card>
        <form action={createTemplate} className="space-y-4">
          {error === "invalid" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              Give the template a name.
            </p>
          )}
          {error === "duplicate" && (
            <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              This center already has a template called &ldquo;{name}&rdquo;. Choose a different name.
            </p>
          )}
          {isSuper && (
            <Field label="Center">
              <select name="centerId" required defaultValue={center} className={inputCls}>
                {centers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Template name">
            <input
              name="name"
              required
              maxLength={TEMPLATE_NAME_MAX}
              defaultValue={name}
              className={inputCls}
              placeholder="e.g. Juz Amma hifz track"
            />
          </Field>
          <Field label="Description (optional)">
            <textarea
              name="description"
              rows={3}
              maxLength={TEMPLATE_DESCRIPTION_MAX}
              defaultValue={description}
              className={inputCls}
              placeholder="e.g. Memorisation milestones from An-Naba to An-Nas"
            />
          </Field>
          <p className="text-xs text-ink-soft">You&apos;ll add the template&apos;s indicators on the next page.</p>
          <div className="flex flex-wrap gap-2">
            <button className={btnPrimary}>Create template</button>
            <Link href="/library" className={btnGhost}>
              Cancel
            </Link>
          </div>
        </form>
      </Card>
    </div>
  );
}
