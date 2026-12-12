// Upgrade a database created before class enrolments existed (when each student had a
// single Student.classId column) without losing anyone's class:
//
//   pnpm db:backfill-enrollments
//
// Use it INSTEAD of `pnpm db:push` on such a database. It:
//   1. reads every student's legacy classId straight from SQLite (raw SQL — the column is
//      no longer in the Prisma schema),
//   2. copies prisma/dev.db to prisma/dev.db.backup-<timestamp>,
//   3. pushes the current schema (creates Enrollment, drops Student.classId),
//   4. creates an ACTIVE enrolment for each legacy link that doesn't already have one.
//
// Idempotent: on a database that is already upgraded it reports "nothing to do".
// Backfilled rows have no enrolledBy (shown as "imported") and start at the student's
// creation date.
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PrismaClient } from "@prisma/client";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dbFile = join(root, "prisma", "dev.db");
const prisma = new PrismaClient();

type LegacyLink = { id: string; classId: string; createdAt: Date | number | string };

async function main() {
  if (!existsSync(dbFile)) {
    console.log("No prisma/dev.db yet — run `pnpm db:push` and `pnpm db:seed` instead.");
    return;
  }
  const columns = await prisma.$queryRawUnsafe<{ name: string }[]>(
    `SELECT name FROM pragma_table_info('Student')`
  );
  if (!columns.some((c) => c.name === "classId")) {
    console.log("Already upgraded (Student.classId no longer exists) — nothing to do.");
    return;
  }

  const links = await prisma.$queryRawUnsafe<LegacyLink[]>(
    `SELECT id, classId, createdAt FROM Student WHERE classId IS NOT NULL`
  );
  console.log(`Found ${links.length} student class link(s) in the legacy Student.classId column.`);
  await prisma.$disconnect();

  const backup = `${dbFile}.backup-${new Date().toISOString().replace(/[:.]/g, "-")}`;
  copyFileSync(dbFile, backup);
  console.log(`Backed up the database to ${backup}`);

  // The legacy links are safely in memory and in the backup, so the column can go.
  const push = spawnSync(
    process.execPath,
    [join(root, "scripts", "prisma-offline.mjs"), "db", "push", "--accept-data-loss"],
    { stdio: "inherit", cwd: root }
  );
  if (push.status !== 0) {
    console.error(`Schema push failed — the database is unchanged. Backup: ${backup}`);
    process.exit(1);
  }

  const db = new PrismaClient();
  let created = 0;
  let skipped = 0;
  for (const link of links) {
    const exists = await db.enrollment.findFirst({
      where: { studentId: link.id, classId: link.classId, status: "ACTIVE" },
    });
    if (exists) {
      skipped++;
      continue;
    }
    await db.enrollment.create({
      data: {
        studentId: link.id,
        classId: link.classId,
        status: "ACTIVE",
        startedAt: new Date(typeof link.createdAt === "bigint" ? Number(link.createdAt) : link.createdAt),
      },
    });
    created++;
  }
  await db.$disconnect();
  console.log(`Enrolments backfilled: ${created} created, ${skipped} already present.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
