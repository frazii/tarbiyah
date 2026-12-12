import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, canViewTemplateLibrary, canManageTemplates } from "@/lib/auth";
import { centerScope } from "@/lib/scope";
import { formatDate } from "@/lib/format";
import { templateTypeSummary, usedByClassIds, usedByLabel } from "@/lib/templates";
import { Card, EmptyState, PageHeader, btnPrimary } from "@/components/ui";

type TemplateCard = {
  id: string;
  name: string;
  description: string | null;
  updatedAt: Date;
  items: { type: string }[];
  appliedIndicators: { classId: string }[];
};

function TemplateGrid({ templates }: { templates: TemplateCard[] }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {templates.map((t) => {
        const used = usedByClassIds(t.appliedIndicators).length;
        return (
          <Card key={t.id} className="flex flex-col">
            <Link href={`/library/${t.id}`} className="font-display text-lg hover:text-primary">
              {t.name}
            </Link>
            {t.description && <p className="mt-1 text-sm text-ink-soft">{t.description}</p>}
            <p className="mt-2 text-xs font-semibold text-primary-dark">
              {t.items.length} item{t.items.length === 1 ? "" : "s"}
              {t.items.length > 0 && <span className="font-normal text-ink-soft"> · {templateTypeSummary(t.items)}</span>}
            </p>
            <p className="mt-1 text-xs text-ink-soft">
              {usedByLabel(used)} · Updated {formatDate(t.updatedAt)}
            </p>
            <div className="mt-3">
              <Link
                href={`/library/${t.id}`}
                className="rounded-lg border border-line-strong bg-mist px-3 py-1.5 text-xs font-semibold text-primary-dark hover:bg-primary-soft"
              >
                Open
              </Link>
            </div>
          </Card>
        );
      })}
    </div>
  );
}

export default async function LibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ deleted?: string }>;
}) {
  const user = await requireUser();
  if (!canViewTemplateLibrary(user)) redirect("/dashboard");
  const { deleted } = await searchParams;
  const isSuper = user.role === "SUPER_ADMIN";
  const canCreate = isSuper || (!!user.centerId && canManageTemplates(user, user.centerId));

  const [templates, centers] = await Promise.all([
    prisma.indicatorTemplate.findMany({
      where: centerScope(user),
      orderBy: { name: "asc" },
      select: {
        id: true,
        name: true,
        description: true,
        updatedAt: true,
        centerId: true,
        items: { select: { type: true } },
        appliedIndicators: { select: { classId: true } },
      },
    }),
    isSuper ? prisma.center.findMany({ orderBy: { name: "asc" }, select: { id: true, name: true } }) : [],
  ]);

  return (
    <div>
      <PageHeader
        title="Indicator library"
        arabic="المكتبة"
        subtitle={
          canCreate
            ? "Reusable sets of milestones, achievements, skills and goals for your classes"
            : "Your center's reusable sets of milestones, achievements, skills and goals"
        }
        action={
          canCreate ? (
            <Link href="/library/new" className={btnPrimary}>
              New template
            </Link>
          ) : undefined
        }
      />

      {deleted === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
          Template deleted. Classes that used it keep their indicators and students&apos; progress.
        </p>
      )}

      {isSuper ? (
        <div className="space-y-8">
          {centers.map((c) => {
            const own = templates.filter((t) => t.centerId === c.id);
            return (
              <section key={c.id} aria-labelledby={`center-${c.id}`}>
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <h2 id={`center-${c.id}`} className="font-display text-xl">
                    {c.name}
                  </h2>
                  <Link href={`/library/new?center=${c.id}`} className="text-sm font-semibold text-primary hover:underline">
                    New template for this center
                  </Link>
                </div>
                {own.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-line bg-white px-4 py-3 text-sm text-ink-soft">
                    No templates yet.
                  </p>
                ) : (
                  <TemplateGrid templates={own} />
                )}
              </section>
            );
          })}
        </div>
      ) : templates.length === 0 ? (
        <EmptyState
          title="No templates yet"
          hint={
            canCreate
              ? "Create a template once — e.g. a Juz Amma hifz track — and reuse it across classes."
              : "Your center admin can create templates for the whole center."
          }
        />
      ) : (
        <TemplateGrid templates={templates} />
      )}
    </div>
  );
}
