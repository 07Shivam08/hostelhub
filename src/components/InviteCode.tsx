// How a join code is shown everywhere (onboarding success, warden Today, manager People):
// the code as letter tiles, a scannable QR, and one-tap copy, WhatsApp share and a printable poster.
import { useRef, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Check, Copy, Link2, MessageCircle, Printer, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/format";

export function joinLink(code: string) {
  return `${window.location.origin}/join/${code}`;
}

async function copy(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
    return true;
  } catch {
    toast.error("Couldn't copy. Select it and copy it yourself.");
    return false;
  }
}

export function InviteCode({
  code,
  hostelName,
  label = "Student join code",
  hint = "Students sign up, enter this code and book a bed.",
  audience = "students",
  expires,
  onRotate,
  compact,
  className,
}: {
  code: string;
  hostelName: string;
  label?: string;
  hint?: string;
  audience?: "students" | "staff";
  expires?: string;
  onRotate?: () => void;
  compact?: boolean;
  className?: string;
}) {
  const link = joinLink(code);
  const qrRef = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const message =
    audience === "students"
      ? `Join ${hostelName} on HostelHub to book your bed, apply for leave and pay bills. Open ${link} or enter code ${code}.`
      : `You're invited to help run ${hostelName} on HostelHub. Open ${link} (code ${code}). It works once.`;

  const flash = async (what: "code" | "link") => {
    if (await copy(what === "code" ? code : link, what === "code" ? "Code" : "Link")) {
      setCopied(what);
      setTimeout(() => setCopied(null), 1600);
    }
  };

  const printPoster = () => {
    const svg = qrRef.current?.querySelector("svg")?.outerHTML ?? "";
    const w = window.open("", "_blank", "width=720,height=960");
    if (!w) return toast.error("Allow pop-ups to print the poster.");
    w.document.write(`<!doctype html><html><head><title>Join ${hostelName}</title><style>
      @page { size: A4; margin: 18mm }
      body { font-family: "Plus Jakarta Sans Variable", "Segoe UI", system-ui, sans-serif; color: #141826; text-align: center; margin: 0; padding: 40px 24px }
      h1 { font-size: 34px; margin: 0 0 8px; letter-spacing: -0.02em } p { font-size: 17px; color: #4b5163; margin: 0 }
      .qr { margin: 40px auto 28px; width: 300px; padding: 18px; border: 2px solid #e6e7ee; border-radius: 24px } .qr svg { width: 100%; height: auto }
      .code { font-size: 48px; font-weight: 700; letter-spacing: 0.22em; margin: 8px 0 6px } .link { font-size: 15px; color: #3c4bd0 } .foot { margin-top: 48px; font-size: 13px; color: #8a8fa3 }
    </style></head><body><h1>Join ${hostelName}</h1><p>${audience === "students" ? "Book your bed, apply for leave and pay bills on HostelHub." : "Staff invite for HostelHub."}</p>
      <div class="qr">${svg}</div><p>Scan the code, or sign up and enter</p><div class="code">${code}</div><div class="link">${link}</div><div class="foot">HostelHub</div>
      <script>setTimeout(function(){window.print()},300)</script></body></html>`);
    w.document.close();
  };

  return (
    <div className={cn("overflow-hidden rounded-2xl border border-border bg-card shadow-card", className)}>
      <div className={cn("grid gap-6 p-5 sm:p-6", !compact && "md:grid-cols-[minmax(0,1fr)_auto]")}>
        <div className="min-w-0">
          <div className="flex items-center justify-between gap-3">
            <p className="text-[13px] font-semibold text-muted-foreground">{label}</p>
            {onRotate && (
              <button type="button" onClick={onRotate} className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground">
                <RefreshCw className="size-3.5" aria-hidden /> New code
              </button>
            )}
          </div>
          <button type="button" onClick={() => void flash("code")} className="group mt-3 flex gap-1.5 sm:gap-2" aria-label={`Copy code ${code}`}>
            {code.split("").map((ch, i) => (
              <span
                key={i}
                className="flex h-12 w-9 items-center justify-center rounded-lg border border-border-strong bg-background text-[22px] font-bold tnum text-foreground shadow-[inset_0_-2px_0_oklch(0.2_0.03_270/0.05)] transition-[transform,border-color] duration-200 group-hover:border-primary/40 sm:h-14 sm:w-11 sm:text-[26px]"
                style={{ transitionDelay: `${i * 18}ms` }}
              >
                {ch}
              </span>
            ))}
          </button>
          <p className="mt-3 text-[13px] text-muted-foreground">{hint}{expires ? ` ${expires}` : ""}</p>

          <div className="mt-4 flex min-w-0 items-center gap-2 rounded-lg border border-border bg-background px-3 py-2">
            <Link2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
            <span className="min-w-0 flex-1 truncate text-[13px] text-secondary-foreground" title={link}>
              {link}
            </span>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <ActionButton onClick={() => void flash("code")} icon={copied === "code" ? Check : Copy} primary>
              {copied === "code" ? "Copied" : "Copy code"}
            </ActionButton>
            <ActionButton onClick={() => void flash("link")} icon={copied === "link" ? Check : Link2}>
              {copied === "link" ? "Copied" : "Copy link"}
            </ActionButton>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-[#25D366]/40 bg-[#25D366]/10 px-3.5 text-sm font-semibold text-[#128C4A] transition-colors hover:bg-[#25D366]/20 dark:text-[#4ade80]"
            >
              <MessageCircle className="size-4" aria-hidden /> WhatsApp
            </a>
            {!compact && (
              <ActionButton onClick={printPoster} icon={Printer}>
                Print poster
              </ActionButton>
            )}
          </div>
        </div>

        {!compact && (
          <div className="flex flex-col items-center justify-center gap-2 md:border-l md:border-border md:pl-6">
            <div ref={qrRef} className="rounded-2xl bg-white p-3 shadow-card ring-1 ring-border">
              <QRCodeSVG value={link} size={148} level="M" fgColor="#141826" bgColor="#ffffff" aria-label={`QR code for ${link}`} />
            </div>
            <p className="text-xs font-medium text-muted-foreground">Scan to join</p>
          </div>
        )}
      </div>
    </div>
  );
}

function ActionButton({ onClick, icon: Icon, children, primary }: { onClick: () => void; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode; primary?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-semibold transition-[background-color,filter,transform] duration-150 active:scale-[0.97]",
        primary ? "bg-primary text-primary-foreground shadow-[inset_0_1px_0_oklch(1_0_0/0.16)] hover:brightness-110" : "border border-border-strong bg-card text-foreground hover:bg-muted",
      )}
    >
      <Icon className="size-4" aria-hidden />
      {children}
    </button>
  );
}
