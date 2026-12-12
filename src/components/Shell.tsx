import Link from "next/link";
import { logout } from "@/lib/actions";
import type { CurrentUser } from "@/lib/auth";
import { ROLE_LABELS, type Role } from "@/lib/constants";
import { MobileNav } from "./MobileNav";
import { SideNav } from "./SideNav";
import { Star8 } from "./ui";
import { brandStyle } from "@/lib/branding";

export type NavItem = { href: string; label: string; icon: string };

export function navForRole(role: string): NavItem[] {
  const base: NavItem[] = [{ href: "/dashboard", label: "Dashboard", icon: "home" }];
  const staff: NavItem[] = [
    { href: "/students", label: "Students", icon: "students" },
    { href: "/classes", label: "Classes", icon: "classes" },
    { href: "/attendance", label: "Attendance", icon: "attendance" },
    { href: "/fees", label: "Fees", icon: "fees" },
    { href: "/announcements", label: "Announcements", icon: "announcements" },
    { href: "/events", label: "Events", icon: "events" },
    { href: "/progress", label: "Progress", icon: "progress" },
    { href: "/library", label: "Indicator library", icon: "library" },
  ];
  const parent: NavItem[] = [
    { href: "/announcements", label: "Announcements", icon: "announcements" },
    { href: "/events", label: "Events", icon: "events" },
    { href: "/fees", label: "Fees", icon: "fees" },
  ];
  const utilities: NavItem[] = [{ href: "/prayer-times", label: "Prayer Times", icon: "prayer" }];
  const admin: NavItem[] = [{ href: "/admin", label: "Administration", icon: "admin" }];

  if (role === "PARENT") return [...base, ...parent, ...utilities];
  if (role === "TEACHER") return [...base, ...staff, ...utilities];
  if (role === "SUPER_ADMIN") {
    return [
      ...base,
      { href: "/portal", label: "Platform Portal", icon: "portal" },
      ...staff,
      ...utilities,
      ...admin,
    ];
  }
  return [...base, ...staff, ...utilities, ...admin];
}

/** Center identity in the top bar — the center's own logo and name, linking home. */
export function CenterMark({ center }: { center: CurrentUser["center"] }) {
  const name = center ? center.name : "All centers";
  const initials = name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <Link href="/dashboard" className="flex min-w-0 items-center gap-2.5">
      {center?.logoData ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={center.logoData}
          alt=""
          className="h-9 w-9 shrink-0 rounded-lg border border-line bg-white object-contain"
        />
      ) : (
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-sm font-bold text-primary">
          {initials}
        </span>
      )}
      <span className="truncate font-display text-lg leading-tight text-ink">{name}</span>
    </Link>
  );
}

export function Shell({ user, children }: { user: CurrentUser; children: React.ReactNode }) {
  const nav = navForRole(user.role);
  const initials = user.name
    .split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className="flex min-h-screen w-full flex-col" style={brandStyle(user.center?.brandColor)}>
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-line bg-white">
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <div className="lg:hidden">
              <MobileNav nav={nav} userLine={`${user.name} — ${ROLE_LABELS[user.role as Role]}`} />
            </div>
            <CenterMark center={user.center} />
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="text-sm font-semibold leading-tight text-ink">{user.name}</p>
              <p className="text-xs leading-tight text-ink-soft">{ROLE_LABELS[user.role as Role]}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-secondary-soft text-sm font-bold text-secondary">
              {initials}
            </span>
            <form action={logout}>
              <button className="rounded-lg border border-line-strong bg-mist px-3 py-1.5 text-xs font-semibold text-ink hover:bg-danger-soft hover:text-ink">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        {/* Desktop sidebar — the dark tonal anchor */}
        <aside className="hidden w-60 shrink-0 bg-shell lg:block">
          <SideNav nav={nav} />
        </aside>

        <div className="flex min-w-0 flex-1 flex-col bg-mist">
          <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
          <footer className="bg-shell px-4 py-4 text-center text-xs text-shell-muted">
            <span className="inline-flex items-center gap-2">
              Powered by
              <span className="arch flex h-5 w-4 items-end justify-center bg-shell-raise pb-0.5 text-shell-text">
                <Star8 className="h-2 w-2" />
              </span>
              <span className="font-display text-sm text-shell-text">Tarbiyah</span>
              <span className="font-arabic text-xs text-gold-bright" dir="rtl">
                تربية
              </span>
            </span>
          </footer>
        </div>
      </div>
    </div>
  );
}
