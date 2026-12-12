import { INDICATOR_TYPES, INDICATOR_TYPE_LABELS, INDICATOR_TYPE_PLURALS, type IndicatorType } from "./constants";

/** Trim and collapse inner whitespace — how template names are stored. */
export function cleanTemplateName(raw: string) {
  return raw.trim().replace(/\s+/g, " ");
}

/** Comparison key for the per-center unique-name rule (case- and spacing-insensitive). */
export function templateNameKey(name: string) {
  return cleanTemplateName(name).toLowerCase();
}

/** "2 milestones · 1 goal", in the standard type order; "No items yet" when empty. */
export function templateTypeSummary(items: { type: string }[]) {
  if (items.length === 0) return "No items yet";
  return INDICATOR_TYPES.map((t) => {
    const n = items.filter((i) => i.type === t).length;
    if (n === 0) return null;
    return `${n} ${(n === 1 ? INDICATOR_TYPE_LABELS[t] : INDICATOR_TYPE_PLURALS[t as IndicatorType]).toLowerCase()}`;
  })
    .filter(Boolean)
    .join(" · ");
}

/** Distinct classes holding at least one indicator copied from the template. */
export function usedByClassIds(applied: { classId: string }[]) {
  return [...new Set(applied.map((a) => a.classId))];
}

export function usedByLabel(count: number) {
  return count === 0 ? "Not used by any class yet" : `Used by ${count} class${count === 1 ? "" : "es"}`;
}

/**
 * Comparison key for "the same indicator": same type and same title, ignoring case and
 * spacing. Used to reject duplicate items within a template and (Step 4) to skip items a
 * class already has.
 */
export function indicatorKey(type: string, title: string) {
  return `${type}|${title.trim().replace(/\s+/g, " ").toLowerCase()}`;
}
