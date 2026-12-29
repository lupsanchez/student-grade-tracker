"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import {
  BookOpen,
  Building2,
  CalendarRange,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  FileBarChart,
  FileUp,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Pin,
  PinOff,
  Scale,
  Users,
  UsersRound,
} from "lucide-react";
import { logoutAction } from "@/lib/actions/auth";
import type { SidebarPref } from "@/lib/sidebar-pref";
import { writeSidebarPref } from "@/lib/sidebar-pref";
import type { SessionUser, Site } from "@/lib/types";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

type NavItem = { href: string; label: string; icon: React.ComponentType<{ className?: string }> };
type NavGroup = NavItem & { children: NavItem[] };
type NavEntry = NavItem | NavGroup;

function isNavGroup(entry: NavEntry): entry is NavGroup {
  return "children" in entry && Array.isArray(entry.children);
}

const sidebarControlClass =
  "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground aria-expanded:bg-transparent aria-expanded:text-sidebar-foreground/80";

function districtNav(): NavEntry[] {
  return [
    { href: "/district", label: "Overview", icon: LayoutDashboard },
    { href: "/district/sites", label: "Schools", icon: Building2 },
    { href: "/district/years", label: "School years", icon: CalendarRange },
    {
      href: "/district/templates",
      label: "Report cards",
      icon: ClipboardList,
      children: [
        { href: "/district/scales", label: "Grade scales", icon: Scale },
        { href: "/district/reports", label: "Report card reports", icon: FileBarChart },
      ],
    },
    { href: "/district/import", label: "CSV import", icon: FileUp },
  ];
}

function siteAdminNav(siteId: string): NavItem[] {
  return [
    { href: `/sites/${siteId}`, label: "Overview", icon: LayoutDashboard },
    { href: `/sites/${siteId}/students`, label: "Students", icon: Users },
    { href: `/sites/${siteId}/staff`, label: "Staff", icon: UsersRound },
    { href: `/sites/${siteId}/terms`, label: "Terms", icon: CalendarRange },
    { href: `/sites/${siteId}/courses`, label: "Courses", icon: BookOpen },
  ];
}

function siteTeacherNav(siteId: string): NavItem[] {
  return [
    { href: `/sites/${siteId}`, label: "My classes", icon: BookOpen },
  ];
}

function isActivePath(pathname: string, href: string) {
  if (pathname === href) return true;
  if (href === "/district") return false;
  const siteOverview = href.match(/^\/sites\/[^/]+$/);
  if (siteOverview) return false;
  return pathname.startsWith(`${href}/`);
}

