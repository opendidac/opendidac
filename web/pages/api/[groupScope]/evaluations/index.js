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
  EvaluationPhase,
  UserOnEvaluationAccessMode,
  QuestionSource,
  QuestionStatus,
  EvaluationKind,
} from '@prisma/client'
import {
  withAuthorization,
  withGroupScope,
} from '@/middleware/withAuthorization'
import { withApiContext } from '@/middleware/withApiContext'
import { getUser } from '@/core/auth/auth'
import { assignPinToEvaluation } from '@/core/evaluation/generatePin'
import { createTeam, membersOf, toApiError } from '@/core/evaluation/meta'

const CREATABLE_KINDS = [EvaluationKind.STANDARD, EvaluationKind.META]

const get = async (req, res, ctx) => {
  const { prisma } = ctx
  // shallow session to question get -> we just need to count the number of questions
  const { groupScope } = req.query

  const evaluations = await prisma.evaluation.findMany({
    where: {
      group: {
        scope: groupScope,
      },
      // teams are listed by their meta-evaluation
      parentEvaluationId: null,
    },
    select: {
      id: true,
      label: true,
      kind: true,
      pin: true,
      phase: true,
      status: true,
      archivalPhase: true,
      archivedAt: true,
      purgedAt: true,
      createdAt: true,
      updatedAt: true,
      startAt: true,
      endAt: true,
      durationActive: true,
      durationHours: true,
      durationMins: true,
      accessMode: true,
      accessList: true,
      conditions: true,
      consultationEnabled: true,
      showSolutionsWhenFinished: true,
      desktopAppRequired: true,
      _count: {
        select: {
          evaluationToQuestions: true,
          teamEvaluations: true,
        },
      },
      students: true,
      // students of a meta-evaluation are registered in its teams
      teamEvaluations: {
        select: { _count: { select: { students: true } } },
      },
    },
    orderBy: {
      updatedAt: 'desc',
    },
  })

  res.status(200).json(evaluations)
}

/*
 ** Attaches the bank questions of a template evaluation to a new evaluation.
 ** Questions of the template that were copied when it started are traced back
 ** to their source question; archived or deleted questions are skipped.
 * */
const attachTemplateComposition = async (
  prisma,
  templateEvaluationId,
  evaluationId,
) => {
  const originalEvaluation = await prisma.evaluation.findUnique({
    where: {
      id: templateEvaluationId,
    },
    include: {
      evaluationToQuestions: {
        select: {
          question: {
            select: {
              id: true,
              source: true,
              status: true,
              sourceQuestion: {
                select: {
                  id: true,
                  status: true,
                },
              },
            },
          },
          points: true,
          gradingPoints: true,
          order: true,
          title: true,
        },
        orderBy: {
          order: 'asc',
        },
      },
    },
  })

  const templateQuestions = originalEvaluation.evaluationToQuestions

  for (const templateToQuestion of templateQuestions) {
    const question =
      templateToQuestion.question.source === QuestionSource.BANK
        ? templateToQuestion.question
        : templateToQuestion.question.sourceQuestion

    if (question === null || question.status === QuestionStatus.ARCHIVED) {
      // skip questions that no longer exist or are archived
      continue
    }

    // create relation between evaluation and a source question
    await prisma.evaluationToQuestion.create({
      data: {
        gradingPoints: templateToQuestion.gradingPoints,
        points: templateToQuestion.points,
        order: templateToQuestion.order,
        title: templateToQuestion.title, // Copy custom title from template
        evaluation: {
          connect: {
            id: evaluationId,
          },
        },
        question: {
          connect: {
            id: question.id,
          },
        },
      },
    })
  }
}

/*
 ** Copies the teams of a template meta-evaluation into a new meta-evaluation:
 ** label, domain, members and composition.
 * */
const copyTemplateTeams = async (prisma, templateEvaluationId, evaluation) => {
  const templateTeams = await prisma.evaluation.findMany({
    where: {
      parentEvaluationId: templateEvaluationId,
      kind: EvaluationKind.TEAM,
    },
    select: { id: true, label: true, teamDomain: true, accessList: true },
    orderBy: { label: 'asc' },
  })

  for (const templateTeam of templateTeams) {
    const team = await createTeam(prisma, evaluation.id, {
      label: templateTeam.label,
      domain: templateTeam.teamDomain,
      members: membersOf(templateTeam.accessList),
    })
    await attachTemplateComposition(prisma, templateTeam.id, team.id)
  }
}

