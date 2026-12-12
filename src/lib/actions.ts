"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import { prisma } from "./db";
import {
  createSession, destroySession, requireUser, requireRole, isAdmin, isStaff, canManageClassIndicators,
  canManageTemplates, canApplyTemplate,
} from "./auth";
import { contrastWithWhite } from "./branding";
import {
  INDICATOR_STATUSES, INDICATOR_TYPES, TEMPLATE_DESCRIPTION_MAX, TEMPLATE_ITEM_LIMIT, TEMPLATE_NAME_MAX,
} from "./constants";
import { cleanTemplateName, indicatorKey, templateNameKey } from "./templates";

// ---------- Auth ----------

export async function login(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  const centerSlug = String(formData.get("center") ?? "");
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    redirect(`/login?error=1${centerSlug ? `&center=${encodeURIComponent(centerSlug)}` : ""}`);
  }
  await createSession(user.id);
  redirect("/dashboard");
}

export async function logout() {
  await destroySession();
  redirect("/login");
}

// ---------- Students ----------

export async function createStudent(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const centerId = user.role === "SUPER_ADMIN" ? String(formData.get("centerId")) : user.centerId!;
  const dob = String(formData.get("dateOfBirth") ?? "");
  await prisma.student.create({
    data: {
      firstName: String(formData.get("firstName")).trim(),
      lastName: String(formData.get("lastName")).trim(),
      gender: String(formData.get("gender")),
      dateOfBirth: dob ? new Date(dob) : null,
      medicalNotes: String(formData.get("medicalNotes") ?? "").trim() || null,
      parentId: String(formData.get("parentId") ?? "") || null,
      classId: String(formData.get("classId") ?? "") || null,
      centerId,
    },
  });
  revalidatePath("/students");
  redirect("/students");
}

export async function updateStudent(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const id = String(formData.get("id"));
  const student = await prisma.student.findUniqueOrThrow({ where: { id } });
  if (user.role !== "SUPER_ADMIN" && student.centerId !== user.centerId) redirect("/students");
  const dob = String(formData.get("dateOfBirth") ?? "");
  await prisma.student.update({
    where: { id },
    data: {
      firstName: String(formData.get("firstName")).trim(),
      lastName: String(formData.get("lastName")).trim(),
      gender: String(formData.get("gender")),
      dateOfBirth: dob ? new Date(dob) : null,
      medicalNotes: String(formData.get("medicalNotes") ?? "").trim() || null,
      parentId: String(formData.get("parentId") ?? "") || null,
      classId: String(formData.get("classId") ?? "") || null,
    },
  });
  revalidatePath(`/students/${id}`);
  redirect(`/students/${id}`);
}

// ---------- Classes ----------

export async function createClass(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const centerId = user.role === "SUPER_ADMIN" ? String(formData.get("centerId")) : user.centerId!;
  await prisma.classRoom.create({
    data: {
      name: String(formData.get("name")).trim(),
      description: String(formData.get("description") ?? "").trim() || null,
      schedule: String(formData.get("schedule") ?? "").trim() || null,
      teacherId: String(formData.get("teacherId") ?? "") || null,
      centerId,
    },
  });
  revalidatePath("/classes");
  redirect("/classes");
}

// ---------- Course progress indicators ----------

/** The class's own teacher, its center's admins, or a super admin — see canManageClassIndicators. */
async function requireIndicatorManager(classId: string) {
  const user = await requireUser();
  const cls = await prisma.classRoom.findUnique({ where: { id: classId } });
  if (!cls || !canManageClassIndicators(user, cls)) redirect("/classes");
  return { user, cls };
}

export async function createProgressIndicator(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  const { user } = await requireIndicatorManager(classId);
  const { valid, data } = parseIndicatorFields(formData);
  if (!valid) redirect(`/classes/${classId}?indicator=invalid`);
  const created = await prisma.progressIndicator.create({
    data: { ...data, classId, createdById: user.id },
  });
  revalidatePath(`/classes/${classId}`);
  redirect(`/classes/${classId}?type=${created.type}#indicator-${created.id}`);
}

