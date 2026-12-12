"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import bcrypt from "bcryptjs";
import type { Prisma } from "@prisma/client";
import { prisma } from "./db";
import {
  createSession, destroySession, requireUser, requireRole, isAdmin, isStaff, canManageClassIndicators,
} from "./auth";
import { contrastWithWhite } from "./branding";
import { INDICATOR_STATUSES, INDICATOR_TYPES } from "./constants";
import { activelyEnrolledIn, rollWhere } from "./enrollment";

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
  // Any number of classes (or none) — only classes of the student's own center count.
  const classes = await prisma.classRoom.findMany({
    where: { id: { in: formData.getAll("classIds").map(String) }, centerId },
    select: { id: true },
  });
  await prisma.student.create({
    data: {
      firstName: String(formData.get("firstName")).trim(),
      lastName: String(formData.get("lastName")).trim(),
      gender: String(formData.get("gender")),
      dateOfBirth: dob ? new Date(dob) : null,
      medicalNotes: String(formData.get("medicalNotes") ?? "").trim() || null,
      parentId: String(formData.get("parentId") ?? "") || null,
      centerId,
      enrollments: { create: classes.map((c) => ({ classId: c.id, enrolledById: user.id })) },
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
      // Classes are changed through enrolment (enrollStudent / transferStudent / withdraw…).
    },
  });
  revalidatePath(`/students/${id}`);
  redirect(`/students/${id}`);
}

// ---------- Class enrolment: enrol, transfer, withdraw ----------
//
// Only center admins (own center) and super admins (any center) change enrolments;
// teachers and parents can only view the history. Nothing here deletes attendance,
// progress, invoices or notes — enrolment rows are ended, never removed.

const REASON_MAX = 300;

/** Admin of the student's center, or a super admin. Others are sent away. */
async function requireEnrolmentManager(studentId: string) {
  const user = await requireRole("SUPER_ADMIN", "ADMIN");
  const student = await prisma.student.findUnique({ where: { id: studentId } });
  if (!student || (user.role !== "SUPER_ADMIN" && student.centerId !== user.centerId)) redirect("/students");
  return { user, student };
}

function readReason(formData: FormData) {
  return String(formData.get("reason") ?? "").trim().slice(0, REASON_MAX) || null;
}

/** Thrown inside enrolment transactions; the code becomes ?error=<code> on the manage page. */
class EnrolmentError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

/** Run an enrolment change, then send the admin back to the manage page with the outcome. */
async function applyEnrolmentChange(studentId: string, done: string, change: () => Promise<string[]>) {
  const base = `/students/${studentId}/enrolment`;
  let classIds: string[];
  try {
    classIds = await change();
  } catch (e) {
    if (e instanceof EnrolmentError) redirect(`${base}?error=${e.code}`);
    throw e;
  }
  for (const path of ["/students", `/students/${studentId}`, base, "/classes", "/dashboard", "/attendance"]) {
    revalidatePath(path);
  }
  for (const classId of classIds) revalidatePath(`/classes/${classId}`);
  redirect(`${base}?done=${done}`);
}

/** A class the student may join: same center as the student, not already actively in it. */
async function assertCanJoin(
  tx: Prisma.TransactionClient,
  student: { id: string; centerId: string },
  classId: string
) {
  const cls = await tx.classRoom.findUnique({ where: { id: classId } });
  if (!cls || cls.centerId !== student.centerId) throw new EnrolmentError("class");
  const already = await tx.enrollment.findFirst({
    where: { studentId: student.id, classId, status: "ACTIVE" },
  });
  if (already) throw new EnrolmentError("already");
}

export async function enrollStudent(formData: FormData) {
  const { user, student } = await requireEnrolmentManager(String(formData.get("studentId") ?? ""));
  const classId = String(formData.get("classId") ?? "");
  await applyEnrolmentChange(student.id, "enrolled", () =>
    prisma.$transaction(async (tx) => {
      await assertCanJoin(tx, student, classId);
      await tx.enrollment.create({ data: { studentId: student.id, classId, enrolledById: user.id } });
      return [classId];
    })
  );
}

