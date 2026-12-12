import Link from "next/link";
import { applyTemplateToClass } from "@/lib/actions";
import { INDICATOR_TYPE_LABELS, type IndicatorType } from "@/lib/constants";
import { indicatorKey } from "@/lib/templates";
import { Badge, Card, btnGhost, btnPrimary, inputCls } from "./ui";

type TemplateOption = { id: string; name: string; itemCount: number };
type PreviewTemplate = {
  id: string;
  name: string;
  description: string | null;
  items: { id: string; type: string; title: string; description: string | null }[];
};

const ERRORS: Record<string, string> = {
  "none-selected": "Tick at least one indicator to add.",
  "all-present": "Every indicator in this template is already in the class.",
};

/**
 * "Apply a template" on the class page, for people who can manage the class's indicators.
 * Step 1 is a plain GET form (?template=<id>) so the preview works without JavaScript;
 * step 2 lists the template's items as ticked checkboxes, with items the class already
 * has (same type + title) shown disabled as "Already in class".
 */
export function ApplyTemplatePanel({
  classId,
  templates,
  preview,
  existing,
  error,
  canCreateTemplates,
}: {
  classId: string;
  templates: TemplateOption[];
  preview: PreviewTemplate | null;
  existing: { type: string; title: string }[];
  error?: string;
  canCreateTemplates: boolean;
}) {
  const have = new Set(existing.map((i) => indicatorKey(i.type, i.title)));
  const rows = preview?.items.map((item) => ({ ...item, present: have.has(indicatorKey(item.type, item.title)) }));
  const newCount = rows?.filter((r) => !r.present).length ?? 0;

  return (
    <Card className="mb-4">
      <h2 id="apply" className="scroll-mt-20 font-display text-lg">
        Apply a template
      </h2>
      <p className="mb-3 text-sm text-ink-soft">
        Add a ready-made set of indicators from your center&apos;s{" "}
        <Link href="/library" className="font-semibold text-primary hover:underline">
          indicator library
        </Link>
        . They become this class&apos;s own indicators — later changes to the template don&apos;t affect them.
      </p>

      {templates.length === 0 ? (
        <p className="text-sm text-ink-soft">
          {canCreateTemplates
            ? "There are no templates with indicators in the library yet. Create one in the indicator library."
            : "There are no templates with indicators in the library yet. Your center admin can create them."}
        </p>
      ) : (
        <form action={`/classes/${classId}#apply`} method="get" className="flex flex-col gap-2 sm:flex-row sm:items-end">
          <label className="block flex-1">
            <span className="mb-1 block text-sm font-semibold text-ink">Template</span>
            <select name="template" defaultValue={preview?.id ?? ""} required className={inputCls}>
              <option value="" disabled>
                Choose a template…
              </option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.itemCount} indicator{t.itemCount === 1 ? "" : "s"})
                </option>
              ))}
            </select>
          </label>
          <button className={btnGhost}>Preview</button>
        </form>
      )}

      {preview && rows && (
        <form action={applyTemplateToClass} className="mt-4 border-t border-line pt-4">
          <input type="hidden" name="classId" value={classId} />
          <input type="hidden" name="templateId" value={preview.id} />
          <p className="text-sm font-semibold">{preview.name}</p>
          {preview.description && <p className="text-sm text-ink-soft">{preview.description}</p>}
          <p className="mt-1 text-xs text-ink-soft">
            {newCount === 0
              ? "Every indicator in this template is already in the class."
              : `Untick any you don't want. ${newCount} of ${rows.length} can be added${
                  newCount < rows.length ? ` — ${rows.length - newCount} already in class` : ""
                }.`}
          </p>
          {error && ERRORS[error] && (
            <p role="alert" className="mt-2 rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
              {ERRORS[error]}
            </p>
          )}
          <ul className="mt-2 divide-y divide-line rounded-lg border border-line">
            {rows.map((item) => (
              <li key={item.id}>
                <label
                  className={`flex items-start gap-3 px-3 py-2.5 ${
                    item.present ? "cursor-not-allowed bg-mist/70" : "cursor-pointer hover:bg-primary-soft/40"
                  }`}
                >
                  <input
                    type="checkbox"
                    name="itemId"
                    value={item.id}
                    defaultChecked={!item.present}
                    disabled={item.present}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
                  />
                  <span className="min-w-0 flex-1">
                    <span className={`block text-sm font-semibold ${item.present ? "text-ink-soft" : ""}`}>
                      {item.title}
                    </span>
                    {item.description && <span className="block text-xs text-ink-soft">{item.description}</span>}
                  </span>
                  <span className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone="green">{INDICATOR_TYPE_LABELS[item.type as IndicatorType] ?? item.type}</Badge>
                    {item.present && <Badge tone="neutral">Already in class</Badge>}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex flex-wrap gap-2">
            {newCount > 0 && <button className={btnPrimary}>Add selected indicators</button>}
            <Link href={`/classes/${classId}`} className={btnGhost}>
              Cancel
            </Link>
          </div>
        </form>
      )}
    </Card>
  );
}