function parseIndicatorFields(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim().slice(0, 120);
  const description = String(formData.get("description") ?? "").trim().slice(0, 500) || null;
  const type = String(formData.get("type") ?? "");
  const valid = !!title && (INDICATOR_TYPES as readonly string[]).includes(type);
  return { valid, data: { title, description, type } };
}

/** Fix an indicator's title, type or details. Students' statuses are kept. */
export async function updateProgressIndicator(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const indicator = await prisma.progressIndicator.findUnique({ where: { id } });
  if (!indicator) redirect("/classes");
  await requireIndicatorManager(indicator.classId);
  const editPath = `/classes/${indicator.classId}/indicators/${id}`;
  const { valid, data } = parseIndicatorFields(formData);
  if (!valid) redirect(`${editPath}?error=invalid`);
  await prisma.progressIndicator.update({ where: { id }, data });
  revalidatePath(`/classes/${indicator.classId}`);
  redirect(`/classes/${indicator.classId}?indicator=updated#indicator-${id}`);
}

/** Delete an indicator and (by cascade) every student's status on it. Requires explicit confirmation. */
export async function deleteProgressIndicator(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const indicator = await prisma.progressIndicator.findUnique({ where: { id } });
  if (!indicator) redirect("/classes");
  await requireIndicatorManager(indicator.classId);
  if (formData.get("confirm") !== "on") {
    redirect(`/classes/${indicator.classId}/indicators/${id}?error=confirm`);
  }
  await prisma.progressIndicator.delete({ where: { id } });
  revalidatePath(`/classes/${indicator.classId}`);
  redirect(`/classes/${indicator.classId}?indicator=deleted`);
}

/**
 * Save per-student statuses for one indicator — a "roll" of the class roster.
 * Form: id (indicator), studentId[] (roster as rendered), status_<studentId>
 * (PENDING | COMPLETED), note_<studentId> (optional, kept with a completion only),
 * or markAll=1 to complete it for every listed student. Only students currently
 * enrolled in the indicator's class are touched, and rows whose status and note are
 * unchanged are left alone so the original completion date and marker are kept.
 */
export async function saveIndicatorStatuses(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const indicator = await prisma.progressIndicator.findUnique({ where: { id } });
  if (!indicator) redirect("/classes");
  const { user } = await requireIndicatorManager(indicator.classId);

  const markAll = formData.get("markAll") === "1";
  const submitted = formData.getAll("studentId").map(String);
  const roster = await prisma.student.findMany({
    where: { id: { in: submitted }, classId: indicator.classId },
    select: { id: true, indicatorStatuses: { where: { indicatorId: id } } },
  });

  for (const student of roster) {
    const status = markAll ? "COMPLETED" : String(formData.get(`status_${student.id}`) ?? "");
    if (!(INDICATOR_STATUSES as readonly string[]).includes(status)) continue;
    const existing = student.indicatorStatuses[0];
    const note =
      status === "COMPLETED"
        ? String(formData.get(`note_${student.id}`) ?? "").trim().slice(0, 300) || null
        : null; // a note belongs to a completion; clearing the status clears it
    if (status === (existing?.status ?? "PENDING")) {
      // Status unchanged — only a completed student's note may have been edited.
      if (existing && status === "COMPLETED" && note !== existing.note) {
        await prisma.studentIndicatorStatus.update({
          where: { id: existing.id },
          data: { note, markedById: user.id },
        });
      }
      continue;
    }
    const data = {
      status,
      note,
      completedAt: status === "COMPLETED" ? new Date() : null,
      markedById: user.id,
    };
    await prisma.studentIndicatorStatus.upsert({
      where: { indicatorId_studentId: { indicatorId: id, studentId: student.id } },
      create: { indicatorId: id, studentId: student.id, ...data },
      update: data,
    });
  }
  revalidatePath(`/classes/${indicator.classId}`);
  const tab = String(formData.get("tab") ?? "");
  const tabQs = (INDICATOR_TYPES as readonly string[]).includes(tab) ? `&type=${tab}` : "";
  redirect(`/classes/${indicator.classId}?saved=${id}${tabQs}#indicator-${id}`);
}

