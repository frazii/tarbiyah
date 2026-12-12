import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/db";
import { requireUser, isAdmin } from "@/lib/auth";
import { centerScope } from "@/lib/scope";
import { ACTIVE_ENROLLMENT } from "@/lib/enrollment";
import { Card, EmptyState, PageHeader, btnPrimary } from "@/components/ui";

/** Share of (indicator × currently enrolled student) pairs marked completed. */
function indicatorCompletion(c: {
  enrollments: { studentId: string }[];
  progressIndicators: { statuses: { studentId: string }[] }[];
}) {
  const enrolled = new Set(c.enrollments.map((e) => e.studentId));
  const done = c.progressIndicators.reduce(
    (n, ind) => n + ind.statuses.filter((s) => enrolled.has(s.studentId)).length,
    0
  );
  return Math.round((done / (c.progressIndicators.length * enrolled.size)) * 100);
}

export default async function ClassesPage() {
  const user = await requireUser();
  if (user.role === "PARENT") redirect("/dashboard");

  const classes = await prisma.classRoom.findMany({
    where: centerScope(user),
    include: {
      teacher: true,
      center: true,
      enrollments: { where: ACTIVE_ENROLLMENT, select: { studentId: true } },
      progressIndicators: { select: { statuses: { where: { status: "COMPLETED" }, select: { studentId: true } } } },
    },
    orderBy: { name: "asc" },
  });

  return (
    <div>
      <PageHeader
        title="Classes"
        arabic="الحلقات"
        subtitle={`${classes.length} classes`}
        action={
          isAdmin(user) ? (
            <Link href="/classes/new" className={btnPrimary}>
              Add class
            </Link>
          ) : undefined
        }
      />
      {classes.length === 0 ? (
        <EmptyState title="No classes yet" hint="Create your first halaqah or class." />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {classes.map((c) => (
            <Card key={c.id}>
              <Link href={`/classes/${c.id}`} className="font-display text-lg hover:text-primary">
                {c.name}
              </Link>
              {c.description && <p className="mt-1 text-sm text-ink-soft">{c.description}</p>}
              <p className="mt-2 text-xs text-ink-soft">
                {c.schedule ?? "No schedule"} · {c.enrollments.length} student{c.enrollments.length === 1 ? "" : "s"}
                {c.teacher ? ` · ${c.teacher.name}` : ""}
                {user.role === "SUPER_ADMIN" ? ` · ${c.center.name}` : ""}
              </p>
              {c.progressIndicators.length > 0 && (
                <p className="mt-1 text-xs font-semibold text-primary-dark">
                  {c.progressIndicators.length} progress indicator{c.progressIndicators.length === 1 ? "" : "s"}
                  {c.enrollments.length > 0 && ` · ${indicatorCompletion(c)}% completed by students`}
                </p>
              )}
              <div className="mt-3">
                <Link
                  href={`/attendance?classId=${c.id}`}
                  className="rounded-lg border border-line-strong bg-mist px-3 py-1.5 text-xs font-semibold text-primary-dark hover:bg-primary-soft"
                >
                  Mark roll
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
