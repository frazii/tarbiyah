import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, canViewTemplateLibrary, canManageTemplates } from "@/lib/auth";
import {
  addTemplateItem, deleteTemplate, moveTemplateItem, removeTemplateItem, updateTemplate,
} from "@/lib/actions";
import {
  INDICATOR_TYPES, INDICATOR_TYPE_LABELS, TEMPLATE_DESCRIPTION_MAX, TEMPLATE_ITEM_LIMIT, TEMPLATE_NAME_MAX,
  type IndicatorType,
} from "@/lib/constants";
import { formatDate } from "@/lib/format";
import { templateTypeSummary, usedByLabel } from "@/lib/templates";
import { Badge, Card, Field, PageHeader, btnPrimary, inputCls } from "@/components/ui";

const ITEM_MESSAGES: Record<string, string> = {
  "item-added": "Indicator added to the template.",
  "item-updated": "Indicator updated.",
  "item-removed": "Indicator removed from the template.",
};

const ITEM_ERRORS: Record<string, string> = {
  "item-invalid": "Give the indicator a title and choose a type.",
  "item-duplicate": "This template already has an indicator with that type and title.",
  "item-limit": `A template can hold up to ${TEMPLATE_ITEM_LIMIT} indicators. Remove one before adding another.`,
};

/** Small square ↑ / ↓ button; each is its own form so reordering works without JavaScript. */
function MoveButton({ itemId, direction, title }: { itemId: string; direction: "up" | "down"; title: string }) {
  return (
    <form action={moveTemplateItem}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="direction" value={direction} />
      <button
        aria-label={`Move "${title}" ${direction}`}
        title={direction === "up" ? "Move up" : "Move down"}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-line-strong bg-mist text-sm font-bold text-primary-dark hover:bg-primary-soft focus:outline-none focus:ring-2 focus:ring-primary/40"
      >
        {direction === "up" ? "↑" : "↓"}
      </button>
    </form>
  );
}

