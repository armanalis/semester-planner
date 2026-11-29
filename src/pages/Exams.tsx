import { parseISO } from 'date-fns'
import { CalendarCheck, GraduationCap } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Section } from '../components/ui'
import { planReview, upcomingExams, weakTopics, type ProposedBlock } from '../lib/examPlan'
import { hueVars, swatch } from '../lib/hues'
import { useT } from '../lib/i18n'
import { daysUntil, dayIndex, range, weekKey } from '../lib/time'
import { usePlanner } from '../store'

/** Exam period: what's coming, which topics are still weak, and review blocks planned backwards from each exam. */
export default function Exams() {
  const T = useT()
  const { t, fmt } = T
  const data = usePlanner()
  const addBlock = usePlanner((s) => s.addBlock)
  const exams = useMemo(() => upcomingExams(data.courses), [data.courses])
  const noDate = data.courses.filter((c) => !c.examDate)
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
      </div>
    </div>
  )
}
