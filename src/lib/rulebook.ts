// The hostel rulebook. Shared by the AI server (as cached context) and by the offline fallback search.
import type { Settings } from "./types";

export interface RuleSection {
  id: string;
  title: string;
  text: string;
  keywords: string[];
}

const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN")}`;

export function rulebook(s: Settings): RuleSection[] {
  return [
    {
      id: "2.1",
      title: "Gate timings and curfew",
      text: "The main gate closes at 10:30 pm on weekdays and 11:30 pm on Saturdays. Students out past curfew need an approved outing or leave pass. Late entry without a pass is recorded and the warden is told.",
      keywords: ["curfew", "gate", "timing", "late", "night", "close", "closing", "10:30"],
    },
    {
      id: "2.2",
      title: "Leave and outing passes",
      text: `Apply in the Leave tab at least a few hours before you go. For students under 18, a parent must approve by SMS link. For adults, parent approval is ${s.parentConsentForAdults ? "also required" : "not required"}. If a parent doesn't reply within ${s.parentTimeoutHours} hours, the warden decides. Emergency leave skips the parent step; the parent is informed. Your QR pass works from your leaving time until your return time plus ${s.lateGraceMinutes} minutes.`,
      keywords: ["leave", "outing", "pass", "home", "parent", "approval", "emergency", "weekend", "go home", "qr"],
    },
    {
      id: "2.3",
      title: "Coming back late",
      text: `If you are not back ${s.lateGraceMinutes} minutes after your return time, the warden and your parent are alerted automatically. If you'll be late, ask for an extension in the Leave tab before your return time.`,
      keywords: ["late", "extension", "extend", "delay", "return", "overdue"],
    },
    {
      id: "3.1",
      title: "Visitors",
      text: `Visiting hours are ${s.visitingFrom} to ${s.visitingTo}. Register visitors in the Visitors tab; they receive an SMS code valid for 3 hours around the expected time. Visitors show a photo ID at the gate; only the ID type and last 4 digits are stored, and photos are deleted after 30 days. Walk-in visitors need your approval in the app. Visitors may not stay overnight.`,
      keywords: ["visitor", "guest", "visit", "parents visiting", "friend", "relative", "cousin", "overnight", "visiting hours"],
    },
    {
      id: "4.1",
      title: "Mess and rebates",
      text: `Mess charges are ${rupees(s.messMonthly)} a month. If you are away for at least ${s.rebateMinDays} days in a row on an approved leave, you get a rebate of ${rupees(Math.round(s.messMonthly / 30))} per day. The rebate is calculated from your actual gate scans (out and in) and appears as credit on your next bill. You don't need to apply separately.`,
      keywords: ["mess", "rebate", "food", "refund", "meal", "days away", "deduction", "menu"],
    },
    {
      id: "5.1",
      title: "Rent, bills and payments",
      text: `Bills are issued on the 1st and are due by the 5th. A late fee of ${rupees(s.lateFeePerDay)} per day applies to the unpaid amount. Pay by UPI or card in the Payments tab. If your bank debits money but the payment shows "Verifying", wait: HostelHub re-checks with the bank every 15 minutes, and failed payments are reversed within 5 working days. If you pay twice, the extra becomes credit, or you can ask for a refund.`,
      keywords: ["rent", "fee", "fees", "bill", "pay", "payment", "upi", "due", "late fee", "paid twice", "refund", "verifying", "debited"],
    },
    {
      id: "6.1",
      title: "Room booking, waitlist and swaps",
      text: `Book a specific bed in Find a room. The bed is held for you for ${s.holdMinutes} minutes while you confirm, then the warden approves. If nothing suitable is free, join the waitlist: when a matching bed frees up, it's offered to you automatically and you have ${s.offerHours} hours to accept. Students with medical needs are offered beds first. To change rooms, post a swap request; HostelHub finds 2-way and 3-way swaps where everyone gets what they asked for.`,
      keywords: ["room", "book", "booking", "bed", "change room", "swap", "shift", "waitlist", "roommate", "single", "double", "ac"],
    },
    {
      id: "7.1",
      title: "Complaints and repairs",
      text: "Report problems in the Complaints tab with a photo if you can. Safety issues (sparking, gas smell, flooding) get a response within 30 minutes and a fix within 24 hours. No water, no power or a broken lock: fixed within 48 hours. Comfort issues like fans or Wi-Fi: 5 days. You can see who is assigned and the deadline. If it isn't fixed, reopen it within 7 days. Complaints about staff or wardens go to the manager only.",
      keywords: ["complaint", "repair", "broken", "fix", "not working", "leak", "fan", "wifi", "plumber", "electrician", "maintenance", "reopen"],
    },
    {
      id: "8.1",
      title: "Conduct",
      text: "Alcohol, smoking and cooking appliances are not allowed in rooms. Quiet hours are 11 pm to 6 am. Damage to hostel property is charged to the room after an inspection.",
      keywords: ["alcohol", "smoking", "cooking", "kettle", "induction", "noise", "quiet", "damage", "party"],
    },
  ];
}

export function rulebookText(s: Settings) {
  return rulebook(s)
    .map((r) => `§${r.id} ${r.title}\n${r.text}`)
    .join("\n\n");
}
