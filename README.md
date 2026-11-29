# Semester planner

Weekly study planner for university students. Built for the Data Science MSc at Polito, works for any program.

```sh
npm install
npm run dev      # http://localhost:5173 (also on your Wi-Fi address, for your phone)
```

## What's inside

- **Week planner**: your timetable plus study blocks. Drag on empty space to plan a block, drag a block to move it, drag its bottom edge to resize it. Click a class to keep it, skip it this week (adds a catch-up to-do), or skip it every week.
- **Course pages**: to-dos, projects with steps, notes with Markdown and LaTeX formulas (`$…$`, `$$…$$`), timetable and lab group, topics with review reminders, links.
- **Focus timer**: pomodoro with adjustable focus/break lengths. Finished sessions count toward statistics.
- **Weekly review** and **Statistics** pages.
- **Onboarding**: program, then a screenshot of your weekly timetable that's turned into classes (free AI reader, with an in-browser fallback).
- **Sync**: a private 8-character code keeps your phone and laptop in step.
- **Exam period** page: upcoming exams, weak topics, and review blocks planned backwards from each exam.
- **Export to calendar**: a read-only calendar link that Google Calendar / Apple Calendar keep in step (needs Sync; its own token, can be replaced), or a one-off .ics file.
- **Exam sessions (appelli)** to choose from, and **grades**: weighted average by CFU, CFU earned, starting graduation score /110, with exams passed earlier.
- **Shared course lists**: when a student finishes setup, their course list (names, times, rooms; nothing personal) is offered to the next students of the same program and year, who tick the courses they take. A course reported as wrong by 2+ students (and at least half as many as take it) is hidden.
- **Privacy page** (`/privacy`): what leaves the browser, and buttons to delete synced data or withdraw a shared list.
- **Works offline** after the first visit (service worker), installable on the home screen.
- **Morning reminders**: a daily notification with today's classes, study blocks, deadlines and exams (needs Sync, Web Push and the daily cron in `vercel.json`; set `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `CRON_SECRET`).
- English and Italian, light and dark.

Data lives in the browser (localStorage). **Backup** in the sidebar downloads a copy.

## Reading timetable screenshots

Students drop, pick or paste (⌘V / Ctrl+V) a screenshot, then fix anything on the "Check your classes" step before saving.

1. **AI reader (free):** the browser shrinks the image to a ~300 KB JPEG and sends it to `api/parse-timetable.ts`, which asks Google Gemini (`gemini-2.5-flash`, free tier) for the classes as structured JSON: course, code, day, start/end, room, type. If Gemini is out of quota or down and `GROQ_API_KEY` is set, Groq's free Llama 4 Scout vision model is tried next. Limited to 15 reads per IP per hour when Upstash Redis is configured.
2. **In-browser fallback:** offline, rate-limited, no API key, or the AI found nothing → pixel analysis plus Tesseract OCR read it on the device (`src/lib/readTimetable.ts`). The check step says which reader was used.

| Variable | |
| --- | --- |
| `GEMINI_API_KEY` | Required for the AI reader. Free key, no billing: https://aistudio.google.com/apikey |
| `GROQ_API_KEY` | Optional fallback. Free key: https://console.groq.com/keys |
| `GEMINI_MODEL`, `GROQ_MODEL` | Optional model overrides |

Local: copy `.env.example` to `.env.local`. Vercel: `vercel env add GEMINI_API_KEY`.

Privacy: with a key set, screenshots go to Google (and Groq on fallback). On Gemini's free tier Google may use inputs to improve its products. Without keys nothing leaves the browser.

## Sync

- **At home, no setup:** open Sync on the laptop, create a code, scan the QR code with your phone (same Wi-Fi). The dev server stores synced data in `.data/sync/`.
- **Anywhere:** deploy to Vercel and add Upstash Redis from the Vercel Marketplace. `api/_lib/store.ts` uses it automatically when `KV_REST_API_URL` / `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`) are set.

```sh
npm i -g vercel && vercel login
vercel link
vercel integration add upstash      # Upstash Redis for sync
vercel deploy --prod
```

## Code map

- `src/store.ts`: all planner data and actions
- `src/pages/`: Planner, CoursePage, Review, Stats, Welcome (onboarding)
- `src/lib/`: focus timer, sync client, i18n, stats
- `api/sync.ts`: the sync Vercel Function, also run by the dev server via `vite.config.ts`
- `api/parse-timetable.ts`: AI timetable reader (Gemini, Groq fallback)
- `api/templates.ts`: shared course lists per program and year (share, report, withdraw)
- `api/calendar.ts`: calendar subscription feed; `api/_lib/ics.ts` builds the .ics for both the feed and the download
- `api/push.ts`, `api/cron-reminders.ts`: morning reminder subscriptions and the daily send
- `public/sw.js`: offline cache and notifications
- `src/data/seed.ts`: the Polito Data Science 2026/27 template timetable
