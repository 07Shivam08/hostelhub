import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useDb, useStudentForUser } from "@/lib/store";
import { fmtDateYear } from "@/lib/format";
import type { Habits } from "@/lib/types";
import { GraduationCap, HeartHandshake, Home, Mail, Phone, Save, Users } from "lucide-react";
import { Button, Card, CardBody, CardHeader, Field, Input, PageHeader, Select, Textarea } from "@/components/ui";
import { Row, Segments } from "@/features/onboarding/Shell";
import { initials } from "@/lib/format";
import { IconChip } from "./kit";

const Schema = z.object({
  phone: z.string().regex(/^\d{10}$/, "Enter your 10-digit mobile number."),
  course: z.string().trim().min(1, "Enter your course.").max(60),
  year: z.coerce.number().int().min(1).max(4),
  parentName: z.string().trim().min(2, "Enter a parent or guardian's name.").max(80),
  parentPhone: z.string().regex(/^\d{10}$/, "Enter their 10-digit mobile number."),
  sleep: z.enum(["early", "normal", "late"]),
  tidiness: z.coerce.number().int().min(1).max(5),
  study: z.enum(["silent", "music", "group"]),
  guests: z.enum(["rarely", "sometimes", "often"]),
  diet: z.enum(["veg", "nonveg", "egg"]),
  note: z.string().max(120).optional(),
});
type In = z.input<typeof Schema>;
type Out = z.output<typeof Schema>;

