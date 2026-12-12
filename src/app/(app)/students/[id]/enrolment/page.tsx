import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { enrollStudent, transferStudent, withdrawFromAllClasses, withdrawStudent } from "@/lib/actions";
import { ACTIVE_ENROLLMENT, HISTORY_INCLUDE, enrolmentHistory } from "@/lib/enrollment";
import { formatDate, fullName } from "@/lib/format";
import { EnrolmentHistory } from "@/components/Enrolment";
import { Card, Field, PageHeader, btnGhost, btnPrimary, inputCls } from "@/components/ui";

const DONE: Record<string, string> = {
  enrolled: "Enrolled in the class.",
  transferred: "Transfer saved.",
  withdrawn: "Withdrawn from the class.",
  "withdrawn-all": "Withdrawn from all classes. The student remains part of the center.",
};

const ERRORS: Record<string, string> = {
  reason: "Enter a reason for the transfer. It is required, and the parent can see it.",
  class: "That class isn't available for this student. Choose a class at the student's own center.",
  already: "The student is already enrolled in that class.",
  inactive: "That enrolment has already ended. The classes below are up to date.",
  confirm: "Tick the box to confirm withdrawing the student from all classes.",
  none: "The student isn't in any class, so there is nothing to withdraw from.",
};

const dangerBtn =
  "inline-flex items-center justify-center rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white hover:bg-danger/90 focus:outline-none focus:ring-2 focus:ring-danger/50 focus:ring-offset-2";
const summaryCls =
  "cursor-pointer list-none rounded-lg text-sm font-semibold text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 [&::-webkit-details-marker]:hidden";

