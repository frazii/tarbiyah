// Read-only: print every class enrolment with student, class and staff names, so the
// enrolment history can be checked without Prisma Studio (which only shows raw ids).
//
//   pnpm db:enrollments
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();
const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");

async function main() {
  const rows = await prisma.enrollment.findMany({
    include: {
      student: { include: { center: true } },
      class: true,
      enrolledBy: true,
      endedBy: true,
      transferredTo: { include: { class: true } },
    },
    orderBy: [{ student: { lastName: "asc" } }, { student: { firstName: "asc" } }, { startedAt: "asc" }],
  });
  if (rows.length === 0) {
    console.log("No enrolments. Run `pnpm db:seed` or `pnpm db:backfill-enrollments`.");
    return;
  }
  console.table(
    rows.map((r) => ({
      student: `${r.student.firstName} ${r.student.lastName}`,
      center: r.student.center.name,
      class: r.class.name,
      status: r.status,
      started: day(r.startedAt),
      "enrolled by": r.enrolledBy?.name ?? "(imported)",
      ended: day(r.endedAt),
      "ended by": r.endedBy?.name ?? "",
      reason: r.endReason ?? "",
      "transferred to": r.transferredTo?.class.name ?? "",
    }))
  );
  const active = rows.filter((r) => r.status === "ACTIVE").length;
  console.log(`${rows.length} enrolment rows · ${active} active`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