// ---------- Indicator template library ----------

function parseTemplateFields(formData: FormData) {
  const name = cleanTemplateName(String(formData.get("name") ?? "")).slice(0, TEMPLATE_NAME_MAX);
  const description =
    String(formData.get("description") ?? "").trim().slice(0, TEMPLATE_DESCRIPTION_MAX) || null;
  return { name, description };
}

/** Template names are unique per center, ignoring case and spacing (SQLite can't enforce this). */
async function templateNameTaken(centerId: string, name: string, exceptId?: string) {
  const key = templateNameKey(name);
  const existing = await prisma.indicatorTemplate.findMany({
    where: { centerId, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { name: true },
  });
  return existing.some((t) => templateNameKey(t.name) === key);
}

/** Loads a template the current user may edit — its center's admins or a super admin. */
async function requireManagedTemplate(id: string) {
  const user = await requireUser();
  const template = await prisma.indicatorTemplate.findUnique({ where: { id } });
  if (!template || !canManageTemplates(user, template.centerId)) redirect("/library");
  return { user, template };
}

export async function createTemplate(formData: FormData) {
  const user = await requireUser();
  const centerId = user.role === "SUPER_ADMIN" ? String(formData.get("centerId") ?? "") : user.centerId ?? "";
  if (!centerId || !canManageTemplates(user, centerId)) redirect("/library");
  if (!(await prisma.center.findUnique({ where: { id: centerId } }))) redirect("/library");

  const { name, description } = parseTemplateFields(formData);
  const back = (error: string) => {
    const qs = new URLSearchParams({ error, name, description: description ?? "" });
    if (user.role === "SUPER_ADMIN") qs.set("center", centerId);
    return `/library/new?${qs}`;
  };
  if (!name) redirect(back("invalid"));
  if (await templateNameTaken(centerId, name)) redirect(back("duplicate"));

  const created = await prisma.indicatorTemplate.create({
    data: { name, description, centerId, createdById: user.id },
  });
  revalidatePath("/library");
  redirect(`/library/${created.id}?created=1`);
}

/** Rename a template or change its description. Classes that used it are not affected. */
export async function updateTemplate(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { template } = await requireManagedTemplate(id);
  const { name, description } = parseTemplateFields(formData);
  if (!name) redirect(`/library/${id}?error=invalid#details`);
  if (await templateNameTaken(template.centerId, name, id)) redirect(`/library/${id}?error=duplicate#details`);
  await prisma.indicatorTemplate.update({ where: { id }, data: { name, description } });
  revalidatePath("/library");
  revalidatePath(`/library/${id}`);
  redirect(`/library/${id}?saved=details`);
}

/**
 * Delete a template and (by cascade) its items. Requires explicit confirmation. Class
 * indicators copied from it stay, with their student statuses — only their link to the
 * template is cleared (onDelete: SetNull).
 */
export async function deleteTemplate(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { template } = await requireManagedTemplate(id);
  if (formData.get("confirm") !== "on") redirect(`/library/${id}?error=confirm#delete`);
  const applied = await prisma.progressIndicator.findMany({
    where: { sourceTemplateId: id },
    select: { classId: true },
  });
  await prisma.indicatorTemplate.delete({ where: { id: template.id } });
  revalidatePath("/library");
  for (const classId of new Set(applied.map((a) => a.classId))) revalidatePath(`/classes/${classId}`);
  redirect("/library?deleted=1");
}

// ---------- Indicator template items ----------

/** Loads an item whose template the current user may edit. */
async function requireManagedTemplateItem(itemId: string) {
  const item = await prisma.indicatorTemplateItem.findUnique({ where: { id: itemId } });
  if (!item) redirect("/library");
  const { user, template } = await requireManagedTemplate(item.templateId);
  return { user, template, item };
}

/** Another item in the template with the same type + title (ignoring case and spacing)? */
async function templateItemTaken(templateId: string, type: string, title: string, exceptId?: string) {
  const key = indicatorKey(type, title);
  const items = await prisma.indicatorTemplateItem.findMany({
    where: { templateId, ...(exceptId ? { id: { not: exceptId } } : {}) },
    select: { type: true, title: true },
  });
  return items.some((i) => indicatorKey(i.type, i.title) === key);
}

/** Item edits change the template, so bump its "Updated" date shown in the library. */
async function touchTemplate(templateId: string) {
  await prisma.indicatorTemplate.update({ where: { id: templateId }, data: { updatedAt: new Date() } });
  revalidatePath("/library");
  revalidatePath(`/library/${templateId}`);
}

/** Append an item to the end of a template. Form: id (template), type, title, description. */
export async function addTemplateItem(formData: FormData) {
  const id = String(formData.get("id") ?? "");
  const { template } = await requireManagedTemplate(id);
  const { valid, data } = parseIndicatorFields(formData);
  const back = (error: string) => {
    const qs = new URLSearchParams({ error, type: data.type, title: data.title, description: data.description ?? "" });
    return `/library/${id}?${qs}#add-item`;
  };
  if (!valid) redirect(back("item-invalid"));
  const count = await prisma.indicatorTemplateItem.count({ where: { templateId: id } });
  if (count >= TEMPLATE_ITEM_LIMIT) redirect(back("item-limit"));
  if (await templateItemTaken(id, data.type, data.title)) redirect(back("item-duplicate"));

  const last = await prisma.indicatorTemplateItem.findFirst({
    where: { templateId: id },
    orderBy: { position: "desc" },
    select: { position: true },
  });
  const created = await prisma.indicatorTemplateItem.create({
    data: { ...data, templateId: template.id, position: (last?.position ?? -1) + 1 },
  });
  await touchTemplate(id);
  redirect(`/library/${id}?saved=item-added#item-${created.id}`);
}

/** Fix an item's type, title or details. Classes that already copied it are not affected. */
export async function updateTemplateItem(formData: FormData) {
  const itemId = String(formData.get("itemId") ?? "");
  const { template } = await requireManagedTemplateItem(itemId);
  const editPath = `/library/${template.id}/items/${itemId}`;
  const { valid, data } = parseIndicatorFields(formData);
  if (!valid) redirect(`${editPath}?error=invalid`);
  if (await templateItemTaken(template.id, data.type, data.title, itemId)) redirect(`${editPath}?error=duplicate`);
  await prisma.indicatorTemplateItem.update({ where: { id: itemId }, data });
  await touchTemplate(template.id);
  redirect(`/library/${template.id}?saved=item-updated#item-${itemId}`);
}

/** Remove an item from the template. Classes that already copied it keep their indicator. */
export async function removeTemplateItem(formData: FormData) {
  const itemId = String(formData.get("itemId") ?? "");
  const { template } = await requireManagedTemplateItem(itemId);
  await prisma.indicatorTemplateItem.delete({ where: { id: itemId } });
  await touchTemplate(template.id);
  redirect(`/library/${template.id}?saved=item-removed#items`);
}

/** Move an item one place up or down by swapping positions with its neighbour. */
export async function moveTemplateItem(formData: FormData) {
  const itemId = String(formData.get("itemId") ?? "");
  const direction = String(formData.get("direction") ?? "");
  const { template, item } = await requireManagedTemplateItem(itemId);
  if (direction !== "up" && direction !== "down") redirect(`/library/${template.id}`);
  const neighbour = await prisma.indicatorTemplateItem.findFirst({
    where:
      direction === "up"
        ? { templateId: template.id, position: { lt: item.position } }
        : { templateId: template.id, position: { gt: item.position } },
    orderBy: { position: direction === "up" ? "desc" : "asc" },
  });
  if (neighbour) {
    await prisma.$transaction([
      prisma.indicatorTemplateItem.update({ where: { id: item.id }, data: { position: neighbour.position } }),
      prisma.indicatorTemplateItem.update({ where: { id: neighbour.id }, data: { position: item.position } }),
    ]);
    await touchTemplate(template.id);
  }
  redirect(`/library/${template.id}?moved=${item.id}#item-${item.id}`);
}

// ---------- Applying a template to a class ----------

/**
 * Copy a template's indicators into a class. Form: classId, templateId, itemId[] (the
 * items left ticked in the preview). Items whose type + title the class already has are
 * skipped (and counted as skipped); unticked items are simply not added. The copies are
 * ordinary class indicators linked back via sourceTemplateId for display only, created
 * in the template's order in one transaction.
 */
export async function applyTemplateToClass(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  const templateId = String(formData.get("templateId") ?? "");
  const user = await requireUser();
  const [cls, template] = await Promise.all([
    prisma.classRoom.findUnique({ where: { id: classId } }),
    prisma.indicatorTemplate.findUnique({
      where: { id: templateId },
      include: { items: { orderBy: { position: "asc" } } },
    }),
  ]);
  if (!cls) redirect("/classes");
  // Same people who manage the class's indicators, and only with its own center's templates.
  if (!template || !canApplyTemplate(user, template, cls)) redirect(`/classes/${classId}`);

  const previewPath = `/classes/${classId}?template=${templateId}`;
  const selected = new Set(formData.getAll("itemId").map(String));
  const existing = await prisma.progressIndicator.findMany({
    where: { classId },
    select: { type: true, title: true },
  });
  const have = new Set(existing.map((i) => indicatorKey(i.type, i.title)));

  const toAdd: typeof template.items = [];
  let skipped = 0;
  for (const item of template.items) {
    const key = indicatorKey(item.type, item.title);
    if (have.has(key)) {
      skipped++;
      continue;
    }
    if (!selected.has(item.id)) continue;
    have.add(key);
    toAdd.push(item);
  }
  if (toAdd.length === 0) {
    redirect(`${previewPath}&error=${skipped === template.items.length ? "all-present" : "none-selected"}#apply`);
  }

  // Class indicators are listed by createdAt, so space the timestamps to keep template order.
  const base = Date.now();
  await prisma.$transaction(
    toAdd.map((item, i) =>
      prisma.progressIndicator.create({
        data: {
          type: item.type,
          title: item.title,
          description: item.description,
          classId,
          createdById: user.id,
          sourceTemplateId: template.id,
          createdAt: new Date(base + i),
        },
      })
    )
  );
  revalidatePath(`/classes/${classId}`);
  revalidatePath("/library");
  revalidatePath(`/library/${template.id}`);
  redirect(`/classes/${classId}?applied=${toAdd.length}&skipped=${skipped}&from=${template.id}#indicators`);
}

// ---------- Saving a class's indicators as a template ----------

/**
 * Create a library template from a class's indicators (center admins / super admin).
 * Form: classId, name, description, indicatorId[] (ticked). Only the class's own
 * indicators are used, in class order; type/title/details are copied — never students'
 * statuses. Repeated type+title pairs are collapsed to one item. The copied class
 * indicators that aren't already from another template are linked to the new one, so it
 * shows as used by this class.
 */
export async function saveClassAsTemplate(formData: FormData) {
  const classId = String(formData.get("classId") ?? "");
  const user = await requireUser();
  const cls = await prisma.classRoom.findUnique({ where: { id: classId } });
  if (!cls) redirect("/classes");
  if (!canManageTemplates(user, cls.centerId)) redirect(`/classes/${classId}`);

  const { name, description } = parseTemplateFields(formData);
  const picked = formData.getAll("indicatorId").map(String);
  const back = (error: string) => {
    const qs = new URLSearchParams({ error, name, description: description ?? "" });
    for (const id of picked) qs.append("pick", id);
    return `/classes/${classId}/save-template?${qs}`;
  };

  const indicators = await prisma.progressIndicator.findMany({
    where: { classId, id: { in: picked } },
    orderBy: { createdAt: "asc" },
  });
  const seen = new Set<string>();
  const unique = indicators.filter((i) => {
    const key = indicatorKey(i.type, i.title);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  if (!name) redirect(back("invalid"));
  if (unique.length === 0) redirect(back("none-selected"));
  if (unique.length > TEMPLATE_ITEM_LIMIT) redirect(back("too-many"));
  if (await templateNameTaken(cls.centerId, name)) redirect(back("duplicate"));

  const template = await prisma.$transaction(async (tx) => {
    const created = await tx.indicatorTemplate.create({
      data: {
        name,
        description,
        centerId: cls.centerId,
        createdById: user.id,
        items: {
          create: unique.map((i, position) => ({
            type: i.type,
            title: i.title,
            description: i.description,
            position,
          })),
        },
      },
    });
    await tx.progressIndicator.updateMany({
      where: { id: { in: unique.map((i) => i.id) }, sourceTemplateId: null },
      data: { sourceTemplateId: created.id },
    });
    return created;
  });

  revalidatePath("/library");
  revalidatePath(`/classes/${classId}`);
  redirect(`/library/${template.id}?created=class`);
}

// ---------- Attendance ----------

export async function saveAttendance(formData: FormData) {
  const user = await requireUser();
  if (!isStaff(user)) redirect("/dashboard");
  const classId = String(formData.get("classId"));
  const date = String(formData.get("date"));
  const studentIds = formData.getAll("studentId").map(String);
  for (const studentId of studentIds) {
    const status = String(formData.get(`status_${studentId}`) ?? "PRESENT");
    const note = String(formData.get(`note_${studentId}`) ?? "").trim() || null;
    await prisma.attendanceRecord.upsert({
      where: { studentId_classId_date: { studentId, classId, date } },
      create: { studentId, classId, date, status, note },
      update: { status, note },
    });
  }
  revalidatePath("/attendance");
  redirect(`/attendance?classId=${classId}&date=${date}&saved=1`);
}

export async function reportAbsence(formData: FormData) {
  const user = await requireUser();
  const studentId = String(formData.get("studentId"));
  const student = await prisma.student.findUniqueOrThrow({ where: { id: studentId } });
  const allowed =
    (user.role === "PARENT" && student.parentId === user.id) ||
    (isStaff(user) && (user.role === "SUPER_ADMIN" || student.centerId === user.centerId));
  if (!allowed) redirect("/dashboard");
  const dateFrom = String(formData.get("dateFrom"));
  const dateTo = String(formData.get("dateTo") ?? "") || dateFrom;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateFrom)) redirect(`/students/${studentId}`);
  await prisma.absenceNotice.create({
    data: {
      studentId,
      dateFrom,
      dateTo: dateTo < dateFrom ? dateFrom : dateTo,
      reason: String(formData.get("reason")).trim(),
      submittedById: user.id,
    },
  });
  revalidatePath(`/students/${studentId}`);
  revalidatePath("/attendance");
  redirect(`/students/${studentId}`);
}

// ---------- Fees ----------

export async function createInvoice(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const studentId = String(formData.get("studentId"));
  const student = await prisma.student.findUniqueOrThrow({ where: { id: studentId } });
  if (user.role !== "SUPER_ADMIN" && student.centerId !== user.centerId) redirect("/fees");
  await prisma.invoice.create({
    data: {
      title: String(formData.get("title")).trim(),
      description: String(formData.get("description") ?? "").trim() || null,
      amountCents: Math.round(parseFloat(String(formData.get("amount"))) * 100),
      dueDate: new Date(String(formData.get("dueDate"))),
      studentId,
      centerId: student.centerId,
    },
  });
  revalidatePath("/fees");
  redirect("/fees");
}

export async function payInvoice(formData: FormData) {
  const user = await requireUser();
  const id = String(formData.get("id"));
  const invoice = await prisma.invoice.findUniqueOrThrow({ where: { id }, include: { student: true } });
  const allowed = isAdmin(user) || (user.role === "PARENT" && invoice.student.parentId === user.id);
  if (!allowed) redirect("/fees");
  await prisma.invoice.update({
    where: { id },
    data: {
      status: "PAID",
      paidAt: new Date(),
      paymentMethod: user.role === "PARENT" ? "Online (demo)" : String(formData.get("method") ?? "Recorded by admin"),
    },
  });
  revalidatePath("/fees");
}

// ---------- Announcements ----------

export async function createAnnouncement(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN", "TEACHER");
  const centerId = user.role === "SUPER_ADMIN" ? String(formData.get("centerId")) : user.centerId!;
  await prisma.announcement.create({
    data: {
      title: String(formData.get("title")).trim(),
      body: String(formData.get("body")).trim(),
      audience: String(formData.get("audience") ?? "ALL"),
      authorId: user.id,
      centerId,
    },
  });
  revalidatePath("/announcements");
  redirect("/announcements");
}

// ---------- Events & permissions ----------

export async function createEvent(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN", "TEACHER");
  const centerId = user.role === "SUPER_ADMIN" ? String(formData.get("centerId")) : user.centerId!;
  await prisma.event.create({
    data: {
      title: String(formData.get("title")).trim(),
      description: String(formData.get("description") ?? "").trim() || null,
      location: String(formData.get("location") ?? "").trim() || null,
      startsAt: new Date(String(formData.get("startsAt"))),
      requiresPermission: formData.get("requiresPermission") === "on",
      centerId,
    },
  });
  revalidatePath("/events");
  redirect("/events");
}

export async function respondPermission(formData: FormData) {
  const user = await requireUser();
  const eventId = String(formData.get("eventId"));
  const studentId = String(formData.get("studentId"));
  const granted = String(formData.get("granted")) === "yes";
  const student = await prisma.student.findUniqueOrThrow({ where: { id: studentId } });
  if (user.role === "PARENT" && student.parentId !== user.id) redirect("/events");
  await prisma.permissionResponse.upsert({
    where: { eventId_studentId: { eventId, studentId } },
    create: { eventId, studentId, granted, respondedById: user.id },
    update: { granted, respondedById: user.id, respondedAt: new Date() },
  });
  revalidatePath(`/events/${eventId}`);
  revalidatePath("/events");
}

// ---------- Progress & behaviour ----------

export async function createProgress(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN", "TEACHER");
  const studentId = String(formData.get("studentId"));
  await prisma.progressRecord.create({
    data: {
      studentId,
      teacherId: user.id,
      date: String(formData.get("date")),
      type: String(formData.get("type")),
      surah: String(formData.get("surah") ?? "").trim() || null,
      ayahFrom: parseInt(String(formData.get("ayahFrom"))) || null,
      ayahTo: parseInt(String(formData.get("ayahTo"))) || null,
      grade: String(formData.get("grade")),
      notes: String(formData.get("notes") ?? "").trim() || null,
    },
  });
  revalidatePath(`/students/${studentId}`);
  revalidatePath("/progress");
  redirect(`/students/${studentId}`);
}

export async function createBehavior(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN", "TEACHER");
  const studentId = String(formData.get("studentId"));
  await prisma.behaviorNote.create({
    data: {
      studentId,
      authorId: user.id,
      type: String(formData.get("type")),
      note: String(formData.get("note")).trim(),
    },
  });
  revalidatePath(`/students/${studentId}`);
  redirect(`/students/${studentId}`);
}

// ---------- Admin: users & centers ----------

export async function createUser(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const role = String(formData.get("role"));
  if (user.role !== "SUPER_ADMIN" && !["TEACHER", "PARENT"].includes(role)) redirect("/admin");
  const centerId =
    user.role === "SUPER_ADMIN" ? String(formData.get("centerId") ?? "") || null : user.centerId;
  await prisma.user.create({
    data: {
      name: String(formData.get("name")).trim(),
      email: String(formData.get("email")).trim().toLowerCase(),
      passwordHash: await bcrypt.hash(String(formData.get("password")), 10),
      role,
      centerId: role === "SUPER_ADMIN" ? null : centerId,
    },
  });
  revalidatePath("/admin");
  redirect("/admin");
}

export async function updateCenterBranding(formData: FormData) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const centerId = user.role === "SUPER_ADMIN" ? String(formData.get("centerId")) : user.centerId!;
  if (!centerId) redirect("/admin");

  const data: { brandColor?: string | null; logoData?: string | null } = {};

  const color = String(formData.get("brandColor") ?? "").trim();
  if (formData.get("clearColor") === "on") data.brandColor = null;
  else if (/^#[0-9a-fA-F]{6}$/.test(color)) {
    // Brand color carries white button text and acts as text on white — hold it to WCAG AA.
    if (contrastWithWhite(color) < 4.5) redirect("/admin?branding=lowcontrast");
    data.brandColor = color.toLowerCase();
  }

  const logo = formData.get("logo");
  if (formData.get("clearLogo") === "on") {
    data.logoData = null;
  } else if (logo instanceof File && logo.size > 0) {
    const okTypes = ["image/png", "image/jpeg", "image/svg+xml", "image/webp"];
    if (okTypes.includes(logo.type) && logo.size <= 512 * 1024) {
      const buf = Buffer.from(await logo.arrayBuffer());
      data.logoData = `data:${logo.type};base64,${buf.toString("base64")}`;
    } else {
      redirect("/admin?branding=invalid");
    }
  }

  await prisma.center.update({ where: { id: centerId }, data });
  revalidatePath("/", "layout");
  redirect("/admin?branding=saved");
}