export default async function TemplatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{
    created?: string;
    saved?: string;
    moved?: string;
    error?: string;
    type?: string;
    title?: string;
    description?: string;
  }>;
}) {
  const { id } = await params;
  const { created, saved, moved, error, type: typedType, title: typedTitle, description: typedDescription } =
    await searchParams;
  const user = await requireUser();
  if (!canViewTemplateLibrary(user)) redirect("/dashboard");

  const template = await prisma.indicatorTemplate.findUnique({
    where: { id },
    include: {
      center: { select: { name: true } },
      createdBy: { select: { name: true } },
      items: { orderBy: { position: "asc" } },
      appliedIndicators: {
        select: { class: { select: { id: true, name: true, teacher: { select: { name: true } } } } },
      },
    },
  });
  if (!template) notFound();
  // Tenant isolation: another center's template redirects away without revealing it.
  if (user.role !== "SUPER_ADMIN" && template.centerId !== user.centerId) redirect("/library");
  const canManage = canManageTemplates(user, template.centerId);

  const usedBy = [...new Map(template.appliedIndicators.map((a) => [a.class.id, a.class])).values()].sort(
    (a, b) => a.name.localeCompare(b.name)
  );
  const itemCount = template.items.length;

  return (
    <div className="mx-auto max-w-3xl">
      <Link href="/library" className="mb-3 inline-block text-sm font-semibold text-primary hover:underline">
        ← Indicator library
      </Link>
      <PageHeader
        title={template.name}
        subtitle={`${template.center.name} · ${itemCount} item${itemCount === 1 ? "" : "s"} · Created by ${template.createdBy.name} on ${formatDate(template.createdAt)}`}
      />
      {template.description && <p className="-mt-3 mb-5 text-sm text-ink-soft">{template.description}</p>}

      {created === "1" && (
        <p role="status" className="mb-4 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
          Template created.
        </p>
      )}
      {created === "class" && (
        <p role="status" className="mb-4 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
          Template created from the class&apos;s indicators. Students&apos; progress was not copied.
        </p>
      )}
      {saved === "details" && (
        <p role="status" className="mb-4 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
          Template updated.
        </p>
      )}

      {saved && ITEM_MESSAGES[saved] && (
        <p role="status" className="mb-4 rounded-lg bg-primary-soft px-3 py-2 text-sm text-primary-dark">
          {ITEM_MESSAGES[saved]}
        </p>
      )}

      <Card className="mb-4">
        <div className="mb-1 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="items" className="scroll-mt-20 font-display text-lg">
            Indicators
          </h2>
          {itemCount > 0 && <span className="text-xs text-ink-soft">{templateTypeSummary(template.items)}</span>}
        </div>
        {itemCount === 0 ? (
          <p className="py-3 text-sm text-ink-soft">
            {canManage ? "No items yet. Add the first indicator below." : "No items yet."}
          </p>
        ) : (
          <ol className="divide-y divide-line">
            {template.items.map((item, i) => (
              <li
                key={item.id}
                id={`item-${item.id}`}
                className={`scroll-mt-20 py-3 ${moved === item.id ? "-mx-2 rounded-lg bg-primary-soft/50 px-2" : ""}`}
              >
                <div className="flex items-start gap-3">
                  <span className="mt-0.5 w-5 shrink-0 text-right text-xs font-semibold text-ink-soft">{i + 1}.</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold">{item.title}</p>
                    {item.description && <p className="mt-0.5 text-sm text-ink-soft">{item.description}</p>}
                  </div>
                  <Badge tone="green">{INDICATOR_TYPE_LABELS[item.type as IndicatorType] ?? item.type}</Badge>
                </div>
                {canManage && (
                  <div className="mt-2 flex flex-wrap items-center gap-2 pl-8">
                    {i > 0 ? (
                      <MoveButton itemId={item.id} direction="up" title={item.title} />
                    ) : (
                      <span className="h-8 w-8" aria-hidden />
                    )}
                    {i < itemCount - 1 ? (
                      <MoveButton itemId={item.id} direction="down" title={item.title} />
                    ) : (
                      <span className="h-8 w-8" aria-hidden />
                    )}
                    <Link
                      href={`/library/${template.id}/items/${item.id}`}
                      aria-label={`Edit "${item.title}"`}
                      className="ml-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-primary hover:bg-primary-soft hover:underline"
                    >
                      Edit
                    </Link>
                    <form action={removeTemplateItem}>
                      <input type="hidden" name="itemId" value={item.id} />
                      <button
                        aria-label={`Remove "${item.title}" from the template`}
                        className="rounded-lg px-2 py-1.5 text-xs font-semibold text-danger hover:bg-danger-soft hover:underline"
                      >
                        Remove
                      </button>
                    </form>
                  </div>
                )}
              </li>
            ))}
          </ol>
        )}

        {canManage &&
          (itemCount >= TEMPLATE_ITEM_LIMIT ? (
            <p id="add-item" className="mt-4 border-t border-line pt-4 text-sm text-ink-soft">
              This template has reached the limit of {TEMPLATE_ITEM_LIMIT} indicators.
            </p>
          ) : (
            <form action={addTemplateItem} className="mt-4 space-y-3 border-t border-line pt-4">
              <p id="add-item" className="scroll-mt-20 text-sm font-semibold">
                Add indicator to template{" "}
                <span className="font-normal text-ink-soft">
                  · {itemCount} of {TEMPLATE_ITEM_LIMIT} used
                </span>
              </p>
              {error && ITEM_ERRORS[error] && (
                <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                  {ITEM_ERRORS[error]}
                </p>
              )}
              <input type="hidden" name="id" value={template.id} />
              <div className="grid gap-3 sm:grid-cols-[10rem_1fr]">
                <Field label="Type">
                  <select
                    name="type"
                    defaultValue={
                      (INDICATOR_TYPES as readonly string[]).includes(typedType ?? "") ? typedType : undefined
                    }
                    className={inputCls}
                  >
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
                    defaultValue={error ? typedTitle : undefined}
                    className={inputCls}
                    placeholder="e.g. Memorise Surah An-Naba to An-Nazi'at"
                  />
                </Field>
              </div>
              <Field label="Details (optional)">
                <input
                  name="description"
                  maxLength={500}
                  defaultValue={error ? typedDescription : undefined}
                  className={inputCls}
                  placeholder="e.g. Recited from memory with correct tajweed"
                />
              </Field>
              <button className={btnPrimary}>Add indicator</button>
            </form>
          ))}
      </Card>

      <Card className="mb-4">
        <h2 className="font-display text-lg">{usedByLabel(usedBy.length)}</h2>
        {usedBy.length > 0 ? (
          <ul className="mt-2 divide-y divide-line">
            {usedBy.map((c) => (
              <li key={c.id} className="flex items-center justify-between py-2">
                <Link href={`/classes/${c.id}`} className="text-sm font-semibold hover:text-primary">
                  {c.name}
                </Link>
                <span className="text-xs text-ink-soft">{c.teacher?.name ?? "No teacher assigned"}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-ink-soft">
            To use it, open a class and choose <span className="font-semibold">Apply a template</span>. Classes
            using it will be listed here.
          </p>
        )}
      </Card>

      {canManage && (
        <>
          <Card className="mb-4">
            <h2 id="details" className="scroll-mt-20 font-display text-lg">
              Template details
            </h2>
            <form action={updateTemplate} className="mt-3 space-y-4">
              {error === "invalid" && (
                <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                  Give the template a name.
                </p>
              )}
              {error === "duplicate" && (
                <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                  This center already has another template with that name. Choose a different name.
                </p>
              )}
              <input type="hidden" name="id" value={template.id} />
              <Field label="Template name">
                <input
                  name="name"
                  required
                  maxLength={TEMPLATE_NAME_MAX}
                  defaultValue={template.name}
                  className={inputCls}
                />
              </Field>
              <Field label="Description (optional)">
                <textarea
                  name="description"
                  rows={3}
                  maxLength={TEMPLATE_DESCRIPTION_MAX}
                  defaultValue={template.description ?? ""}
                  className={inputCls}
                />
              </Field>
              <p className="text-xs text-ink-soft">
                Changes apply to the library only — classes that already used this template keep their indicators
                as they are.
              </p>
              <button className={btnPrimary}>Save details</button>
            </form>
          </Card>

          <Card className="border-danger/30">
            <h2 id="delete" className="scroll-mt-20 font-display text-lg text-danger">
              Delete template
            </h2>
            <p className="mt-1 text-sm text-ink-soft">
              Removes &ldquo;{template.name}&rdquo; and its {itemCount === 1 ? "1 item" : `${itemCount} items`}{" "}
              from the library. This can&apos;t be undone.
            </p>
            <p className="mt-1 text-sm text-ink-soft">
              {usedBy.length > 0
                ? `Classes that used it (${usedBy.length}) keep their indicators and students' progress.`
                : "No class uses it, so no class is affected."}
            </p>
            <form action={deleteTemplate} className="mt-4 space-y-3">
              {error === "confirm" && (
                <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
                  Tick the box to confirm you want to delete this template.
                </p>
              )}
              <input type="hidden" name="id" value={template.id} />
              <label className="flex items-start gap-2 text-sm">
                <input type="checkbox" name="confirm" required className="mt-0.5 h-4 w-4 accent-danger" />
                <span>Yes, delete this template from the library</span>
              </label>
              <button className="inline-flex items-center justify-center rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white hover:bg-danger/90 focus:outline-none focus:ring-2 focus:ring-danger/50 focus:ring-offset-2">
                Delete template
              </button>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
