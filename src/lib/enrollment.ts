// Class enrolment helpers. A student can be actively enrolled in several classes at once;
// ended enrolments (transferred / withdrawn) are kept as history. See the Enrollment model.

export const ENROLLMENT_STATUSES = ["ACTIVE", "TRANSFERRED", "WITHDRAWN"] as const;
export type EnrollmentStatus = (typeof ENROLLMENT_STATUSES)[number];

/** How long a transfer / withdrawal stays highlighted on the parent dashboard. */
export const RECENT_CHANGE_DAYS = 14;

/** Start of the "recent enrolment changes" window (see RECENT_CHANGE_DAYS). */
export function recentChangeCutoff(now = new Date()) {
  return new Date(now.getTime() - RECENT_CHANGE_DAYS * 86_400_000);
}

/** Prisma `where` fragment for enrolments that are currently running. */
export const ACTIVE_ENROLLMENT = { status: "ACTIVE" } as const;

/** Prisma `where` fragment (on Student) for students actively enrolled in a class. */
export function activelyEnrolledIn(classId: string) {
  return { enrollments: { some: { classId, status: "ACTIVE" } } };
}

/**
 * Prisma `where` (on Student) for the attendance roll of a class on a date: everyone
 * actively enrolled, plus anyone who already has a mark for that class and date (e.g.
 * marked last week, transferred since). Used both to render the roll and to limit what
 * saving it may write.
 */
export function rollWhere(classId: string, date: string) {
  return {
    OR: [activelyEnrolledIn(classId), { attendance: { some: { classId, date } } }],
  };
}

/** "Hifz Level 1, Tajweed & Tilawah" — or null when the student is in no class. */
export function classNames(enrollments: { class: { name: string } }[]): string | null {
  if (enrollments.length === 0) return null;
  return enrollments
    .map((e) => e.class.name)
    .sort((a, b) => a.localeCompare(b))
    .join(", ");
}

/** Prisma `include` for an enrolment with everything the history needs. */
export const HISTORY_INCLUDE = {
  class: { select: { id: true, name: true } },
  enrolledBy: { select: { name: true } },
  endedBy: { select: { name: true } },
  transferredFrom: {
    select: {
      endedAt: true,
      endReason: true,
      class: { select: { id: true, name: true } },
      endedBy: { select: { name: true } },
    },
  },
} as const;

type HistoryRow = {
  id: string;
  status: string;
  startedAt: Date;
  endedAt: Date | null;
  endReason: string | null;
  class: { id: string; name: string };
  enrolledBy: { name: string } | null;
  endedBy: { name: string } | null;
  transferredFrom: {
    endedAt: Date | null;
    endReason: string | null;
    class: { id: string; name: string };
    endedBy: { name: string } | null;
  } | null;
};

export type EnrolmentEvent = {
  key: string;
  kind: "ENROLLED" | "TRANSFERRED" | "WITHDRAWN";
  date: Date;
  className: string;
  fromClassName?: string; // transfers only
  by: string | null; // null = imported from the former single-class records
  reason: string | null;
};

/**
 * Turn a student's enrolment rows into a newest-first history:
 *  - a row created by a transfer → one "Transferred from A to B" event (the old row's end)
 *  - any other row → "Enrolled in X"
 *  - a WITHDRAWN row → also "Withdrawn from X"
 */
export function enrolmentHistory(rows: HistoryRow[]): EnrolmentEvent[] {
  const events: EnrolmentEvent[] = [];
  for (const r of rows) {
    const from = r.transferredFrom;
    if (from) {
      events.push({
        key: `${r.id}-in`,
        kind: "TRANSFERRED",
        date: from.endedAt ?? r.startedAt,
        className: r.class.name,
        fromClassName: from.class.name,
        by: from.endedBy?.name ?? null,
        reason: from.endReason,
      });
    } else {
      events.push({
        key: `${r.id}-in`,
        kind: "ENROLLED",
        date: r.startedAt,
        className: r.class.name,
        by: r.enrolledBy?.name ?? null,
        reason: null,
      });
    }
    if (r.status === "WITHDRAWN") {
      events.push({
        key: `${r.id}-out`,
        kind: "WITHDRAWN",
        date: r.endedAt ?? r.startedAt,
        className: r.class.name,
        by: r.endedBy?.name ?? null,
        reason: r.endReason,
      });
    }
  }
  // Newest first; at the same instant, show the leaving event above the joining one.
  const rank = (e: EnrolmentEvent) => (e.kind === "ENROLLED" ? 1 : 0);
  return events.sort((a, b) => b.date.getTime() - a.date.getTime() || rank(a) - rank(b));
}
