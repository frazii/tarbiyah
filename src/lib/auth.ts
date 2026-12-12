import { cookies } from "next/headers";
import { cache } from "react";
import { redirect } from "next/navigation";
import crypto from "crypto";
import { prisma } from "./db";
import type { Role } from "./constants";

const SESSION_COOKIE = "tarbiyah_session";
const SESSION_DAYS = 30;

export async function createSession(userId: string) {
  const token = crypto.randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await prisma.session.create({ data: { token, userId, expiresAt } });
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    expires: expiresAt,
    path: "/",
  });
}

export async function destroySession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (token) {
    await prisma.session.deleteMany({ where: { token } });
    cookieStore.delete(SESSION_COOKIE);
  }
}

export const getCurrentUser = cache(async () => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.session.findUnique({
    where: { token },
    include: { user: { include: { center: true } } },
  });
  if (!session || session.expiresAt < new Date()) return null;
  return session.user;
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

export async function requireUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireRole(...roles: Role[]) {
  const user = await requireUser();
  if (!roles.includes(user.role as Role)) redirect("/dashboard");
  return user;
}

export function isStaff(user: { role: string }) {
  return ["SUPER_ADMIN", "ADMIN", "TEACHER"].includes(user.role);
}

export function isAdmin(user: { role: string }) {
  return ["SUPER_ADMIN", "ADMIN"].includes(user.role);
}

/**
 * Who may create a class's progress indicators and mark students against them:
 * the class's own teacher, any admin of the class's center, or a super admin.
 * Admins can override so changes aren't blocked when a teacher errs or is on leave.
 */
export function canManageClassIndicators(
  user: { id: string; role: string; centerId: string | null },
  cls: { teacherId: string | null; centerId: string }
) {
  if (user.role === "SUPER_ADMIN") return true;
  if (cls.centerId !== user.centerId) return false;
  if (user.role === "ADMIN") return true;
  return user.role === "TEACHER" && cls.teacherId === user.id;
}

// ---------- Indicator template library ----------

/** Staff (super admin, center admins, teachers) can browse their center's library; parents cannot. */
export function canViewTemplateLibrary(user: { role: string }) {
  return isStaff(user);
}

/**
 * Who may create, edit and delete templates (and their items) in a center's library:
 * that center's admins, or a super admin for any center. Teachers only browse and apply.
 */
export function canManageTemplates(
  user: { role: string; centerId: string | null },
  centerId: string
) {
  if (user.role === "SUPER_ADMIN") return true;
  return user.role === "ADMIN" && user.centerId === centerId;
}

/**
 * Who may apply a template to a class: anyone who can manage that class's indicators,
 * and only with a template from the class's own center.
 */
export function canApplyTemplate(
  user: { id: string; role: string; centerId: string | null },
  template: { centerId: string },
  cls: { teacherId: string | null; centerId: string }
) {
  return template.centerId === cls.centerId && canManageClassIndicators(user, cls);
}
