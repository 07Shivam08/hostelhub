// Opened from the reset email. Supabase signs the person in from the link; here they choose a new password.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { Alert } from "@/components/ui";
import { FadeIn, PasswordInput, StrengthMeter } from "@/components/flow";
import { BrandPanel, FieldRow, SubmitButton } from "./Welcome";

export function ResetPassword() {
  const setNewPassword = useAuth((s) => s.setNewPassword);
  const navigate = useNavigate();
  const [ready, setReady] = useState<"checking" | "yes" | "no">("checking");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Expired or reused links come back with an error in the address.
    const hash = new URLSearchParams(window.location.hash.slice(1));
    const query = new URLSearchParams(window.location.search);
    const desc = hash.get("error_description") ?? query.get("error_description");
    if (desc) {
      setLinkError(/expired|invalid/i.test(desc) ? "This reset link has expired or was already used." : desc);
      setReady("no");
      return;
    }
    const { data } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "PASSWORD_RECOVERY" || (session && event === "SIGNED_IN")) setReady("yes");
    });
    const t = setTimeout(async () => {
      const { data: s } = await supabase.auth.getSession();
      setReady((r) => (r === "checking" ? (s.session ? "yes" : "no") : r));
    }, 2500);
    return () => {
      data.subscription.unsubscribe();
      clearTimeout(t);
    };
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError("Use at least 8 characters.");
    if (password !== confirm) return setError("The two passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      await setNewPassword(password);
      toast.success("Password changed", { description: "You're signed in with your new password." });
      navigate("/", { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <BrandPanel />
      <main className="flex min-h-dvh flex-col justify-center px-5 py-8 sm:px-10">
        <div className="mx-auto w-full max-w-[400px]">
          {ready === "checking" && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Checking your reset link…
            </p>
          )}
          {ready === "no" && (
            <FadeIn className="flex flex-col gap-4">
              <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Link not valid</h1>
              <p className="text-sm text-muted-foreground">{linkError ?? "This reset link has expired or was already used."} Reset links work once and expire after an hour.</p>
              <button onClick={() => navigate("/?mode=forgot")} className="h-11 rounded-md bg-primary text-[15px] font-medium text-primary-foreground hover:opacity-90">
                Send a new link
              </button>
            </FadeIn>
          )}
          {ready === "yes" && (
            <FadeIn>
              <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
                <div className="mb-2">
                  <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.015em]">Choose a new password</h1>
                  <p className="mt-1.5 text-sm text-muted-foreground">You'll stay signed in on this device after you save it.</p>
                </div>
                {error && <Alert tone="bad" title={error} />}
                <FieldRow id="rp-pass" label="New password" hint={<StrengthMeter password={password} />}>
                  <PasswordInput id="rp-pass" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />
                </FieldRow>
                <FieldRow id="rp-confirm" label="Type it again">
                  <PasswordInput id="rp-confirm" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
                </FieldRow>
                <SubmitButton busy={busy} stage="Saving your new password…">
                  Save new password
                </SubmitButton>
              </form>
            </FadeIn>
          )}
        </div>
      </main>
    </div>
  );
}