export function StudentProfile() {
  const student = useStudentForUser();
  const email = useAuth((s) => s.account?.email);
  const updateProfile = useDb((s) => s.updateProfile);

  const defaults = (): In | undefined =>
    student && {
      phone: student.phone,
      course: student.course,
      year: student.year,
      parentName: student.parentName,
      parentPhone: student.parentPhone,
      sleep: student.habits.sleep,
      tidiness: student.habits.tidiness,
      study: student.habits.study,
      guests: student.habits.guests,
      diet: student.habits.diet,
      note: student.habits.note ?? "",
    };

  const { register, handleSubmit, formState, reset, watch, setValue } = useForm<In, unknown, Out>({ resolver: zodResolver(Schema), defaultValues: defaults() });
  const v = watch();
  // Shown once the person edits something; cleared on save or discard.
  const [dirty, setDirty] = useState(false);
  const pick = <K extends "sleep" | "tidiness" | "study" | "guests" | "diet">(k: K) => (x: In[K]) => {
    setValue(k, x as never, { shouldDirty: true });
    setDirty(true);
  };

  // Load values once the student record arrives; don't overwrite edits in progress.
  useEffect(() => {
    if (student && !formState.isDirty) reset(defaults());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [student?.id]);

  if (!student) return null;
  const e = formState.errors;

  const save = handleSubmit((v) => {
    const habits: Habits = { sleep: v.sleep, tidiness: v.tidiness as Habits["tidiness"], study: v.study, guests: v.guests, diet: v.diet, note: v.note?.trim() || undefined };
    const r = updateProfile(student.id, {
      phone: v.phone,
      course: v.course,
      year: v.year as 1 | 2 | 3 | 4,
      parentName: v.parentName,
      parentPhone: v.parentPhone,
      habits,
    });
    if (!r.ok) return void toast.error(r.error);
    toast.success("Profile saved");
    reset(v);
    setDirty(false);
  });

  return (
    <form onSubmit={save} onChange={() => setDirty(true)} className="pb-20" noValidate>
      <div className="page-enter flex flex-col gap-5">
      <PageHeader title="My profile" description="Keep your phone numbers current. Your warden uses them for approvals and emergencies." />

      <Card className="overflow-hidden">
        <div className="h-20 bg-gradient-to-r from-primary via-[oklch(0.5_0.18_285)] to-[oklch(0.55_0.16_305)] dark:from-[oklch(0.34_0.12_270)] dark:via-[oklch(0.3_0.11_282)] dark:to-[oklch(0.3_0.1_300)]" aria-hidden />
        <div className="flex flex-wrap items-end gap-4 px-5 pb-5">
          <span className="-mt-9 flex size-[72px] shrink-0 items-center justify-center rounded-2xl bg-card text-2xl font-bold text-primary shadow-lift ring-4 ring-card" aria-hidden>
            {initials(student.name)}
          </span>
          <div className="min-w-0 flex-1 pt-2">
            <p className="text-xl font-semibold tracking-[-0.01em]">{student.name}</p>
            <p className="text-[13px] text-muted-foreground">
              {student.roll} · {student.course} · year {student.year}
            </p>
          </div>
        </div>
        <dl className="grid border-t border-border sm:grid-cols-3">
          <Info icon={Mail} label="Email" value={email ?? ""} />
          <Info icon={Users} label="Gender" value={student.gender === "F" ? "Female" : "Male"} />
          <Info icon={GraduationCap} label="Date of birth" value={student.dob ? fmtDateYear(new Date(`${student.dob}T00:00:00`).getTime()) : "Not set"} />
        </dl>
        <p className="border-t border-border px-5 py-2.5 text-xs text-muted-foreground">Name, roll number, gender and date of birth can only be changed by the hostel office.</p>
      </Card>

      <Card>
        <CardHeader title="Contact and course" action={<IconChip icon={Phone} tone="primary" size="sm" />} />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label="Your mobile number" htmlFor="pf-phone" error={e.phone?.message}>
            <Input id="pf-phone" inputMode="numeric" maxLength={10} {...register("phone")} />
          </Field>
          <Field label="Course" htmlFor="pf-course" error={e.course?.message}>
            <Input id="pf-course" {...register("course")} />
          </Field>
          <Field label="Year" htmlFor="pf-year">
            <Select id="pf-year" {...register("year")}>
              {[1, 2, 3, 4].map((y) => (
                <option key={y} value={y}>
                  Year {y}
                </option>
              ))}
            </Select>
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Parent or guardian" description="They get the link to approve your leave." action={<IconChip icon={HeartHandshake} tone="good" size="sm" />} />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Name" htmlFor="pf-pname" error={e.parentName?.message}>
            <Input id="pf-pname" {...register("parentName")} />
          </Field>
          <Field label="Mobile number" htmlFor="pf-pphone" error={e.parentPhone?.message}>
            <Input id="pf-pphone" inputMode="numeric" maxLength={10} {...register("parentPhone")} />
          </Field>
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Living habits" description="Used for roommate match scores. Other students see these without your name." action={<IconChip icon={Home} tone="ai" size="sm" />} />
        <CardBody>
          <Row label="Sleep" hint="When you usually sleep">
            <Segments label="Sleep" value={v.sleep} onChange={pick("sleep")} options={[{ value: "early", label: "Early", sub: "Before 11 pm" }, { value: "normal", label: "Midnight", sub: "Around 12" }, { value: "late", label: "Late", sub: "After 1 am" }]} />
          </Row>
          <Row label="Tidiness" hint="1 is relaxed, 5 is very tidy">
            <Segments label="Tidiness" value={Number(v.tidiness)} onChange={(x) => { setValue("tidiness", x, { shouldDirty: true }); setDirty(true); }} options={[1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) }))} />
          </Row>
          <Row label="Studying">
            <Segments label="Studying" value={v.study} onChange={pick("study")} options={[{ value: "silent", label: "In silence" }, { value: "music", label: "With music" }, { value: "group", label: "In groups" }]} />
          </Row>
          <Row label="Friends over">
            <Segments label="Friends over" value={v.guests} onChange={pick("guests")} options={[{ value: "rarely", label: "Rarely" }, { value: "sometimes", label: "Sometimes" }, { value: "often", label: "Often" }]} />
          </Row>
          <Row label="Food">
            <Segments label="Food" value={v.diet} onChange={pick("diet")} options={[{ value: "veg", label: "Veg" }, { value: "egg", label: "Egg" }, { value: "nonveg", label: "Non-veg" }]} />
          </Row>
          <Row label="Anything else" hint="Optional" htmlFor="pf-note">
            <Textarea id="pf-note" maxLength={120} className="min-h-[72px]" placeholder="Light sleeper, early gym, I play guitar…" {...register("note")} />
            {e.note?.message && <p className="mt-1 text-xs text-danger">{e.note.message}</p>}
          </Row>
        </CardBody>
      </Card>

      </div>

      {/* Save bar appears only when something changed (outside the animated wrapper so it can hide) */}
      <div
        className={`fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-4 transition-[transform,opacity] duration-300 ease-[var(--ease-out)] lg:pl-60 ${dirty ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-6 opacity-0"}`}
        aria-hidden={!dirty}
      >
        <div className="flex w-full max-w-xl items-center justify-between gap-3 rounded-2xl border border-border bg-card/95 px-4 py-3 shadow-float backdrop-blur">
          <p className="text-sm font-medium">You have unsaved changes</p>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={() => {
                reset(defaults());
                setDirty(false);
              }}
              tabIndex={dirty ? 0 : -1}
            >
              Discard
            </Button>
            <Button type="submit" size="sm" loading={formState.isSubmitting} tabIndex={dirty ? 0 : -1}>
              <Save className="size-4" aria-hidden /> Save changes
            </Button>
          </div>
        </div>
      </div>
    </form>
  );
}

function Info({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 border-border px-5 py-3.5 sm:border-r sm:last:border-r-0">
      <Icon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <div className="min-w-0">
        <dt className="text-xs text-muted-foreground">{label}</dt>
        <dd className="truncate text-sm font-medium" title={value}>
          {value}
        </dd>
      </div>
    </div>
  );
}