export function AppShell({
  user,
  sites,
  sidebarPref,
  banner,
  children,
}: {
  user: SessionUser;
  sites: Site[];
  sidebarPref: SidebarPref;
  banner?: React.ReactNode;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const [pref, setPref] = useState(sidebarPref);
  const [hovering, setHovering] = useState(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const siteMatch = pathname.match(/^\/sites\/([^/]+)/);
  const courseSiteHint = pathname.startsWith("/courses/")
    ? sites.find((s) => pathname.includes(s.id))
    : null;
  const currentSiteId = siteMatch?.[1] ?? courseSiteHint?.id ?? user.memberships[0]?.siteId;
  const currentSite = sites.find((s) => s.id === currentSiteId);
  const showDistrict = user.isSystemAdmin;
  const canManageCurrentSite = Boolean(
    currentSite &&
      (user.isSystemAdmin ||
        user.memberships.some((m) => m.siteId === currentSite.id && m.role === "site_admin")),
  );
  const flyout = pref.collapsed && hovering;
  const showFull = !pref.collapsed || flyout;
  const homeHref = user.isSystemAdmin ? "/district" : currentSite ? `/sites/${currentSite.id}` : "/";

  function save(next: SidebarPref) {
    setPref(next);
    writeSidebarPref(next);
  }

  function onSidebarEnter() {
    if (leaveTimer.current) {
      clearTimeout(leaveTimer.current);
      leaveTimer.current = null;
    }
    setHovering(true);
  }

  function onSidebarLeave() {
    if (leaveTimer.current) clearTimeout(leaveTimer.current);
    leaveTimer.current = setTimeout(() => setHovering(false), 160);
  }

  const sidebar = (
    <SidebarBody
      collapsed={!showFull}
      pinned={pref.pinned}
      showControls
      user={user}
      currentSite={currentSite}
      showDistrict={showDistrict}
      canManageCurrentSite={canManageCurrentSite}
      pathname={pathname}
      homeHref={homeHref}
      onToggleCollapsed={() =>
        save({
          collapsed: showFull,
          pinned: pref.pinned,
        })
      }
      onTogglePinned={() => {
        const nextPinned = !pref.pinned;
        save({
          pinned: nextPinned,
          collapsed: nextPinned ? !showFull : true,
        });
      }}
    />
  );

  return (
    <div className="flex min-h-svh bg-background">
      {pref.collapsed ? <div className="hidden w-14 shrink-0 md:block" aria-hidden /> : null}
      <aside
        className={cn(
          "hidden bg-sidebar text-sidebar-foreground transition-[width] duration-150 md:block",
          pref.collapsed
            ? cn("fixed inset-y-0 left-0", flyout ? "z-50 w-64 shadow-xl" : "z-30 w-14")
            : "sticky top-0 z-20 h-svh w-64 shrink-0",
        )}
        onMouseEnter={onSidebarEnter}
        onMouseLeave={onSidebarLeave}
      >
        {sidebar}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        {banner}
        <header className="flex items-center gap-3 border-b border-border bg-card/80 px-4 py-2.5 backdrop-blur md:px-6">
          <Sheet>
            <SheetTrigger className="inline-flex size-8 items-center justify-center rounded-lg md:hidden">
              <Menu className="size-5" />
            </SheetTrigger>
            <SheetContent side="left" className="w-72 bg-sidebar p-0 text-sidebar-foreground">
              <SheetHeader className="sr-only">
                <SheetTitle>Menu</SheetTitle>
              </SheetHeader>
              <SidebarBody
                collapsed={false}
                pinned
                showControls={false}
                user={user}
                currentSite={currentSite}
                showDistrict={showDistrict}
                canManageCurrentSite={canManageCurrentSite}
                pathname={pathname}
                homeHref={homeHref}
              />
            </SheetContent>
          </Sheet>
          <GraduationCap className="hidden size-4 text-primary sm:block" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">
              {currentSite?.name ?? "District office"}
            </p>
          </div>
          {user.isSystemAdmin && sites.length > 0 ? (
            <DropdownMenu>
              <DropdownMenuTrigger className="inline-flex h-7 items-center rounded-lg border border-border bg-background px-2.5 text-[0.8rem] font-medium">
                Switch school
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {sites.map((site) => (
                  <DropdownMenuItem key={site.id}>
                    <Link href={`/sites/${site.id}`} className="w-full">
                      {site.name}
                    </Link>
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </header>
        <main className="flex-1 px-4 py-6 md:px-8">{children}</main>
      </div>
    </div>
  );
}

function SidebarBody({
  collapsed,
  pinned,
  showControls,
  user,
  currentSite,
  showDistrict,
  canManageCurrentSite,
  pathname,
  homeHref,
  onToggleCollapsed,
  onTogglePinned,
}: {
  collapsed: boolean;
  pinned: boolean;
  showControls: boolean;
  user: SessionUser;
  currentSite?: Site;
  showDistrict: boolean;
  canManageCurrentSite: boolean;
  pathname: string;
  homeHref: string;
  onToggleCollapsed?: () => void;
  onTogglePinned?: () => void;
}) {
  const siteRole = currentSite
    ? user.memberships.find((m) => m.siteId === currentSite.id)?.role
    : user.memberships[0]?.role;
  const role = user.isSystemAdmin
    ? "System administrator"
    : siteRole === "site_admin"
      ? "Site administrator"
      : "Teacher";
  const schoolNav = currentSite
    ? canManageCurrentSite
      ? siteAdminNav(currentSite.id)
      : siteTeacherNav(currentSite.id)
    : [];
  const brandName = currentSite?.name?.trim() || "Student Report Cards";
  const brandInitial = brandName.charAt(0).toUpperCase() || "S";

  return (
    <div className="flex h-full flex-col">
      <div className={cn("border-b border-sidebar-border", collapsed ? "px-2 py-3" : "px-4 py-4")}>
        <Link href={homeHref} className="block" title={brandName}>
          {collapsed ? (
            <span className="flex size-9 items-center justify-center rounded-lg bg-sidebar-accent font-heading text-sm text-sidebar-accent-foreground">
              {brandInitial}
            </span>
          ) : (
            <>
              <p className="font-heading text-lg leading-tight text-sidebar-foreground">
                {brandName}
              </p>
              <p className="mt-0.5 text-xs text-sidebar-foreground/60">Student Report Cards</p>
            </>
          )}
        </Link>
        {showControls ? (
          <div className={cn("mt-3 flex gap-1", collapsed ? "flex-col items-center" : "justify-end")}>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className={sidebarControlClass}
              aria-pressed={pinned}
              aria-label={pinned ? "Unpin sidebar" : "Pin sidebar"}
              title={pinned ? "Unpin sidebar" : "Pin sidebar"}
              onClick={onTogglePinned}
            >
              {pinned ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}
            </Button>
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              className={sidebarControlClass}
              aria-expanded={!collapsed}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              onClick={onToggleCollapsed}
            >
              {collapsed ? <ChevronRight className="size-3.5" /> : <ChevronLeft className="size-3.5" />}
            </Button>
          </div>
        ) : null}
      </div>
      <div className={cn("flex-1 space-y-6 overflow-y-auto py-4", collapsed ? "px-1.5" : "px-3")}>
        {showDistrict ? (
          <div>
            {collapsed ? null : (
              <p className="mb-2 px-2.5 text-[11px] font-medium tracking-wider text-sidebar-foreground/45 uppercase">
                District office
              </p>
            )}
            <nav className="flex flex-col gap-0.5">
              {districtNav().map((item) => (
                <DistrictNavEntry
                  key={item.href}
                  entry={item}
                  collapsed={collapsed}
                  pathname={pathname}
                />
              ))}
            </nav>
          </div>
        ) : null}
        {currentSite ? (
          <div>
            {collapsed ? null : (
              <p className="mb-2 px-2.5 text-[11px] font-medium tracking-wider text-sidebar-foreground/45 uppercase">
                {currentSite.name}
              </p>
            )}
            <nav className="flex flex-col gap-0.5">
              {schoolNav.map((item) => (
                <SideLink
                  key={item.href}
                  item={item}
                  collapsed={collapsed}
                  active={isActivePath(pathname, item.href) || pathname === item.href}
                />
              ))}
            </nav>
          </div>
        ) : null}
      </div>
      <div className={cn("border-t border-sidebar-border", collapsed ? "p-2" : "p-3")}>
        {collapsed ? (
          <p
            className="mb-2 flex size-9 items-center justify-center rounded-full bg-sidebar-accent text-xs font-medium"
            title={`${user.fullName} · ${role}`}
          >
            {user.fullName.slice(0, 1)}
          </p>
        ) : (
          <>
            <p className="truncate px-2 text-sm text-sidebar-foreground">{user.fullName}</p>
            <p className="truncate px-2 text-xs text-sidebar-foreground/55">{role}</p>
          </>
        )}
        <form action={logoutAction} className={collapsed ? "" : "mt-2"}>
          <Button
            type="submit"
            variant="ghost"
            title="Sign out"
            aria-label="Sign out"
            className={cn(
              "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-foreground",
              collapsed ? "size-9 px-0" : "w-full justify-start",
            )}
          >
            <LogOut className="size-4" />
            {collapsed ? null : "Sign out"}
          </Button>
        </form>
      </div>
    </div>
  );
}

function DistrictNavEntry({
  entry,
  collapsed,
  pathname,
}: {
  entry: NavEntry;
  collapsed: boolean;
  pathname: string;
}) {
  const parentActive = isActivePath(pathname, entry.href) || pathname === entry.href;
  if (!isNavGroup(entry)) {
    return <SideLink item={entry} collapsed={collapsed} active={parentActive} />;
  }
  return (
    <div>
      <SideLink item={entry} collapsed={collapsed} active={parentActive} />
      {collapsed ? null : (
        <div className="mt-0.5 ml-4 space-y-0.5 border-l border-sidebar-border/70 pl-2">
          {entry.children.map((child) => (
            <SideLink
              key={child.href}
              item={child}
              collapsed={false}
              active={isActivePath(pathname, child.href) || pathname === child.href}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function SideLink({
  item,
  active,
  collapsed,
}: {
  item: NavItem;
  active: boolean;
  collapsed: boolean;
}) {
  const Icon = item.icon;
  return (
    <Link
      href={item.href}
      title={collapsed ? item.label : undefined}
      className={cn(
        "flex items-center rounded-lg text-sm transition-colors",
        collapsed ? "justify-center px-2 py-2" : "gap-2 px-2.5 py-2",
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "text-sidebar-foreground/75 hover:bg-sidebar-accent/70 hover:text-sidebar-foreground",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {collapsed ? <span className="sr-only">{item.label}</span> : item.label}
    </Link>
  );
}
