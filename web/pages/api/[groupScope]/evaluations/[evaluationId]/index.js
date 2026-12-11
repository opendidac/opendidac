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
  Role,
  UserOnEvaluationAccessMode,
  QuestionSource,
  EvaluationPhase,
  EvaluationKind,
} from '@prisma/client'
import {
  withAuthorization,
  withGroupScope,
} from '@/middleware/withAuthorization'
import { withEvaluationKind } from '@/middleware/withEvaluationKind'
import { withApiContext } from '@/middleware/withApiContext'
import { propagateSharedSettings } from '@/core/evaluation/meta'

const get = async (req, res, ctx) => {
  const { prisma } = ctx
  const { evaluationId } = req.query

  const evaluation = await prisma.evaluation.findUnique({
    where: {
      id: evaluationId,
    },
    include: {
      parentEvaluation: {
        select: {
          id: true,
          label: true,
        },
      },
      purgedBy: {
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
        },
      },
      archivedBy: {
        select: {
          id: true,
          name: true,
          email: true,
          image: true,
        },
      },
    },
  })

  res.status(200).json(evaluation)
}

/*
 ** The teams of a meta-evaluation follow its shared settings, including the
 ** end of the in-progress phase when the duration changes.
 * */
const propagateIfMeta = async (prisma, evaluation, evaluationId) => {
  if (evaluation.kind === EvaluationKind.META) {
    await propagateSharedSettings(prisma, evaluationId)
  }
}

const patch = async (req, res, ctx) => {
  const { prisma } = ctx
  const { evaluationId } = req.query

  const currentEvaluation = await prisma.evaluation.findUnique({
    where: {
      id: evaluationId,
    },
    select: {
      kind: true,
      phase: true,
      startAt: true,
      durationActive: true,
      durationHours: true,
      durationMins: true,
      accessMode: true,
    },
  })

  if (!currentEvaluation) {
    res.status(404).json({ message: 'evaluation not found' })
    return
  }

  const {
    label,
    conditions,
    durationActive,
    durationHours,
    durationMins,
    action,
    amountMinutes,

    status,
    consultationEnabled,
    showSolutionsWhenFinished,
    accessMode,
    accessList,
    ipRestrictions,
    desktopAppRequired,
  } = req.body

  let data = {}

  // Dedicated handler for duration adjustments from In-Progress page
  if (action) {
    const allowedActions = ['reduce', 'extend']
    if (!allowedActions.includes(action)) {
      res.status(400).json({ message: 'Invalid action' })
      return
    }
    const minutes = Number(amountMinutes)
    if (!Number.isFinite(minutes) || minutes <= 0) {
      res
        .status(400)
        .json({ message: 'amountMinutes must be a positive number' })
      return
    }

    const current = await prisma.evaluation.findUnique({
      where: { id: evaluationId },
      select: {
        phase: true,
        durationActive: true,
        endAt: true,
      },
    })

    if (!current) {
      res.status(404).json({ message: 'evaluation not found' })
      return
    }

    if (current.phase !== 'IN_PROGRESS') {
      res
        .status(400)
        .json({ message: 'Duration can only be adjusted in IN_PROGRESS phase' })
      return
    }
    if (!current.durationActive) {
      res.status(400).json({
        message: 'Duration adjustments require durationActive to be enabled',
      })
      return
    }
    if (!current.endAt) {
      res.status(400).json({ message: 'endAt is not set yet' })
      return
    }

    const deltaMs = minutes * 60 * 1000
    const signedDelta = action === 'reduce' ? -deltaMs : deltaMs
    const newEndAt = new Date(new Date(current.endAt).getTime() + signedDelta)

    const updated = await prisma.$transaction(async (prisma) => {
      const evaluation = await prisma.evaluation.update({
        where: { id: evaluationId },
        data: { endAt: newEndAt },
      })
      await propagateIfMeta(prisma, currentEvaluation, evaluationId)
      return evaluation
    })

    res.status(200).json(updated)
    return
  }

  // Reject phase changes here; use /phase endpoint instead
  if (req.body?.phase) {
    res
      .status(400)
      .json({ message: 'Phase changes must be done via the /phase endpoint.' })
    return
  }

  if (label !== undefined) {
    data.label = label
  }

  if (conditions !== undefined) {
    data.conditions = conditions
  }

  if (status !== undefined) {
    data.status = status
  }

  const didReceiveDurationFields =
    durationActive !== undefined ||
    durationHours !== undefined ||
    durationMins !== undefined

  if (didReceiveDurationFields) {
    if (durationActive !== undefined) data.durationActive = durationActive
    if (durationHours !== undefined) data.durationHours = durationHours
    if (durationMins !== undefined) data.durationMins = durationMins

    if (currentEvaluation.phase === EvaluationPhase.IN_PROGRESS) {
      // Duration settings can change while IN_PROGRESS. Persist updates and
      // recompute optimistic endAt.
      const finalActive =
        (durationActive ?? currentEvaluation.durationActive) === true
      const finalHours = Number(
        durationHours ?? currentEvaluation.durationHours ?? 0,
      )
      const finalMins = Number(
        durationMins ?? currentEvaluation.durationMins ?? 0,
      )
      const totalMs = (finalHours * 60 + finalMins) * 60 * 1000
      if (finalActive && totalMs > 0 && currentEvaluation.startAt) {
        const startDate = new Date(currentEvaluation.startAt)
        data.endAt = new Date(startDate.getTime() + totalMs)
      }
    }
  }

  // endAt is automatically managed during phase transitions
  // Manual setting of endAt is not allowed

  // Handle consultation and solutions conflict resolution
  if (consultationEnabled !== undefined) {
    data.consultationEnabled = consultationEnabled

    // If consultation is disabled, also disable showing solutions
    if (!consultationEnabled) {
      data.showSolutionsWhenFinished = false
    } else if (showSolutionsWhenFinished !== undefined) {
      // If consultation is enabled, respect the showSolutionsWhenFinished value
      data.showSolutionsWhenFinished = showSolutionsWhenFinished
    }
  } else if (showSolutionsWhenFinished !== undefined) {
    // Only update showSolutionsWhenFinished if consultation is enabled
    if (currentEvaluation.consultationEnabled) {
      data.showSolutionsWhenFinished = showSolutionsWhenFinished
    }
  }

  if (ipRestrictions !== undefined) {
    data.ipRestrictions = ipRestrictions
  }

  if (accessMode !== undefined) {
    data.accessMode = accessMode
  }

  if (accessList !== undefined) {
    data.accessList = accessList
  }

  if (desktopAppRequired !== undefined) {
    data.desktopAppRequired = Boolean(desktopAppRequired)
  }

  if (currentEvaluation.kind === EvaluationKind.META) {
    // students reach a meta-evaluation through the access lists of its teams
    delete data.accessMode
    delete data.accessList
  }

  let evaluationAfterUpdate = undefined
  await prisma.$transaction(async (prisma) => {
    evaluationAfterUpdate = await prisma.evaluation.update({
      where: {
        id: evaluationId,
      },
      data: data,
    })

    await propagateIfMeta(prisma, currentEvaluation, evaluationId)

    if (
      currentEvaluation.accessMode ===
      UserOnEvaluationAccessMode.LINK_AND_ACCESS_LIST
    ) {
      // remove eventual denied students
      await prisma.userOnEvaluationDeniedAccessAttempt.deleteMany({
        where: {
          evaluationId: evaluationId,
          userEmail: {
            in: accessList || [],
          },
        },
      })
    }
  })

  res.status(200).json(evaluationAfterUpdate)
}

