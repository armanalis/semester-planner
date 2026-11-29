import { parseISO } from 'date-fns'
import { CalendarCheck, GraduationCap, Plus, Trash2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { StatTile } from '../components/charts'
import { Label, Section } from '../components/ui'
import { averages, cfu, GRADES, results } from '../lib/grades'
import { planReview, upcomingExams, weakTopics, type ProposedBlock } from '../lib/examPlan'
import { hueVars, swatch } from '../lib/hues'
import { useT } from '../lib/i18n'
import { daysUntil, dayIndex, isoDay, range, weekKey } from '../lib/time'
import { usePlanner } from '../store'

/** Exam period: what's coming, which topics are still weak, and review blocks planned backwards from each exam. */
export default function Exams() {
  const T = useT()
  const { t, fmt } = T
  const data = usePlanner()
  const addBlock = usePlanner((s) => s.addBlock)
  const exams = useMemo(() => upcomingExams(data.courses), [data.courses])
  const noDate = data.courses.filter((c) => !c.examDate && !c.grade)
  const [plan, setPlan] = useState<ProposedBlock[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [added, setAdded] = useState(0)
  const course = (id: string) => data.courses.find((c) => c.id === id)

  const makePlan = () => {
    const p = planReview(data, exams.map((c) => c.id), (k, v) => t(k, v))
    setPlan(p)
    setPicked(new Set(p.map((x) => x.key)))
    setAdded(0)
  }
  const addPlan = () => {
    const chosen = (plan ?? []).filter((x) => picked.has(x.key))
    for (const x of chosen)
      addBlock({ courseId: x.courseId, title: x.title, day: dayIndex(x.date), start: x.start, end: x.end, repeat: 'once', week: weekKey(x.date) })
    setAdded(chosen.length)
    setPlan(null)
  }

  return (
    <div className="mx-auto max-w-4xl px-4 pt-8 pb-20 sm:px-8">
      <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
        <GraduationCap size={28} /> {t('examsTitle')}
      </h1>
      <p className="mt-2 text-ink-soft">{t('examsIntro')}</p>

      <div className="mt-8 space-y-10">
        <Section title={t('upcomingExams')}>
          {exams.length === 0 && <p className="text-sm text-ink-soft">{t('noExamsYet')}</p>}
          <ul className="space-y-3">
            {exams.map((c) => {
              const left = daysUntil(c.examDate)
              const topics = data.topics.filter((x) => x.courseId === c.id)
              const weak = weakTopics(data.topics, c.id)
              return (
                <li key={c.id} style={hueVars(c.hue)} className="rounded-xl border border-rule px-4 py-3">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <Link to={`/course/${c.id}`} className="flex items-center gap-2 font-semibold hover:underline">
                      <span className="course-block size-2.5 rounded-full" aria-hidden /> {c.name}
                    </Link>
                    <span className={left <= 7 ? 'font-semibold text-danger' : 'text-ink-soft'}>
                      {fmt(parseISO(c.examDate), 'EEEE d MMMM')} · {left === 0 ? t('dueToday') : left === 1 ? t('dueTomorrow') : t('inDaysShort', { n: left })}
                    </span>
                  </div>
                  <p className="mt-1 text-sm text-ink-soft">
                    {topics.length === 0
                      ? t('examNoTopics')
                      : t('examTopics', { confident: topics.length - weak.length, total: topics.length })}
                    {weak.length > 0 && `: ${weak.slice(0, 4).map((x) => x.title).join(', ')}${weak.length > 4 ? '…' : ''}`}
                  </p>
                </li>
              )
            })}
          </ul>
          {noDate.length > 0 && (
            <p className="mt-3 text-sm text-ink-soft">
              {t('examMissingDate')}{' '}
              {noDate.map((c, i) => (
                <span key={c.id}>
                  {i > 0 && ', '}
                  <Link to={`/course/${c.id}?edit=1`} className="font-semibold text-pen hover:underline">
                    {c.short}
                  </Link>
                </span>
              ))}
            </p>
          )}
        </Section>

        {exams.length > 0 && (
          <Section title={t('reviewPlanTitle')}>
            <p className="text-sm text-ink-soft">{t('reviewPlanIntro')}</p>
            {added > 0 && <p className="mt-3 text-sm font-semibold text-pen">{t('reviewPlanAdded', { n: added })}</p>}
            {!plan && (
              <button className="btn btn-primary mt-4" onClick={makePlan}>
                <CalendarCheck size={16} /> {t('reviewPlanMake')}
              </button>
            )}
            {plan && plan.length === 0 && <p className="mt-3 text-sm text-ink-soft">{t('reviewPlanEmpty')}</p>}
            {plan && plan.length > 0 && (
              <>
                <ul className="mt-4 space-y-1">
                  {plan.map((x) => {
                    const c = course(x.courseId)
                    return (
                      <li key={x.key}>
                        <label className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5 hover:bg-rule/40">
                          <input
                            type="checkbox"
                            className="size-4 accent-[var(--color-primary)]"
                            checked={picked.has(x.key)}
                            onChange={() =>
                              setPicked((p) => {
                                const n = new Set(p)
                                if (n.has(x.key)) n.delete(x.key)
                                else n.add(x.key)
                                return n
                              })
                            }
                          />
                          <span className="w-36 shrink-0 text-sm text-ink-soft">
                            {fmt(x.date, 'EEE d MMM')} {range(x.start, x.end)}
                          </span>
                          <span className="size-2.5 shrink-0 rounded-full" style={{ background: c ? swatch(c.hue) : undefined }} aria-hidden />
                          <span className="min-w-0 flex-1 truncate text-sm">{x.title}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button className="btn btn-primary" onClick={addPlan} disabled={picked.size === 0}>
                    {t('reviewPlanAdd', { n: picked.size })}
                  </button>
                  <button className="btn btn-quiet" onClick={() => setPlan(null)}>
                    {t('cancel')}
                  </button>
                </div>
              </>
            )}
          </Section>
        )}

        <Appelli />
        <Grades />
      </div>
    </div>
  )
}

/** Exam sessions (appelli): note every date you could take, then pick the one you'll go to. */
function Appelli() {
  const { t, fmt } = useT()
  const courses = usePlanner((s) => s.courses).filter((c) => !c.grade)
  const updateCourse = usePlanner((s) => s.updateCourse)
  const [adding, setAdding] = useState<Record<string, string>>({})
  if (!courses.length) return null
  const datesOf = (c: (typeof courses)[number]) => [...new Set([...(c.examDates ?? []), ...(c.examDate ? [c.examDate] : [])])].sort()
  const today = isoDay(new Date())

  return (
    <Section title={t('appelliTitle')}>
      <p className="text-sm text-ink-soft">{t('appelliIntro')}</p>
      <ul className="mt-4 space-y-3">
        {courses.map((c) => {
          const dates = datesOf(c)
          return (
            <li key={c.id} style={hueVars(c.hue)} className="flex flex-wrap items-center gap-2">
              <span className="w-28 shrink-0 truncate font-semibold" title={c.name}>
                <span className="course-block mr-2 inline-block size-2.5 rounded-full" aria-hidden />
                {c.short}
              </span>
              {dates.map((d) => (
                <span
                  key={d}
                  className={
                    d === c.examDate
                      ? 'inline-flex items-center rounded-lg bg-primary text-sm text-on-primary'
                      : 'inline-flex items-center rounded-lg border border-rule-strong text-sm' + (d < today ? ' opacity-50' : '')
                  }
                >
                  <button className="px-2.5 py-1" onClick={() => updateCourse(c.id, { examDate: d === c.examDate ? '' : d, examDates: dates })} title={t('appelloPick')}>
                    {fmt(parseISO(d), 'd MMM')}
                  </button>
                  <button
                    className="pr-1.5 opacity-70 hover:opacity-100"
                    aria-label={t('delete')}
                    onClick={() => updateCourse(c.id, { examDates: dates.filter((x) => x !== d), examDate: c.examDate === d ? '' : c.examDate })}
                  >
                    <X size={13} />
                  </button>
                </span>
              ))}
              <form
                className="flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault()
                  const d = adding[c.id]
                  if (!d) return
                  updateCourse(c.id, { examDates: [...new Set([...dates, d])].sort(), examDate: c.examDate || d })
                  setAdding((a) => ({ ...a, [c.id]: '' }))
                }}
              >
                <input type="date" className="field w-40 py-1 text-sm" value={adding[c.id] ?? ''} onChange={(e) => setAdding((a) => ({ ...a, [c.id]: e.target.value }))} aria-label={t('appelloAdd')} />
                <button className="btn btn-quiet p-1.5" aria-label={t('appelloAdd')} title={t('appelloAdd')}>
                  <Plus size={16} />
                </button>
              </form>
            </li>
          )
        })}
      </ul>
    </Section>
  )
}

/** Grades: this semester's courses and exams passed earlier, with the Italian averages. */
function Grades() {
  const { t } = useT()
  const courses = usePlanner((s) => s.courses)
  const past = usePlanner((s) => s.pastExams)
  const { updateCourse, addPastExam, removePastExam } = usePlanner.getState()
  const avg = averages(results(courses, past))
  const [form, setForm] = useState({ name: '', credits: '6', grade: '' })
  const fmtN = (n: number) => (n ? n.toFixed(2).replace(/\.?0+$/, '') : '–')
  const gradeValue = (g?: number, lode?: boolean) => (g ? (lode ? '30L' : String(g)) : '')
  const parseGrade = (v: string) => (v ? { grade: v === '30L' ? 30 : Number(v), lode: v === '30L' } : { grade: undefined, lode: false })
  const options = (
    <>
      <option value="">{t('gradeNone')}</option>
      {GRADES.map((g) => (
        <option key={g} value={g}>
          {g}
        </option>
      ))}
      <option value="30L">30 e lode</option>
    </>
  )

  return (
    <Section title={t('gradesTitle')}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t('gradeWeighted')} value={fmtN(avg.weighted)} />
        <StatTile label={t('gradePlain')} value={fmtN(avg.plain)} />
        <StatTile label={t('gradeCredits')} value={String(avg.credits)} />
        <StatTile label={t('gradeBase')} value={fmtN(avg.base)} />
      </div>
      <p className="mt-2 text-xs text-ink-faint">{t('gradeNote')}</p>

      <h3 className="mt-6 mb-2 font-semibold">{t('gradesThisSemester')}</h3>
      <ul className="space-y-2">
        {courses.map((c) => (
          <li key={c.id} style={hueVars(c.hue)} className="grid grid-cols-[minmax(0,1fr)_5rem_7rem] items-center gap-2">
            <span className="truncate text-sm">
              <span className="course-block mr-2 inline-block size-2.5 rounded-full" aria-hidden />
              {c.name}
            </span>
            <input
              className="field py-1 text-sm"
              inputMode="numeric"
              value={c.credits}
              placeholder="CFU"
              aria-label={t('creditsCfu')}
              onChange={(e) => updateCourse(c.id, { credits: e.target.value.replace(/[^\d.,]/g, '') })}
            />
            <select
              className="field py-1 text-sm"
              value={gradeValue(c.grade, c.lode)}
              aria-label={t('gradeLabel')}
              onChange={(e) => updateCourse(c.id, parseGrade(e.target.value))}
            >
              {options}
            </select>
          </li>
        ))}
      </ul>
      {courses.some((c) => c.grade && !cfu(c)) && <p className="mt-2 text-sm text-danger">{t('gradeNeedsCfu')}</p>}

      <h3 className="mt-6 mb-2 font-semibold">{t('gradesPast')}</h3>
      <ul className="space-y-1.5">
        {past.map((x) => (
          <li key={x.id} className="flex items-center gap-3 text-sm">
            <span className="min-w-0 flex-1 truncate">{x.name}</span>
            <span className="text-ink-soft">{x.credits} CFU</span>
            <span className="w-16 font-semibold">{x.lode ? '30L' : x.grade}</span>
            <button className="btn btn-danger p-1" onClick={() => removePastExam(x.id)} aria-label={t('removeNamed', { name: x.name })}>
              <Trash2 size={14} />
            </button>
          </li>
        ))}
      </ul>
      <form
        className="mt-3 grid grid-cols-[minmax(0,1fr)_5rem_7rem_auto] items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          const credits = Number(form.credits.replace(',', '.'))
          const g = parseGrade(form.grade)
          if (!form.name.trim() || !(credits > 0) || !g.grade) return
          addPastExam({ name: form.name.trim(), credits, grade: g.grade, lode: g.lode })
          setForm({ name: '', credits: form.credits, grade: '' })
        }}
      >
        <div>
          <Label htmlFor="past-name">{t('courseName')}</Label>
          <input id="past-name" className="field py-1 text-sm" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="past-cfu">CFU</Label>
          <input id="past-cfu" className="field py-1 text-sm" inputMode="numeric" value={form.credits} onChange={(e) => setForm({ ...form, credits: e.target.value })} />
        </div>
        <div>
          <Label htmlFor="past-grade">{t('gradeLabel')}</Label>
          <select id="past-grade" className="field py-1 text-sm" value={form.grade} onChange={(e) => setForm({ ...form, grade: e.target.value })}>
            {options}
          </select>
        </div>
        <button className="btn btn-outline py-1.5">
          <Plus size={15} /> {t('add')}
        </button>
      </form>
    </Section>
  )
}
