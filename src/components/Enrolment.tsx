import type { EnrolmentEvent } from "@/lib/enrollment";
import { formatDate } from "@/lib/format";
import { Badge } from "./ui";

const KIND: Record<EnrolmentEvent["kind"], { label: string; tone: string }> = {
  ENROLLED: { label: "Enrolled", tone: "green" },
  TRANSFERRED: { label: "Transferred", tone: "neutral" },
  WITHDRAWN: { label: "Withdrawn", tone: "amber" },
};

function describe(e: EnrolmentEvent) {
  if (e.kind === "TRANSFERRED") return `Transferred from ${e.fromClassName} to ${e.className}`;
  if (e.kind === "WITHDRAWN") return `Withdrawn from ${e.className}`;
  return `Enrolled in ${e.className}`;
}

/**
 * Newest-first enrolment history (who changed what, when and why). Read-only; shown to
 * staff and to the student's parent — reasons included.
 */
export function EnrolmentHistory({ events }: { events: EnrolmentEvent[] }) {
  if (events.length === 0) {
    return <p className="py-2 text-sm text-ink-soft">No class enrolments recorded yet.</p>;
  }
  return (
    <ol className="divide-y divide-line" aria-label="Enrolment history">
      {events.map((e) => (
        <li key={e.key} className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1 py-2.5">
          <div className="min-w-[12rem] flex-1">
            <p className="text-sm font-semibold">{describe(e)}</p>
            <p className="mt-0.5 text-xs text-ink-soft">
              {formatDate(e.date)} · {e.by ? `by ${e.by}` : "imported from earlier records"}
            </p>
            {e.reason && <p className="mt-0.5 text-xs text-ink">Reason: {e.reason}</p>}
          </div>
          <Badge tone={KIND[e.kind].tone}>{KIND[e.kind].label}</Badge>
        </li>
      ))}
    </ol>
  );
}
