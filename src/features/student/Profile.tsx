import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import { useDb, useStudentForUser } from "@/lib/store";
import { fmtDateYear } from "@/lib/format";
import type { Habits } from "@/lib/types";
import { Button, Card, CardBody, CardHeader, Field, Input, Kv, PageHeader, Select, Textarea } from "@/components/ui";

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

  const { register, handleSubmit, formState, reset } = useForm<In, unknown, Out>({ resolver: zodResolver(Schema), defaultValues: defaults() });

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
  });

  return (
    <form onSubmit={save} className="flex flex-col gap-5" noValidate>
      <PageHeader
        title="My profile"
        description="Keep your phone numbers current. Your warden uses them for approvals and emergencies."
        action={
          <Button type="submit" loading={formState.isSubmitting} disabled={!formState.isDirty}>
            Save changes
          </Button>
        }
      />

      <Card>
        <CardHeader title="Account" description="To change these, contact the hostel office." />
        <CardBody className="grid gap-x-6 sm:grid-cols-2">
          <Kv k="Name" v={student.name} />
          <Kv k="Roll number" v={student.roll} />
          <Kv k="Gender" v={student.gender === "F" ? "Female" : "Male"} />
          <Kv k="Date of birth" v={student.dob ? fmtDateYear(new Date(`${student.dob}T00:00:00`).getTime()) : "Not set"} />
          <Kv k="Email" v={<span className="break-all">{email ?? ""}</span>} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Contact and course" />
        <CardBody className="grid gap-4 sm:grid-cols-2">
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
        <CardHeader title="Parent or guardian" description="They get the link to approve your leave." />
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
        <CardHeader title="Living habits" description="Used for roommate match scores. Other students see these without your name." />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Sleep" htmlFor="pf-sleep">
            <Select id="pf-sleep" {...register("sleep")}>
              <option value="early">Early, before 11 pm</option>
              <option value="normal">Around midnight</option>
              <option value="late">Late, after 1 am</option>
            </Select>
          </Field>
          <Field label="Tidiness" htmlFor="pf-tidy">
            <Select id="pf-tidy" {...register("tidiness")}>
              <option value={1}>1 · Relaxed</option>
              <option value={2}>2</option>
              <option value={3}>3 · Fairly tidy</option>
              <option value={4}>4</option>
              <option value={5}>5 · Very tidy</option>
            </Select>
          </Field>
          <Field label="Studying" htmlFor="pf-study">
            <Select id="pf-study" {...register("study")}>
              <option value="silent">In silence</option>
              <option value="music">With music</option>
              <option value="group">In groups</option>
            </Select>
          </Field>
          <Field label="Friends over" htmlFor="pf-guests">
            <Select id="pf-guests" {...register("guests")}>
              <option value="rarely">Rarely</option>
              <option value="sometimes">Sometimes</option>
              <option value="often">Often</option>
            </Select>
          </Field>
          <Field label="Food" htmlFor="pf-diet">
            <Select id="pf-diet" {...register("diet")}>
              <option value="veg">Vegetarian</option>
              <option value="egg">Eggetarian</option>
              <option value="nonveg">Non-vegetarian</option>
            </Select>
          </Field>
          <Field label="Anything roommates should know (optional)" htmlFor="pf-note" className="sm:col-span-2" error={e.note?.message}>
            <Textarea id="pf-note" maxLength={120} className="min-h-16" placeholder="Light sleeper, early gym, I play guitar…" {...register("note")} />
          </Field>
        </CardBody>
      </Card>

      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={formState.isSubmitting} disabled={!formState.isDirty}>
          Save changes
        </Button>
      </div>
    </form>
  );
}
