import { useEffect, useMemo } from "react";
import { createBrowserRouter, Navigate, Outlet, useParams, useRouteError } from "react-router";
import { Loader2, WifiOff } from "lucide-react";
import { AppShell } from "./components/AppShell";
import { useAuth } from "./lib/auth";
import { useDb } from "./lib/store";
import type { Role } from "./lib/types";
import { Welcome } from "./features/auth/Welcome";
import { Onboarding, rememberJoinCode } from "./features/onboarding/Onboarding";
import { ParentConsent } from "./features/parent/Consent";

const HOME: Record<Role, string> = { student: "/student", warden: "/warden", manager: "/manager" };

export function Splash({ text = "Loading your hostel…" }: { text?: string }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 text-sm text-muted-foreground" role="status" aria-live="polite">
      <img src="/favicon.svg" alt="" className="size-10" />
      <span className="flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" aria-hidden /> {text}
      </span>
    </div>
  );
}

function OfflineScreen() {
  const refresh = useAuth((s) => s.refresh);
  return (
    <div className="mx-auto flex min-h-dvh max-w-sm flex-col items-center justify-center gap-3 px-6 text-center">
      <WifiOff className="size-8 text-muted-foreground" aria-hidden />
      <h1 className="text-lg font-semibold">Can't reach HostelHub</h1>
      <p className="text-sm text-muted-foreground">Check your internet connection. Anything you already did on this device is saved and will sync.</p>
      <button onClick={() => void refresh()} className="text-sm font-medium text-primary underline">
        Try again
      </button>
    </div>
  );
}

/** Signed in, part of a hostel, data loaded, and the right role for this part of the app. */
function RequireRole({ role }: { role: Role }) {
  const status = useAuth((s) => s.status);
  const member = useAuth((s) => s.member);
  const loaded = useDb((s) => s.loaded);
  if (status === "loading") return <Splash />;
  if (status === "offline") return <OfflineScreen />;
  if (status !== "ready" || !member) return <Navigate to="/" replace />;
  if (member.role !== role) return <Navigate to={HOME[member.role]} replace />;
  if (!loaded) return <Splash />;
  return <Outlet />;
}

function Landing() {
  const status = useAuth((s) => s.status);
  const member = useAuth((s) => s.member);
  if (status === "loading") return <Splash text="Starting…" />;
  if (status === "offline") return <OfflineScreen />;
  if (status === "signedOut") return <Welcome />;
  if (status === "noHostel") return <Onboarding />;
  return <Navigate to={HOME[member!.role]} replace />;
}

/** Shareable join link: /join/ABCD2345 */
function JoinLink() {
  const { code = "" } = useParams();
  const status = useAuth((s) => s.status);
  if (code) rememberJoinCode(code.toUpperCase());
  if (status === "loading") return <Splash text="Starting…" />;
  if (status === "signedOut") return <Welcome inviteCode={code.toUpperCase()} />;
  if (status === "noHostel") return <Onboarding inviteCode={code.toUpperCase()} />;
  return <Navigate to="/" replace />;
}

/** A page's code failed to download: a new version was deployed, or the dev server rebuilt. */
export const isChunkError = (err: unknown) => /dynamically imported module|Importing a module script failed|error loading dynamically imported|Failed to fetch module|Unable to preload CSS/i.test(String((err as Error)?.message ?? err));

function RouteError() {
  const err = useRouteError() as Error | undefined;
  const ref = useMemo(() => `ERR-${Math.random().toString(36).slice(2, 6).toUpperCase()}`, []);
  const chunk = isChunkError(err);
  useEffect(() => {
    console.error(ref, err);
    // Load the new version once instead of showing an error.
    if (chunk && !sessionStorage.getItem("hostelhub-reloaded")) {
      sessionStorage.setItem("hostelhub-reloaded", "1");
      window.location.reload();
    }
  }, [chunk, err, ref]);
  if (chunk && !sessionStorage.getItem("hostelhub-reloaded")) return <Splash text="Loading the latest version…" />;
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-3 px-6 text-center">
      <h1 className="text-lg font-semibold">{chunk ? "HostelHub was just updated" : "Something went wrong on our side"}</h1>
      <p className="text-sm text-muted-foreground">
        {chunk ? "Reload to get the latest version. Nothing you saved is lost." : "Your data is safe. Reload the page, and if it happens again share this reference with support:"}{" "}
        {!chunk && <span className="font-medium text-foreground">{ref}</span>}
      </p>
      <div className="mt-1 flex gap-2">
        <button
          onClick={() => {
            sessionStorage.removeItem("hostelhub-reloaded");
            window.location.reload();
          }}
          className="h-9 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90"
        >
          Reload
        </button>
        <a href="/" className="flex h-9 items-center rounded-md border border-border-strong px-4 text-sm font-medium hover:bg-muted">
          Back to start
        </a>
      </div>
      {err && !chunk && (
        <details className="mt-3 w-full text-left text-xs text-muted-foreground">
          <summary className="cursor-pointer">Technical details</summary>
          <pre className="mt-2 max-h-48 overflow-auto rounded-md bg-muted p-3 whitespace-pre-wrap">{String(err.stack ?? err.message ?? err).slice(0, 2000)}</pre>
        </details>
      )}
    </div>
  );
}

