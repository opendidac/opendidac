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

import type { NextApiRequest, NextApiResponse } from 'next'
import {
  EvaluationPhase,
  Role,
  Prisma,
  PrismaClient,
  EvaluationKind,
} from '@prisma/client'
import {
  withAuthorization,
  withGroupScope,
} from '@/middleware/withAuthorization'
import { withEvaluationKind } from '@/middleware/withEvaluationKind'
import { withApiContext } from '@/middleware/withApiContext'
import type { IApiContext } from '@/core/types/api'
import { applyPhaseTransition } from '@/core/evaluation/phaseTransition'
import { checkTeamsReadiness } from '@/core/evaluation/meta'

// Copying the questions of every team can take longer than the default
// interactive transaction timeout
const PHASE_TRANSITION_TIMEOUT_MS = 120_000

const TRANSITION_SELECT = {
  id: true,
  kind: true,
  phase: true,
  durationActive: true,
  durationHours: true,
  durationMins: true,
} as const satisfies Prisma.EvaluationSelect

type PatchBody = Pick<Prisma.EvaluationUpdateInput, 'phase'>

const get = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const { prisma } = ctx
  const { evaluationId } = req.query

  if (!evaluationId || typeof evaluationId !== 'string') {
    res.status(400).json({ message: 'Invalid evaluationId' })
    return
  }

  const evaluation = await prisma.evaluation.findUnique({
    where: {
      id: evaluationId,
    },
    select: {
      phase: true,
      startAt: true,
      endAt: true,
    },
  })

  if (!evaluation) {
    res.status(404).json({ message: 'Evaluation not found' })
    return
  }

  res.status(200).json(evaluation)
}

const patch = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const { prisma } = ctx
  const { evaluationId } = req.query
  const body = req.body as PatchBody
  const { phase: nextPhase } = body

  if (!evaluationId || typeof evaluationId !== 'string') {
    res.status(400).json({ message: 'Invalid evaluationId' })
    return
  }

  if (!nextPhase) {
    res.status(400).json({ message: 'phase is required' })
    return
  }

  if (!Object.values(EvaluationPhase).includes(nextPhase as EvaluationPhase)) {
    res.status(400).json({ message: 'Invalid phase' })
    return
  }

  const currentEvaluation = await prisma.evaluation.findUnique({
    where: { id: evaluationId },
    select: TRANSITION_SELECT,
  })

  if (!currentEvaluation) {
    res.status(404).json({ message: 'evaluation not found' })
    return
  }

  const isMeta = currentEvaluation.kind === EvaluationKind.META

  if (isMeta && nextPhase === EvaluationPhase.REGISTRATION) {
    // the questions of the teams are copied when the registration opens
    const problems = await checkTeamsReadiness(prisma, evaluationId)
    if (problems.length > 0) {
      res.status(409).json({
        code: 'TEAMS_NOT_READY',
        message: 'Some teams are not ready for registration',
        details: problems,
      })
      return
    }
  }

  // the teams of a meta-evaluation move with it, at the same instant
  const now = new Date()

  const evaluation = await (prisma as PrismaClient).$transaction(
    async (tx: Prisma.TransactionClient) => {
      const updated = await applyPhaseTransition(
        tx,
        currentEvaluation,
        nextPhase as EvaluationPhase,
        now,
      )

      if (isMeta) {
        const teams = await tx.evaluation.findMany({
          where: {
            parentEvaluationId: evaluationId,
            kind: EvaluationKind.TEAM,
          },
          select: TRANSITION_SELECT,
        })
        for (const team of teams) {
          await applyPhaseTransition(
            tx,
            team,
            nextPhase as EvaluationPhase,
            now,
          )
        }
      }

      return updated
    },
    { timeout: PHASE_TRANSITION_TIMEOUT_MS },
  )

  res.status(200).json(evaluation)
}

export default withApiContext({
  GET: withGroupScope(
    withAuthorization(get, {
      roles: [Role.PROFESSOR, Role.STUDENT],
    }),
  ),
  PATCH: withGroupScope(
    withAuthorization(
      withEvaluationKind(patch, [EvaluationKind.STANDARD, EvaluationKind.META]),
      { roles: [Role.PROFESSOR] },
    ),
  ),
})
