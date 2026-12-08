import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Command } from "cmdk";
import {
  Bell,
  BedDouble,
  Building2,
  ClipboardList,
  CreditCard,
  DoorOpen,
  Home,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Monitor,
  CloudOff,
  RefreshCw,
  ScrollText,
  CircleCheck,
  UserRound,
  Search,
  Settings2,
  Sun,
  UserRoundCheck,
  Users,
  UtensilsCrossed,
  Wrench,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";
import { audienceIds, useCurrentUser, useDb } from "@/lib/store";
import { useAuth } from "@/lib/auth";
import { cn, relTime } from "@/lib/format";
import { currentBedOf } from "@/lib/rules";
import type { Role } from "@/lib/types";
import { Avatar } from "./ui";
import { AskButton } from "@/features/student/Ask";

interface NavItem {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
}

export function navFor(role: Role, hasBed: boolean): NavItem[] {
  if (role === "student")
    return [
      { to: "/student", label: "Home", icon: Home, end: true },
      { to: hasBed ? "/student/room" : "/student/find", label: hasBed ? "My room" : "Find a room", icon: BedDouble },
      { to: "/student/complaints", label: "Complaints", icon: Wrench },
      { to: "/student/leave", label: "Leave", icon: DoorOpen },
      { to: "/student/visitors", label: "Visitors", icon: Users },
      { to: "/student/payments", label: "Payments", icon: CreditCard },
      { to: "/student/mess", label: "Mess", icon: UtensilsCrossed },
    ];
  if (role === "warden")
    return [
      { to: "/warden", label: "Today", icon: LayoutDashboard, end: true },
      { to: "/warden/rooms", label: "Rooms", icon: BedDouble },
      { to: "/warden/complaints", label: "Complaints", icon: Wrench },
      { to: "/warden/leave", label: "Leave", icon: DoorOpen },
      { to: "/warden/gate", label: "Gate and visitors", icon: UserRoundCheck },
      { to: "/warden/notices", label: "Notices", icon: Megaphone },
    ];
  return [
    { to: "/manager", label: "Overview", icon: LayoutDashboard, end: true },
    { to: "/manager/inventory", label: "Rooms and pricing", icon: Building2 },
    { to: "/manager/people", label: "People", icon: Users },
    { to: "/manager/money", label: "Money", icon: CreditCard },
    { to: "/manager/complaints", label: "Complaints", icon: Wrench },
    { to: "/manager/settings", label: "Rules and settings", icon: Settings2 },
    { to: "/manager/audit", label: "Audit log", icon: ScrollText },
  ];
}

export type ThemeMode = "light" | "dark" | "system";

function applyTheme(mode: ThemeMode, animate: boolean) {
  const dark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  const html = document.documentElement;
  if (animate) {
    html.classList.add("theme-switching");
    setTimeout(() => html.classList.remove("theme-switching"), 320);
  }
  html.classList.toggle("dark", dark);
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", dark ? "#15171f" : "#f8f8fb");
}

export function useTheme() {
  const [mode, setMode] = useState<ThemeMode>(() => {
    try {
      return (localStorage.getItem("hostelhub-theme") as ThemeMode) || "system";
    } catch {
      return "system";
    }
  });
  const [dark, setDark] = useState(() => document.documentElement.classList.contains("dark"));
  useEffect(() => {
    if (mode !== "system") return;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const on = () => {
      applyTheme("system", true);
      setDark(document.documentElement.classList.contains("dark"));
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [mode]);
  const choose = (m: ThemeMode) => {
    try {
      localStorage.setItem("hostelhub-theme", m);
    } catch {
      /* storage blocked */
    }
    applyTheme(m, true);
    setMode(m);
    setDark(document.documentElement.classList.contains("dark"));
  };
  return { mode, dark, choose, toggle: () => choose(dark ? "light" : "dark") };
}

/** Whether the person's changes are saved: shown at the foot of the sidebar. */
function SyncState() {
  const status = useDb((s) => s.status);
  const waiting = useDb((s) => s.pending.length);
  const flush = useDb((s) => s.flush);
  const poll = useDb((s) => s.poll);
  const view =
    status === "offline"
      ? { icon: CloudOff, tone: "text-warning", title: "No connection", text: waiting ? `${waiting} ${waiting === 1 ? "change" : "changes"} saved on this device. They'll sync when you're back online.` : "Showing what you last saw. Changes sync when you're back online." }
      : status === "error"
        ? { icon: CloudOff, tone: "text-danger", title: "Can't reach HostelHub", text: "We'll keep trying." }
        : status === "syncing" || waiting
          ? { icon: RefreshCw, tone: "text-muted-foreground", title: "Saving…", text: "" }
          : { icon: CircleCheck, tone: "text-success", title: "All changes saved", text: "Updates from others appear on their own." };
  return (
    <div className="mt-auto rounded-lg border border-border p-3 text-xs text-muted-foreground" role="status" aria-live="polite">
      <p className={cn("flex items-center gap-1.5 font-medium", view.tone)}>
        <view.icon className={cn("size-3.5", view.icon === RefreshCw && "animate-spin")} aria-hidden /> {view.title}
      </p>
      {view.text && <p className="mt-0.5">{view.text}</p>}
      {(status === "offline" || status === "error") && (
        <button className="mt-1.5 font-medium text-primary hover:underline" onClick={() => void flush().then(poll)}>
          Try now
        </button>
      )}
    </div>
  );
}

export function AppShell() {
  const user = useCurrentUser();
  const hasBed = useDb((s) => (user?.studentId ? Boolean(currentBedOf(s.db, user.studentId)) : false));
  const hostel = useDb((s) => s.db.settings.hostelName);
  const items = useMemo(() => (user ? navFor(user.role, hasBed) : []), [user, hasBed]);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setMobileOpen(false), [location.pathname]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setCmdOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!user) return null;

  const sidebar = (
    <nav aria-label="Main" className="flex h-full flex-col gap-1 px-3 py-4">
      <div className="mb-5 flex items-center gap-3 rounded-xl border border-border bg-background/60 p-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-[oklch(0.58_0.18_295)] text-[15px] font-bold text-primary-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.2)]">H</span>
        <div className="min-w-0">
          <p className="text-[14px] leading-tight font-semibold tracking-[-0.01em]">HostelHub</p>
          <p className="truncate text-xs text-muted-foreground" title={hostel}>{hostel}</p>
        </div>
      </div>
      <p className="mb-1 px-2.5 text-[11px] font-semibold tracking-wide text-faint uppercase">Menu</p>
      {items.map((it) => (
        <NavLink
          key={it.to}
          to={it.to}
          end={it.end}
          className={({ isActive }) =>
            cn(
              "group relative flex h-10 items-center gap-3 rounded-lg px-2.5 text-sm font-medium transition-colors",
              isActive ? "bg-primary-soft font-semibold text-primary" : "text-secondary-foreground hover:bg-muted hover:text-foreground",
            )
          }
        >
          {({ isActive }) => (
            <>
              {isActive && <motion.span layoutId="nav-active" className="absolute top-2 bottom-2 left-0 w-[3px] rounded-full bg-primary" transition={{ type: "spring", stiffness: 500, damping: 40 }} />}
              <it.icon className={cn("size-[18px] shrink-0 transition-transform group-hover:scale-105", isActive ? "text-primary" : "text-muted-foreground group-hover:text-foreground")} aria-hidden />
              {it.label}
            </>
          )}
        </NavLink>
      ))}
      <SyncState />
    </nav>
  );

  return (
    <div className="flex min-h-dvh">
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 border-r border-border bg-card lg:block">{sidebar}</aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <button className="absolute inset-0 bg-black/40" aria-label="Close menu" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 w-64 border-r border-border bg-card shadow-float">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-16 items-center gap-2 border-b border-border bg-background/80 px-4 backdrop-blur-md lg:px-8">
          <button className="rounded-md p-2 text-secondary-foreground hover:bg-muted lg:hidden" aria-label="Open menu" onClick={() => setMobileOpen(true)}>
            <Menu className="size-5" />
          </button>
          <button
            onClick={() => setCmdOpen(true)}
            className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-card px-3 text-sm text-muted-foreground hover:border-border-strong sm:max-w-80"
          >
            <Search className="size-4 shrink-0" aria-hidden />
            <span className="truncate">Search or jump to…</span>
            <kbd className="ml-auto hidden rounded border border-border px-1.5 text-[11px] sm:inline">Ctrl K</kbd>
          </button>
          <div className="ml-auto flex items-center gap-1">
            <ThemeButton />
            <Notifications />
            <UserMenu />
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-7 lg:px-8">
          <PageTransition />
        </main>
      </div>

      {user.role === "student" && <AskButton />}
      <CommandPalette open={cmdOpen} onOpenChange={setCmdOpen} items={items} />
    </div>
  );
}

/** Each page slides in gently when you move between sections. */
function PageTransition() {
  const location = useLocation();
  const reduce = useReducedMotion();
  return (
    <AnimatePresence mode="wait" initial={false}>
      <motion.div
        key={location.pathname}
        initial={{ opacity: 0, y: reduce ? 0 : 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: reduce ? 0 : -6, transition: { duration: 0.12 } }}
        transition={{ duration: 0.26, ease: [0.23, 1, 0.32, 1] }}
      >
        <Outlet />
      </motion.div>
    </AnimatePresence>
  );
}

function ThemeButton() {
  const { mode, dark, choose } = useTheme();
  const options: { value: ThemeMode; label: string; icon: LucideIcon }[] = [
    { value: "light", label: "Light", icon: Sun },
    { value: "dark", label: "Dark", icon: Moon },
    { value: "system", label: "Match my device", icon: Monitor },
  ];
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="relative flex size-9 items-center justify-center overflow-hidden rounded-lg text-secondary-foreground transition-colors hover:bg-muted" aria-label="Theme">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span key={dark ? "moon" : "sun"} initial={{ y: 14, opacity: 0, rotate: -40 }} animate={{ y: 0, opacity: 1, rotate: 0 }} exit={{ y: -14, opacity: 0, rotate: 40 }} transition={{ duration: 0.22 }}>
            {dark ? <Moon className="size-[18px]" /> : <Sun className="size-[18px]" />}
          </motion.span>
        </AnimatePresence>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} className="z-50 w-52 rounded-xl border border-border bg-card p-1 shadow-float data-[state=open]:animate-[rise_180ms_var(--ease-out)]">
          <p className="px-2.5 pt-1.5 pb-1 text-xs font-medium text-muted-foreground">Appearance</p>
          {options.map((o) => (
            <Dropdown.Item
              key={o.value}
              onSelect={() => choose(o.value)}
              className={cn("flex h-9 cursor-pointer items-center gap-2.5 rounded-lg px-2.5 text-sm outline-none data-[highlighted]:bg-muted", mode === o.value && "font-semibold text-primary")}
            >
              <o.icon className="size-4" aria-hidden /> {o.label}
              {mode === o.value && <span className="ml-auto size-1.5 rounded-full bg-primary" aria-hidden />}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

function Notifications() {
  const user = useCurrentUser();
  const ids = audienceIds(user);
  const all = useDb((s) => s.db.notifications);
  const markAllRead = useDb((s) => s.markAllRead);
  const mine = useMemo(() => all.filter((n) => ids.includes(n.userId)).slice(0, 30), [all, ids.join()]);
  const unread = mine.filter((n) => !n.read).length;
  const navigate = useNavigate();
  return (
    <Dropdown.Root onOpenChange={(o) => !o && unread && markAllRead(ids)}>
      <Dropdown.Trigger className="relative rounded-md p-2 text-secondary-foreground hover:bg-muted" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
        <Bell className="size-[18px]" />
        {unread > 0 && (
          <span className="absolute top-1 right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-semibold text-white tnum">{unread > 9 ? "9+" : unread}</span>
        )}
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} className="z-50 w-[min(92vw,380px)] rounded-lg border border-border bg-card shadow-float">
          <div className="border-b border-border px-4 py-3 text-sm font-semibold">Notifications</div>
          <div className="max-h-[60vh] overflow-y-auto">
            {mine.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-muted-foreground">Nothing yet. Updates on your requests show up here.</p>
            ) : (
              mine.map((n) => (
                <Dropdown.Item
                  key={n.id}
                  onSelect={() => n.link && navigate(n.link)}
                  className="flex cursor-pointer gap-3 border-b border-border px-4 py-3 outline-none last:border-0 data-[highlighted]:bg-muted"
                >
                  <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", n.read ? "bg-transparent" : n.level === "urgent" ? "bg-danger" : "bg-primary")} aria-hidden />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{n.title}</span>
                    <span className="block text-[13px] text-muted-foreground">{n.body}</span>
                    <span className="mt-0.5 block text-xs text-faint">{relTime(n.at)}</span>
                  </span>
                </Dropdown.Item>
              ))
            )}
          </div>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

function UserMenu() {
  const user = useCurrentUser()!;
  const signOut = useAuth((s) => s.signOut);
  const email = useAuth((s) => s.account?.email);
  const navigate = useNavigate();
  const roleLabel = user.role === "student" ? "Student" : user.role === "warden" ? user.title ?? "Warden" : user.title ?? "Manager";
  return (
    <Dropdown.Root>
      <Dropdown.Trigger className="flex items-center gap-2 rounded-md p-1 pr-2 hover:bg-muted" aria-label="Account menu">
        <Avatar name={user.name} />
        <span className="hidden text-left sm:block">
          <span className="block text-[13px] leading-tight font-medium">{user.name}</span>
          <span className="block text-xs leading-tight text-muted-foreground">{roleLabel}</span>
        </span>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content align="end" sideOffset={8} className="z-50 w-60 rounded-lg border border-border bg-card p-1 shadow-float">
          <div className="border-b border-border px-2.5 pt-1.5 pb-2">
            <p className="truncate text-sm font-medium">{user.name}</p>
            <p className="truncate text-xs text-muted-foreground" title={email}>{email}</p>
          </div>
          {user.role === "student" && (
            <Dropdown.Item onSelect={() => navigate("/student/profile")} className="mt-1 flex h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm outline-none data-[highlighted]:bg-muted">
              <UserRound className="size-4" aria-hidden /> My profile
            </Dropdown.Item>
          )}
          <Dropdown.Item
            onSelect={() => {
              void signOut().then(() => navigate("/"));
            }}
            className="flex h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm outline-none data-[highlighted]:bg-muted"
          >
            <LogOut className="size-4" aria-hidden /> Sign out
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}

function CommandPalette({ open, onOpenChange, items }: { open: boolean; onOpenChange: (v: boolean) => void; items: NavItem[] }) {
  const navigate = useNavigate();
  const user = useCurrentUser();
  const go = (to: string) => {
    onOpenChange(false);
    navigate(to);
  };
  const actions: { label: string; to: string; icon: LucideIcon }[] =
    user?.role === "student"
      ? [
          { label: "Report a problem", to: "/student/complaints?new=1", icon: Wrench },
          { label: "Apply for leave", to: "/student/leave?new=1", icon: DoorOpen },
          { label: "Register a visitor", to: "/student/visitors?new=1", icon: Users },
          { label: "Pay my bill", to: "/student/payments", icon: CreditCard },
          { label: "Browse free beds", to: "/student/find", icon: BedDouble },
        ]
      : user?.role === "warden"
        ? [
            { label: "Open gate device mode", to: "/gate", icon: UserRoundCheck },
            { label: "Post a notice", to: "/warden/notices?new=1", icon: Megaphone },
            { label: "Approve room bookings", to: "/warden/rooms", icon: ClipboardList },
          ]
        : [
            { label: "Add a room", to: "/manager/inventory?new=1", icon: Building2 },
            { label: "Invite a warden", to: "/manager/people", icon: Users },
            { label: "Confirm UPI payments", to: "/manager/money", icon: CreditCard },
            { label: "Generate monthly bills", to: "/manager/money", icon: CreditCard },
          ];
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 px-4 pt-[12vh]" onMouseDown={() => onOpenChange(false)}>
      <Command
        label="Command menu"
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.key === "Escape" && onOpenChange(false)}
        className="w-full max-w-lg overflow-hidden rounded-xl border border-border bg-card shadow-float"
      >
        <div className="flex items-center gap-2 border-b border-border px-4">
          <Search className="size-4 text-muted-foreground" aria-hidden />
          <Command.Input autoFocus placeholder="Jump to a page or action…" className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-faint" />
          <button onClick={() => onOpenChange(false)} aria-label="Close" className="rounded p-1 text-muted-foreground hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>
        <Command.List className="max-h-80 overflow-y-auto p-2">
          <Command.Empty className="px-3 py-6 text-center text-sm text-muted-foreground">No matches.</Command.Empty>
          <Command.Group heading="Pages" className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5">
            {items.map((i) => (
              <Command.Item key={i.to} onSelect={() => go(i.to)} className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-foreground data-[selected=true]:bg-muted">
                <i.icon className="size-4 text-muted-foreground" aria-hidden /> {i.label}
              </Command.Item>
            ))}
          </Command.Group>
          <Command.Group heading="Actions" className="text-xs text-muted-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5">
            {actions.map((a) => (
              <Command.Item key={a.label} onSelect={() => go(a.to)} className="flex h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-sm text-foreground data-[selected=true]:bg-muted">
                <a.icon className="size-4 text-muted-foreground" aria-hidden /> {a.label}
              </Command.Item>
            ))}
          </Command.Group>
        </Command.List>
      </Command>
    </div>
  );
}