const del = async (req, res, ctx) => {
  const { prisma } = ctx
  const { groupScope, evaluationId } = req.query

  /*
        get all the questions related to this evaluation, and to its teams for a meta-evaluation
        It is not possible to cascade delete the questions because we passed bv and an intermediate relation
     */
  const teams = await prisma.evaluation.findMany({
    where: {
      parentEvaluationId: evaluationId,
      kind: EvaluationKind.TEAM,
    },
    select: { id: true },
  })

  const jstqs = await prisma.evaluationToQuestion.findMany({
    where: {
      evaluationId: {
        in: [evaluationId, ...teams.map((team) => team.id)],
      },
    },
  })

  const questionIds = jstqs.map((jstq) => jstq.questionId)

  await prisma.$transaction(async (prisma) => {
    // delete all the questions related to this evaluation
    await prisma.question.deleteMany({
      where: {
        id: {
          in: questionIds,
        },
        source: {
          not: QuestionSource.BANK,
        },
        group: {
          scope: groupScope,
        },
      },
    })
    await prisma.evaluation.delete({
      where: {
        id: evaluationId,
      },
    })
  })

  res.status(200).json({ message: 'evaluation deleted' })
}

export default withApiContext({
  GET: withGroupScope(withAuthorization(get, { roles: [Role.PROFESSOR] })),
  PATCH: withGroupScope(
    withAuthorization(
      withEvaluationKind(patch, [EvaluationKind.STANDARD, EvaluationKind.META]),
      { roles: [Role.PROFESSOR] },
    ),
  ),
  DELETE: withGroupScope(
    withAuthorization(
      withEvaluationKind(del, [EvaluationKind.STANDARD, EvaluationKind.META]),
      { roles: [Role.PROFESSOR] },
    ),
  ),
})
