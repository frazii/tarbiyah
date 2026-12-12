import { prisma } from "@/lib/db";
import { requireRole } from "@/lib/auth";
import { centerScope } from "@/lib/scope";
import { createStudent } from "@/lib/actions";
import { Card, Field, PageHeader, btnPrimary, inputCls } from "@/components/ui";

export default async function NewStudentPage() {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const scope = centerScope(user);
  const [classes, parents, centers] = await Promise.all([
    prisma.classRoom.findMany({ where: scope, orderBy: { name: "asc" }, include: { center: true } }),
    prisma.user.findMany({ where: { ...scope, role: "PARENT" }, orderBy: { name: "asc" } }),
    user.role === "SUPER_ADMIN" ? prisma.center.findMany({ orderBy: { name: "asc" } }) : Promise.resolve([]),
  ]);

  return (
    <div className="mx-auto max-w-xl">
      <PageHeader title="Add student" subtitle="Enrol a new student at your center" />
      <Card>
        <form action={createStudent} className="space-y-4">
          {user.role === "SUPER_ADMIN" && (
            <Field label="Center">
              <select name="centerId" required className={inputCls}>
                {centers.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </Field>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="First name">
              <input name="firstName" required className={inputCls} />
            </Field>
            <Field label="Last name">
              <input name="lastName" required className={inputCls} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Gender">
              <select name="gender" className={inputCls}>
                <option value="MALE">Male</option>
                <option value="FEMALE">Female</option>
              </select>
            </Field>
            <Field label="Date of birth">
              <input name="dateOfBirth" type="date" className={inputCls} />
            </Field>
          </div>
          <fieldset>
            <legend className="mb-1 block text-sm font-semibold text-ink">Classes</legend>
            <p className="mb-2 text-xs text-ink-soft">
              Tick every class the student joins, or none to enrol them later.
              {user.role === "SUPER_ADMIN" && " Only classes of the chosen center are used."}
            </p>
            {classes.length === 0 ? (
              <p className="text-sm text-ink-soft">No classes yet.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {classes.map((c) => (
                  <label
                    key={c.id}
                    className="flex cursor-pointer items-start gap-2 rounded-lg border border-line-strong px-3 py-2 text-sm has-checked:border-primary has-checked:bg-primary-soft"
                  >
                    <input type="checkbox" name="classIds" value={c.id} className="mt-0.5 h-4 w-4 accent-primary" />
                    <span>
                      {c.name}
                      {user.role === "SUPER_ADMIN" && (
                        <span className="block text-xs text-ink-soft">{c.center.name}</span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>
          <Field label="Parent / guardian">
            <select name="parentId" className={inputCls}>
              <option value="">Not linked yet</option>
              {parents.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.email})</option>
              ))}
            </select>
          </Field>
          <Field label="Medical notes (allergies, conditions, medication)">
            <textarea name="medicalNotes" rows={2} className={inputCls} />
          </Field>
          <button type="submit" className={`${btnPrimary} w-full`}>
            Add student
          </button>
        </form>
      </Card>
    </div>
  );
}
