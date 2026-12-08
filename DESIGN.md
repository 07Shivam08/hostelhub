# Design decisions: HostelHub

Users & use: students daily on phones (status, pay, leave, pass); wardens many times a day on phones (approvals, complaints, gate); manager daily on desktop (numbers, money, setup).
Focal point per page: Student home → bill + anything waiting on me · Find a room → the floor map · Warden Today → morning brief and decisions · Manager Overview → occupancy, collections, open complaints.
Direction: calm, exact, register-ink. A tool people trust with money and safety.

Font: Mukta (one family for everything; Latin + Devanagari so the Hindi version uses the same shapes). Self-hosted via @fontsource. Weights 400/500/600 only.
Scale: 12 meta · 13 labels · 14–15 body · 16 card titles · 20 page title · 28–36 one lead number.
Colour: neutrals tinted toward ink blue (hue 265). Accent = ink blue, used for primary action, current nav item, focus ring, links. AI = teal, used only for things AI wrote. Status: success / warning / danger, always with an icon or text.
Depth: borders first. Shadows only on floating layers (dialogs, menus, sheets).
Spacing: 4px base; card padding 16; rows 40–44.
Radius: 4 / 6 / 8, 12 for dialogs.
Motion: dialogs, sheets and toasts only; buttons scale to 0.97 on press. No load animations.

User rules (corrections, with their words and why):
- "Fonts are similar, not similar, constant." One font family across the whole product. Never add a second display or body face.
- "Make the UI UX easy to use, very attractive." Daily tasks in three taps or fewer; every request shows status, owner and next deadline.
- Diagrams: "no overlapping … with words or even with the direction of arrow, proper alignment." Applies to any diagram or flow we draw.
- AI must "literally help, not just for the AI": every AI feature removes a real chore and has a non-AI fallback.