/** Move a student from one of their classes to another; a reason is required. */
export async function transferStudent(formData: FormData) {
  const { user, student } = await requireEnrolmentManager(String(formData.get("studentId") ?? ""));
  const enrollmentId = String(formData.get("enrollmentId") ?? "");
  const toClassId = String(formData.get("toClassId") ?? "");
  const reason = readReason(formData);
  await applyEnrolmentChange(student.id, "transferred", () =>
    prisma.$transaction(async (tx) => {
      if (!reason) throw new EnrolmentError("reason");
      const from = await tx.enrollment.findFirst({
        where: { id: enrollmentId, studentId: student.id, status: "ACTIVE" },
      });
      if (!from) throw new EnrolmentError("inactive");
      if (from.classId === toClassId) throw new EnrolmentError("already");
      await assertCanJoin(tx, student, toClassId);
      const now = new Date();
      const to = await tx.enrollment.create({
        data: { studentId: student.id, classId: toClassId, enrolledById: user.id, startedAt: now },
      });
      // Guarded on ACTIVE so a double submit can't end the same enrolment twice.
      const ended = await tx.enrollment.updateMany({
        where: { id: from.id, status: "ACTIVE" },
        data: { status: "TRANSFERRED", endedAt: now, endedById: user.id, endReason: reason, transferredToId: to.id },
      });
      if (ended.count !== 1) throw new EnrolmentError("inactive");
      return [from.classId, toClassId];
    })
  );
}

/** Withdraw a student from one class; the reason is optional. They stay at the center. */
export async function withdrawStudent(formData: FormData) {
  const { user, student } = await requireEnrolmentManager(String(formData.get("studentId") ?? ""));
  const enrollmentId = String(formData.get("enrollmentId") ?? "");
  const reason = readReason(formData);
  await applyEnrolmentChange(student.id, "withdrawn", () =>
    prisma.$transaction(async (tx) => {
      const enrolment = await tx.enrollment.findFirst({ where: { id: enrollmentId, studentId: student.id } });
      const ended = await tx.enrollment.updateMany({
        where: { id: enrollmentId, studentId: student.id, status: "ACTIVE" },
        data: { status: "WITHDRAWN", endedAt: new Date(), endedById: user.id, endReason: reason },
      });
      if (!enrolment || ended.count !== 1) throw new EnrolmentError("inactive");
      return [enrolment.classId];
    })
  );
}

/** Withdraw a student from every class at once (explicit confirmation; reason optional). */
export async function withdrawFromAllClasses(formData: FormData) {
  const { user, student } = await requireEnrolmentManager(String(formData.get("studentId") ?? ""));
  const reason = readReason(formData);
  const confirmed = formData.get("confirm") === "on";
  await applyEnrolmentChange(student.id, "withdrawn-all", () =>
    prisma.$transaction(async (tx) => {
      if (!confirmed) throw new EnrolmentError("confirm");
      const active = await tx.enrollment.findMany({ where: { studentId: student.id, status: "ACTIVE" } });
      if (active.length === 0) throw new EnrolmentError("none");
      await tx.enrollment.updateMany({
        where: { id: { in: active.map((e) => e.id) }, status: "ACTIVE" },
        data: { status: "WITHDRAWN", endedAt: new Date(), endedById: user.id, endReason: reason },
      });
      return active.map((e) => e.classId);
    })
  );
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
    where: { id: { in: submitted }, ...activelyEnrolledIn(indicator.classId) },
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

// ---------- Attendance ----------

export async function saveAttendance(formData: FormData) {
  const user = await requireUser();
  if (!isStaff(user)) redirect("/dashboard");
  const classId = String(formData.get("classId"));
  const date = String(formData.get("date"));
  // Only write for students on this class's roll — a stale form can't mark a student who
  // has since been transferred out or withdrawn (unless they were already marked that day).
  const onRoll = await prisma.student.findMany({
    where: { id: { in: formData.getAll("studentId").map(String) }, ...rollWhere(classId, date) },
    select: { id: true },
  });
  for (const { id: studentId } of onRoll) {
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