async function uniqueSlug(name: string): Promise<string> {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
  let slug = base;
  for (let n = 2; await prisma.center.findUnique({ where: { slug } }); n++) slug = `${base}-${n}`;
  return slug;
}

function centerData(formData: FormData) {
  return {
    address: String(formData.get("address") ?? "").trim() || null,
    city: String(formData.get("city")).trim(),
    country: String(formData.get("country")).trim(),
    latitude: parseFloat(String(formData.get("latitude"))) || 0,
    longitude: parseFloat(String(formData.get("longitude"))) || 0,
    calcMethod: parseInt(String(formData.get("calcMethod"))) || 3,
  };
}

export async function createCenter(formData: FormData) {
  await requireRole("SUPER_ADMIN");
  const name = String(formData.get("name")).trim();
  await prisma.center.create({
    data: { name, slug: await uniqueSlug(name), ...centerData(formData) },
  });
  revalidatePath("/admin");
  redirect("/admin");
}

export async function onboardCenter(formData: FormData) {
  await requireRole("SUPER_ADMIN");
  const name = String(formData.get("name")).trim();
  const adminEmail = String(formData.get("adminEmail")).trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email: adminEmail } })) {
    redirect("/portal?onboard=emailtaken");
  }
  const center = await prisma.center.create({
    data: { name, slug: await uniqueSlug(name), ...centerData(formData) },
  });
  await prisma.user.create({
    data: {
      name: String(formData.get("adminName")).trim(),
      email: adminEmail,
      passwordHash: await bcrypt.hash(String(formData.get("adminPassword")), 10),
      role: "ADMIN",
      centerId: center.id,
    },
  });
  revalidatePath("/portal");
  revalidatePath("/admin");
  redirect(`/portal?onboarded=${center.slug}`);
}
