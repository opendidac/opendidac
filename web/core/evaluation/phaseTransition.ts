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

import {
  EvaluationKind,
  EvaluationPhase,
  Prisma,
  QuestionSource,
  QuestionUsageStatus,
} from '@prisma/client'
import { copyQuestion } from '@/core/question/copy'

type Db = Prisma.TransactionClient

/**
 * Duration of an evaluation in milliseconds, 0 when it has none.
 */
export const computeDurationDeltaMs = (
  durationActive: boolean | null,
  durationHours: number | null,
  durationMins: number | null,
): number => {
  if (!durationActive) return 0
  const hoursNum = Number(durationHours || 0)
  const minsNum = Number(durationMins || 0)
  const totalMs = (hoursNum * 60 + minsNum) * 60 * 1000
  return totalMs > 0 ? totalMs : 0
}

/**
 * Replaces the questions of an evaluation with copies owned by the
 * evaluation, so that later edits of the bank do not change it.
 */
export const copyQuestionsForEvaluation = async (
  db: Db,
  evaluationId: string,
) => {
  const evaluationToQuestions = await db.evaluationToQuestion.findMany({
    where: { evaluationId },
    select: {
      questionId: true,
      points: true,
      gradingPoints: true,
      order: true,
      title: true,
    },
  })

  await db.evaluationToQuestion.deleteMany({ where: { evaluationId } })

  for (const eToQ of evaluationToQuestions) {
    const newQuestion = await copyQuestion(db, eToQ.questionId, {
      source: QuestionSource.EVAL,
      prefix: '',
    })
    await db.evaluationToQuestion.create({
      data: {
        points: eToQ.points,
        gradingPoints: eToQ.gradingPoints,
        order: eToQ.order,
        title: eToQ.title,
        evaluation: { connect: { id: evaluationId } },
        question: { connect: { id: newQuestion.id } },
      },
    })
  }
}

/**
 * Marks the bank questions behind the copies of an evaluation as used.
 */
const markSourceQuestionsUsed = async (
  db: Db,
  evaluationId: string,
  now: Date,
) => {
  const links = await db.evaluationToQuestion.findMany({
    where: {
      evaluationId,
      question: {
        source: QuestionSource.EVAL,
        sourceQuestionId: { not: null },
      },
    },
    select: { question: { select: { sourceQuestionId: true } } },
  })
  const sourceQuestionIds = links
    .map((link) => link.question.sourceQuestionId)
    .filter((id): id is string => Boolean(id))

  if (sourceQuestionIds.length > 0) {
    await db.question.updateMany({
      where: { id: { in: sourceQuestionIds } },
      data: { usageStatus: QuestionUsageStatus.USED, lastUsed: now },
    })
  }
}

export interface PhaseTransitionTarget {
  id: string
  phase: EvaluationPhase
  durationActive: boolean
  durationHours: number | null
  durationMins: number | null
}

/**
 * Moves an evaluation to its next phase:
 *  - entering registration copies its questions,
 *  - entering in-progress sets its start, and its end when it has a duration,
 *    and marks its bank questions as used,
 *  - leaving in-progress for grading sets its end.
 *
 * `now` is given by the caller, so that the teams of a meta-evaluation start
 * and end at the same instant.
 */
export const applyPhaseTransition = async (
  db: Db,
  evaluation: PhaseTransitionTarget,
  nextPhase: EvaluationPhase,
  now: Date,
) => {
  const data: Prisma.EvaluationUpdateInput = { phase: nextPhase }

  if (nextPhase === EvaluationPhase.REGISTRATION) {
    await copyQuestionsForEvaluation(db, evaluation.id)
  }

  if (nextPhase === EvaluationPhase.IN_PROGRESS) {
    data.startAt = now
    await markSourceQuestionsUsed(db, evaluation.id, now)

    const deltaMs = computeDurationDeltaMs(
      evaluation.durationActive,
      evaluation.durationHours,
      evaluation.durationMins,
    )
    if (deltaMs > 0) {
      data.endAt = new Date(now.getTime() + deltaMs)
    }
  }

  if (
    evaluation.phase === EvaluationPhase.IN_PROGRESS &&
    nextPhase === EvaluationPhase.GRADING
  ) {
    data.endAt = now
  }

  return db.evaluation.update({ where: { id: evaluation.id }, data })
}

const TRANSITION_SELECT = {
  id: true,
  kind: true,
  phase: true,
  durationActive: true,
  durationHours: true,
  durationMins: true,
} as const satisfies Prisma.EvaluationSelect

/**
 * Moves an evaluation to its next phase. The teams of a meta-evaluation move
 * with it, at the same instant `now`, so that they all start and end
 * together.
 */
export const moveEvaluationToPhase = async (
  db: Db,
  evaluationId: string,
  nextPhase: EvaluationPhase,
  now: Date,
) => {
  const evaluation = await db.evaluation.findUniqueOrThrow({
    where: { id: evaluationId },
    select: TRANSITION_SELECT,
  })

  const updated = await applyPhaseTransition(db, evaluation, nextPhase, now)

  if (evaluation.kind === EvaluationKind.META) {
    const teams = await db.evaluation.findMany({
      where: { parentEvaluationId: evaluationId, kind: EvaluationKind.TEAM },
      select: TRANSITION_SELECT,
    })
    for (const team of teams) {
      await applyPhaseTransition(db, team, nextPhase, now)
    }
  }

  return updated
}
