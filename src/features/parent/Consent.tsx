import { CalendarDays, CheckCircle2, Clock, Loader2, MapPin, MessageSquareText, ShieldCheck, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { api } from "@/lib/api";
import { duration } from "@/lib/format";
import { dayTimeText } from "@/lib/time";
import { Button } from "@/components/ui";
import { FadeIn, SuccessMark } from "@/components/flow";

interface ConsentInfo {
  hostelName: string;
  timezone: string;
  student: string;
  parentName?: string;
  type: "home" | "outing" | "emergency";
  from: number;
  to: number;
  destination: string;
  reason: string;
  status: string;
  expiresAt?: number;
}

/** What a parent sees from the WhatsApp/SMS link: no app, no login, only what they need to decide. */
export function ParentConsent() {
  const { token = "" } = useParams();
  const [info, setInfo] = useState<ConsentInfo | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "gone" | "approved" | "declined">("loading");
  const [busy, setBusy] = useState<null | "approve" | "decline">(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ConsentInfo & { ok: boolean }>(`/api/public/consent/${encodeURIComponent(token)}`, { auth: false })
      .then((r) => {
        setInfo(r);
        setState(r.status === "awaiting_parent" ? "ready" : "gone");
      })
      .catch(() => setState("gone"));
  }, [token]);

  const decide = async (approve: boolean) => {
    setBusy(approve ? "approve" : "decline");
    setError(null);
    try {
      await api(`/api/public/consent/${encodeURIComponent(token)}`, { body: { approve }, auth: false });
      setState(approve ? "approved" : "declined");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const typeLabel = info ? { home: "Going home", outing: "Outing", emergency: "Emergency leave" }[info.type] : "";

  return (
    <div className="flex min-h-dvh flex-col bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-14 max-w-md items-center gap-2.5 px-5">
          <span className="flex size-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-[oklch(0.58_0.18_295)] text-sm font-bold text-primary-foreground">H</span>
          <div className="min-w-0">
            <p className="truncate text-sm leading-tight font-semibold">{info?.hostelName ?? "HostelHub"}</p>
            <p className="text-xs text-muted-foreground">Leave approval for parents</p>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-md flex-1 px-5 py-8">
        {state === "loading" && (
          <p className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground" role="status">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Opening the request…
          </p>
        )}

        {state === "gone" && (
          <FadeIn className="rounded-2xl border border-border bg-card p-7 text-center shadow-card">
            <span className="mx-auto mb-4 flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
              <Clock className="size-6" aria-hidden />
            </span>
            <h1 className="text-lg font-semibold">This link has been used or has expired</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">Each link works once. If you still need to respond, please call the hostel office.</p>
          </FadeIn>
        )}

        {(state === "approved" || state === "declined") && (
          <FadeIn className="flex flex-col items-center rounded-2xl border border-border bg-card p-7 text-center shadow-card">
            {state === "approved" ? <SuccessMark /> : <XCircle className="size-12 text-danger" aria-hidden />}
            <h1 className="mt-4 text-xl font-semibold">{state === "approved" ? "Thank you. Leave approved." : "Leave declined."}</h1>
            <p className="mt-1.5 text-sm text-muted-foreground">
              {state === "approved" ? "The warden will now issue the gate pass. You can close this page." : `We've let ${info?.student ?? "your child"} know. They can talk to you and apply again.`}
            </p>
          </FadeIn>
        )}

        {state === "ready" && info && (
          <FadeIn>
            <p className="text-sm text-muted-foreground">Namaste{info.parentName ? ` ${info.parentName.split(" ")[0]}` : ""}, your child has asked for leave</p>
            <h1 className="mt-1 text-[28px] leading-tight font-semibold tracking-[-0.02em]">{info.student}</h1>
            <span className={`mt-3 inline-flex h-7 items-center rounded-full px-3 text-xs font-semibold ${info.type === "emergency" ? "bg-danger-soft text-danger" : "bg-primary-soft text-primary"}`}>{typeLabel}</span>

            <div className="mt-6 overflow-hidden rounded-2xl border border-border bg-card shadow-card">
              <Detail icon={MapPin} label="Going to" value={info.destination} />
              <Detail icon={CalendarDays} label="Leaves" value={dayTimeText(info.from, info.timezone)} />
              <Detail icon={CalendarDays} label="Back by" value={`${dayTimeText(info.to, info.timezone)} · ${duration(info.to - info.from)} away`} />
              {info.reason && <Detail icon={MessageSquareText} label="Reason" value={info.reason} />}
            </div>

            {error && (
              <p className="mt-4 rounded-xl bg-danger-soft px-4 py-3 text-sm text-danger" role="alert">
                {error}
              </p>
            )}

            <div className="mt-6 grid grid-cols-2 gap-3">
              <Button variant="danger" size="lg" loading={busy === "decline"} disabled={!!busy} onClick={() => void decide(false)}>
                Decline
              </Button>
              <Button size="lg" loading={busy === "approve"} disabled={!!busy} onClick={() => void decide(true)}>
                <CheckCircle2 className="size-4" aria-hidden /> Approve
              </Button>
            </div>
            <p className="mt-5 flex items-start gap-2 text-xs text-muted-foreground">
              <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              This link works once{info.expiresAt ? ` and expires in ${duration(info.expiresAt - Date.now())}` : ""}. If you don't reply, the warden decides.
            </p>
          </FadeIn>
        )}
      </main>
    </div>
  );
}

function Detail({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="flex items-start gap-3 border-b border-border px-5 py-3.5 last:border-0">
      <Icon className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-[15px] font-medium">{value}</p>
      </div>
    </div>
  );
}