/*
 ** Creating a new evaluation
 * */
const post = async (req, res, ctx) => {
  const { prisma } = ctx
  const { groupScope } = req.query

  const {
    preset: { value: presetType, settings },
    templateEvaluation,
    kind: requestedKind = EvaluationKind.STANDARD,
  } = req.body

  // Get current user to record creator
  const user = await getUser(req, res)
  if (!user) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }

  if (!CREATABLE_KINDS.includes(requestedKind)) {
    res.status(400).json({ message: 'Invalid evaluation kind' })
    return
  }

  // A copy takes the kind of its template, which must belong to the group
  let templateKind = undefined
  if (presetType === 'from_existing') {
    const template = await prisma.evaluation.findFirst({
      where: {
        id: templateEvaluation?.id,
        group: { scope: groupScope },
        kind: { in: CREATABLE_KINDS },
      },
      select: { kind: true },
    })
    if (!template) {
      res.status(404).json({ message: 'Template evaluation not found' })
      return
    }
    templateKind = template.kind
  }

  const kind = templateKind ?? requestedKind

  let data = {
    kind,
    phase: EvaluationPhase.DRAFT,
    group: {
      connect: {
        scope: groupScope,
      },
    },
    createdBy: {
      connect: {
        email: user.email,
      },
    },
  }

  if (presetType === 'from_existing') {
    data = {
      ...data,
      label: `Copy of ${templateEvaluation.label}`,
      conditions: templateEvaluation.conditions,
      accessMode: templateEvaluation.accessMode,
      accessList: templateEvaluation.accessList,
      durationHours: templateEvaluation.durationHours,
      durationMins: templateEvaluation.durationMins,
      consultationEnabled: templateEvaluation.consultationEnabled,
      showSolutionsWhenFinished: templateEvaluation.showSolutionsWhenFinished,
      desktopAppRequired: templateEvaluation.desktopAppRequired,
    }
  } else {
    data = {
      ...data,
      label: '',
      consultationEnabled: settings.consultationEnabled,
      showSolutionsWhenFinished: settings.showSolutionsWhenFinished,
      accessMode: settings.restrictAccess
        ? UserOnEvaluationAccessMode.LINK_AND_ACCESS_LIST
        : UserOnEvaluationAccessMode.LINK_ONLY,
      desktopAppRequired: settings.desktopAppRequired,
    }
  }

  if (kind === EvaluationKind.META) {
    // Students join a meta-evaluation through the access lists of its teams
    data = {
      ...data,
      accessMode: UserOnEvaluationAccessMode.LINK_ONLY,
      accessList: undefined,
    }
  }

  try {
    let evaluation = undefined

    await prisma.$transaction(async (prisma) => {
      // Create evaluation first without PIN (pin = null)
      evaluation = await prisma.evaluation.create({
        data: {
          ...data,
          pin: null, // PIN will be assigned within this transaction
        },
      })

      // Assign PIN within the same transaction
      // This will retry on unique constraint violations until successful
      const pin = await assignPinToEvaluation(prisma, evaluation.id)

      // Update the evaluation object with the assigned PIN for the response
      evaluation.pin = pin

      if (presetType === 'from_existing') {
        if (templateKind === EvaluationKind.META) {
          await copyTemplateTeams(prisma, templateEvaluation.id, evaluation)
        } else {
          await attachTemplateComposition(
            prisma,
            templateEvaluation.id,
            evaluation.id,
          )
        }
      }
    })

    res.status(200).json(evaluation)
  } catch (e) {
    const apiError = toApiError(e)
    if (apiError) {
      res.status(apiError.status).json(apiError.body)
      return
    }
    console.log(e)
    switch (e.code) {
      case 'P2002': {
        // Check if it's PIN or label conflict
        const target = e.meta?.target
        const isPinViolation = Array.isArray(target) && target.includes('pin')
        if (isPinViolation) {
          res
            .status(500)
            .json({ message: 'Error generating unique PIN. Please try again.' })
        } else {
          res.status(409).json({ message: 'evaluation label already exists' })
        }
        break
      }
      default:
        res.status(500).json({ message: 'Error while creating a evaluation' })
        break
    }
  }
}

export default withApiContext({
  GET: withGroupScope(withAuthorization(get, { roles: [Role.PROFESSOR] })),
  POST: withGroupScope(withAuthorization(post, { roles: [Role.PROFESSOR] })),
})
