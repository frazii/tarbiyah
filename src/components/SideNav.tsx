"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { NavItem } from "./Shell";
import { Icon } from "./icons";

export function SideNav({ nav }: { nav: NavItem[] }) {
  const pathname = usePathname();
  return (
    <nav className="space-y-0.5 px-3 py-4">
      {nav.map((item) => {
        const active = pathname === item.href || pathname.startsWith(item.href + "/") || pathname.startsWith(item.href + "?");
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${
              active
                ? "bg-shell-raise text-shell-text"
                : "text-shell-muted hover:bg-shell-raise/50 hover:text-shell-text"
            }`}
          >
            <Icon name={item.icon} className={`h-5 w-5 ${active ? "text-shell-text" : "text-shell-muted"}`} />
            <span className="flex-1">{item.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
