import type { Course, PastExam } from '../types'

/** One passed exam: grade out of 30, credits (CFU), with or without lode. */
export interface Result {
  credits: number
  grade: number
  lode: boolean
}

export const cfu = (c: Course) => {
  const n = Number(String(c.credits).replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Courses with a grade, plus exams entered by hand. */
export const results = (courses: Course[], past: PastExam[]): Result[] => [
  ...courses.filter((c) => c.grade).map((c) => ({ credits: cfu(c), grade: c.grade!, lode: !!c.lode })),
  ...past,
]

/**
 * Italian averages: weighted by CFU (what graduation uses), the plain average, credits earned,
 * and the starting graduation score out of 110 (weighted average × 110 / 30). Lode counts as 30.
 */
export function averages(list: Result[]) {
  const withCredits = list.filter((r) => r.credits > 0)
  const credits = withCredits.reduce((n, r) => n + r.credits, 0)
  const weighted = credits ? withCredits.reduce((n, r) => n + r.grade * r.credits, 0) / credits : 0
  const plain = list.length ? list.reduce((n, r) => n + r.grade, 0) / list.length : 0
  return { count: list.length, credits, weighted, plain, base: (weighted * 110) / 30, lodi: list.filter((r) => r.lode).length }
}

export const GRADES = Array.from({ length: 13 }, (_, i) => 18 + i)