export const router = createBrowserRouter([
  { path: "/", element: <Landing />, errorElement: <RouteError /> },
  { path: "/join/:code", element: <JoinLink />, errorElement: <RouteError /> },
  { path: "/reset-password", lazy: () => import("./features/auth/ResetPassword").then((m) => ({ Component: m.ResetPassword })), errorElement: <RouteError /> },
  { path: "/consent/:token", element: <ParentConsent />, errorElement: <RouteError /> },
  {
    element: <RequireRole role="warden" />,
    errorElement: <RouteError />,
    children: [{ path: "/gate", lazy: () => import("./features/warden/GateDevice").then((m) => ({ Component: m.GateDevice })) }],
  },
  {
    element: <AppShell />,
    errorElement: <RouteError />,
    children: [
      {
        element: <RequireRole role="student" />,
        children: [
          { path: "/student", lazy: () => import("./features/student/Home").then((m) => ({ Component: m.StudentHome })) },
          { path: "/student/find", lazy: () => import("./features/student/FindRoom").then((m) => ({ Component: m.FindRoom })) },
          { path: "/student/room", lazy: () => import("./features/student/MyRoom").then((m) => ({ Component: m.MyRoom })) },
          { path: "/student/complaints", lazy: () => import("./features/student/Complaints").then((m) => ({ Component: m.StudentComplaints })) },
          { path: "/student/leave", lazy: () => import("./features/student/Leave").then((m) => ({ Component: m.StudentLeave })) },
          { path: "/student/visitors", lazy: () => import("./features/student/Visitors").then((m) => ({ Component: m.StudentVisitors })) },
          { path: "/student/payments", lazy: () => import("./features/student/Payments").then((m) => ({ Component: m.StudentPayments })) },
          { path: "/student/mess", lazy: () => import("./features/student/Mess").then((m) => ({ Component: m.StudentMess })) },
          { path: "/student/profile", lazy: () => import("./features/student/Profile").then((m) => ({ Component: m.StudentProfile })) },
        ],
      },
      {
        element: <RequireRole role="warden" />,
        children: [
          { path: "/warden", lazy: () => import("./features/warden/Today").then((m) => ({ Component: m.WardenToday })) },
          { path: "/warden/rooms", lazy: () => import("./features/warden/Rooms").then((m) => ({ Component: m.WardenRooms })) },
          { path: "/warden/complaints", lazy: () => import("./features/warden/Complaints").then((m) => ({ Component: m.ComplaintsBoard })) },
          { path: "/warden/leave", lazy: () => import("./features/warden/Leave").then((m) => ({ Component: m.WardenLeave })) },
          { path: "/warden/gate", lazy: () => import("./features/warden/Gate").then((m) => ({ Component: m.WardenGate })) },
          { path: "/warden/notices", lazy: () => import("./features/warden/Notices").then((m) => ({ Component: m.WardenNotices })) },
        ],
      },
      {
        element: <RequireRole role="manager" />,
        children: [
          { path: "/manager", lazy: () => import("./features/manager/Overview").then((m) => ({ Component: m.ManagerOverview })) },
          { path: "/manager/inventory", lazy: () => import("./features/manager/Inventory").then((m) => ({ Component: m.ManagerInventory })) },
          { path: "/manager/money", lazy: () => import("./features/manager/Money").then((m) => ({ Component: m.ManagerMoney })) },
          { path: "/manager/complaints", lazy: () => import("./features/warden/Complaints").then((m) => ({ Component: m.ComplaintsBoard })) },
          { path: "/manager/people", lazy: () => import("./features/manager/People").then((m) => ({ Component: m.ManagerPeople })) },
          { path: "/manager/settings", lazy: () => import("./features/manager/Settings").then((m) => ({ Component: m.ManagerSettings })) },
          { path: "/manager/audit", lazy: () => import("./features/manager/Audit").then((m) => ({ Component: m.ManagerAudit })) },
        ],
      },
    ],
  },
  { path: "*", element: <Navigate to="/" replace /> },
]);
