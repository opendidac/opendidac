/**
 * Copyright 2022-2024 HEIG-VD
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { EvaluationPhase, QuestionSource } from '@prisma/client'

vi.mock('@/core/question/copy', () => ({
  copyQuestion: vi.fn(async (_db, questionId) => ({
    id: `copy-of-${questionId}`,
  })),
}))

import { copyQuestion } from '@/core/question/copy'
import {
  applyPhaseTransition,
  computeDurationDeltaMs,
  copyQuestionsForEvaluation,
} from './phaseTransition'

const fakeDb = (links: unknown[] = []) =>
  ({
    evaluation: { update: vi.fn(async ({ data }) => data) },
    evaluationToQuestion: {
      findMany: vi.fn(async () => links),
      deleteMany: vi.fn(async () => ({ count: links.length })),
      create: vi.fn(async () => ({})),
    },
    question: { updateMany: vi.fn(async () => ({ count: 0 })) },
  }) as any

const target = (phase: EvaluationPhase, duration = { hours: 1, mins: 30 }) => ({
  id: 'team-1',
  phase,
  durationActive: true,
  durationHours: duration.hours,
  durationMins: duration.mins,
})

const NOW = new Date('2026-12-10T08:00:00Z')

beforeEach(() => {
  vi.mocked(copyQuestion).mockClear()
})

describe('computeDurationDeltaMs', () => {
  it('counts hours and minutes only when the duration is active', () => {
    expect(computeDurationDeltaMs(true, 1, 30)).toBe(90 * 60 * 1000)
    expect(computeDurationDeltaMs(false, 1, 30)).toBe(0)
    expect(computeDurationDeltaMs(true, null, null)).toBe(0)
  })
})

describe('copyQuestionsForEvaluation', () => {
  it('replaces each question with a copy owned by the evaluation', async () => {
    const db = fakeDb([
      { questionId: 'q1', points: 4, gradingPoints: 4, order: 0, title: 'A' },
    ])
    await copyQuestionsForEvaluation(db, 'team-1')

    expect(copyQuestion).toHaveBeenCalledWith(db, 'q1', {
      source: QuestionSource.EVAL,
      prefix: '',
    })
    expect(db.evaluationToQuestion.deleteMany).toHaveBeenCalledWith({
      where: { evaluationId: 'team-1' },
    })
    expect(db.evaluationToQuestion.create).toHaveBeenCalledWith({
      data: {
        points: 4,
        gradingPoints: 4,
        order: 0,
        title: 'A',
        evaluation: { connect: { id: 'team-1' } },
        question: { connect: { id: 'copy-of-q1' } },
      },
    })
  })
})

describe('applyPhaseTransition', () => {
  it('copies the questions when the registration opens', async () => {
    const db = fakeDb([
      { questionId: 'q1', points: 4, gradingPoints: 4, order: 0, title: null },
    ])
    await applyPhaseTransition(
      db,
      target(EvaluationPhase.COMPOSITION),
      EvaluationPhase.REGISTRATION,
      NOW,
    )

    expect(copyQuestion).toHaveBeenCalledTimes(1)
    expect(db.evaluation.update).toHaveBeenCalledWith({
      where: { id: 'team-1' },
      data: { phase: EvaluationPhase.REGISTRATION },
    })
  })

  it('starts at the given instant and ends after the duration', async () => {
    const db = fakeDb()
    await applyPhaseTransition(
      db,
      target(EvaluationPhase.REGISTRATION),
      EvaluationPhase.IN_PROGRESS,
      NOW,
    )

    expect(db.evaluation.update).toHaveBeenCalledWith({
      where: { id: 'team-1' },
      data: {
        phase: EvaluationPhase.IN_PROGRESS,
        startAt: NOW,
        endAt: new Date('2026-12-10T09:30:00Z'),
      },
    })
    expect(copyQuestion).not.toHaveBeenCalled()
  })

  it('marks the bank questions behind the copies as used', async () => {
    const db = fakeDb([
      { question: { sourceQuestionId: 'bank-1' } },
      { question: { sourceQuestionId: null } },
    ])
    await applyPhaseTransition(
      db,
      target(EvaluationPhase.REGISTRATION),
      EvaluationPhase.IN_PROGRESS,
      NOW,
    )

    expect(db.question.updateMany).toHaveBeenCalledWith({
      where: { id: { in: ['bank-1'] } },
      data: { usageStatus: 'USED', lastUsed: NOW },
    })
  })

  it('ends at the given instant when grading starts', async () => {
    const db = fakeDb()
    await applyPhaseTransition(
      db,
      target(EvaluationPhase.IN_PROGRESS),
      EvaluationPhase.GRADING,
      NOW,
    )

    expect(db.evaluation.update).toHaveBeenCalledWith({
      where: { id: 'team-1' },
      data: { phase: EvaluationPhase.GRADING, endAt: NOW },
    })
  })
})