/** Center admins (own center) and super admins: enrol, transfer and withdraw a student. */
export default async function ManageEnrolmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ done?: string; error?: string }>;
}) {
  const { id } = await params;
  const { done, error } = await searchParams;
  const user = await requireRole("SUPER_ADMIN", "ADMIN");

  const student = await prisma.student.findUnique({
    where: { id },
    include: {
      center: true,
      enrollments: {
        where: ACTIVE_ENROLLMENT,
        include: { class: { include: { teacher: true } } },
        orderBy: { class: { name: "asc" } },
      },
    },
  });
  if (!student) notFound();
  if (user.role !== "SUPER_ADMIN" && student.centerId !== user.centerId) redirect("/students");

  const [centerClasses, rows] = await Promise.all([
    prisma.classRoom.findMany({ where: { centerId: student.centerId }, orderBy: { name: "asc" } }),
    prisma.enrollment.findMany({ where: { studentId: id }, include: HISTORY_INCLUDE }),
  ]);
  const activeClassIds = new Set(student.enrollments.map((e) => e.classId));
  // Classes this student can still join: same center, not already in them.
  const joinable = centerClasses.filter((c) => !activeClassIds.has(c.id));
  const history = enrolmentHistory(rows);
  const name = fullName(student);

  return (
    <div className="mx-auto max-w-2xl">
      <PageHeader
        title="Manage enrolment"
        subtitle={`${name} · ${student.center.name}`}
        action={
          <Link href={`/students/${id}`} className={btnGhost}>
            Back to profile
          </Link>
        }
      />

      {done && DONE[done] && (
        <p role="status" className="mb-4 rounded-lg bg-primary-soft px-4 py-3 text-sm font-semibold text-primary-dark">
          {DONE[done]}
        </p>
      )}
      {error && ERRORS[error] && (
        <p role="alert" className="mb-4 rounded-lg bg-danger-soft px-4 py-3 text-sm text-danger">
          {ERRORS[error]}
        </p>
      )}

      {/* Current classes, each with transfer / withdraw */}
      <Card className="mb-4">
        <h2 className="mb-1 font-display text-lg">Current classes</h2>
        <p className="mb-3 text-sm text-ink-soft">
          Transferring or withdrawing keeps the student&apos;s attendance, progress and fees. Their history shows the
          change, the date and who made it. The parent can see it, including the reason.
        </p>
        {student.enrollments.length === 0 ? (
          <p className="rounded-lg bg-amber-soft px-3 py-2 text-sm text-amber">
            {name} is not in any class. They remain part of the center. Enrol them below.
          </p>
        ) : (
          <ul className="space-y-3">
            {student.enrollments.map((e) => (
              <li
                key={e.id}
                id={`enrollment-${e.id}`}
                className="scroll-mt-20 rounded-lg border border-line p-4"
              >
                <p className="font-semibold">{e.class.name}</p>
                <p className="text-xs text-ink-soft">
                  Since {formatDate(e.startedAt)}
                  {e.class.teacher ? ` · ${e.class.teacher.name}` : ""}
                  {e.class.schedule ? ` · ${e.class.schedule}` : ""}
                </p>

                <details className="mt-3 border-t border-line pt-3">
                  <summary className={summaryCls}>Transfer to another class</summary>
                  {joinable.length === 0 ? (
                    <p className="mt-2 text-sm text-ink-soft">
                      No other classes at this center. The student is already in all of them.
                    </p>
                  ) : (
                    <form action={transferStudent} className="mt-3 space-y-3">
                      <input type="hidden" name="studentId" value={id} />
                      <input type="hidden" name="enrollmentId" value={e.id} />
                      <Field label={`Move from ${e.class.name} to`}>
                        <select name="toClassId" required defaultValue="" className={inputCls}>
                          <option value="" disabled>
                            Choose a class
                          </option>
                          {joinable.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </Field>
                      <Field label="Reason (required, visible to the parent)">
                        <input
                          name="reason"
                          required
                          maxLength={300}
                          className={inputCls}
                          placeholder="e.g. Moving up to the next level"
                        />
                      </Field>
                      <button className={btnPrimary}>Transfer</button>
                    </form>
                  )}
                </details>

                <details className="mt-3 border-t border-line pt-3">
                  <summary className={summaryCls}>Withdraw from this class</summary>
                  <form action={withdrawStudent} className="mt-3 space-y-3">
                    <input type="hidden" name="studentId" value={id} />
                    <input type="hidden" name="enrollmentId" value={e.id} />
                    <Field label="Reason (optional, visible to the parent)">
                      <input
                        name="reason"
                        maxLength={300}
                        className={inputCls}
                        placeholder="e.g. Schedule clash with school sport"
                      />
                    </Field>
                    <button className={dangerBtn}>Withdraw from {e.class.name}</button>
                  </form>
                </details>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Enrol in another class */}
      <Card className="mb-4">
        <h2 className="mb-3 font-display text-lg">Enrol in another class</h2>
        {joinable.length === 0 ? (
          <p className="text-sm text-ink-soft">
            {centerClasses.length === 0
              ? "This center has no classes yet."
              : "The student is already in every class at this center."}
          </p>
        ) : (
          <form action={enrollStudent} className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
            <input type="hidden" name="studentId" value={id} />
            <Field label="Class">
              <select name="classId" required defaultValue="" className={inputCls}>
                <option value="" disabled>
                  Choose a class
                </option>
                {joinable.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <button className={btnPrimary}>Enrol</button>
          </form>
        )}
      </Card>

      {/* Withdraw from everything — explicit confirmation */}
      {student.enrollments.length > 0 && (
        <Card className="mb-4 border-danger/30">
          <h2 className="font-display text-lg text-danger">Withdraw from all classes</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {student.enrollments.length === 1
              ? `Ends ${name}'s enrolment in ${student.enrollments[0].class.name}.`
              : `Ends all ${student.enrollments.length} of ${name}'s class enrolments.`}{" "}
            They stay part of {student.center.name} and keep their records. You can enrol them again at any time.
          </p>
          <form action={withdrawFromAllClasses} className="mt-4 space-y-3">
            <input type="hidden" name="studentId" value={id} />
            <Field label="Reason (optional, visible to the parent)">
              <input name="reason" maxLength={300} className={inputCls} placeholder="e.g. Family moving interstate" />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="confirm" required className="mt-0.5 h-4 w-4 accent-danger" />
              <span>Yes, withdraw {name} from every class</span>
            </label>
            <button className={dangerBtn}>Withdraw from all classes</button>
          </form>
        </Card>
      )}

      <Card>
        <h2 className="mb-2 font-display text-lg">History</h2>
        <EnrolmentHistory events={history} />
      </Card>
    </div>
  );
}
