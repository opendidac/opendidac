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
import { EvaluationKind, Role } from '@prisma/client'
import { withApiContext } from '@/middleware/withApiContext'
import {
  withAuthorization,
  withGroupScope,
} from '@/middleware/withAuthorization'
import type { IApiContext } from '@/core/types/api'

import { loadHandlebars } from '@/core/evaluation/export/engine/handlebars'
import { generatePDF } from '@/core/evaluation/export/engine/pdf'
import { inlineAssetImagesInHtml } from '@/core/evaluation/export/engine/inlineAssetImages'

import {
  QuestionPayloadProfessor,
  StudentSubmission,
  UserPayload,
  QuestionWithMeta,
} from '@/core/evaluation/export/engine/types'

import { mapProfessorQuestion } from '@/core/evaluation/export/engine/mapProfessorQuestions'
import { mapStudentSubmission } from '@/core/evaluation/export/engine/mapStudentSubmissions'

import { selectForProfessorExport } from '@/core/evaluation/export/engine/select'

// @ts-ignore
import mainTemplate from '@/core/evaluation/export/templates/main.hbs'
// @ts-ignore
import metaMainTemplate from '@/core/evaluation/export/templates/metaMain.hbs'
import muiTheme from '@/core/evaluation/muiTheme.json'

const OUTPUT_FORMAT = 'pdf' as 'html' | 'pdf'

/**
 * Template context of the export of one evaluation: its questions with
 * solutions and, unless purged, the submissions of its students. Null when
 * the evaluation does not exist.
 */
const buildEvaluationContext = async (
  prisma: IApiContext['prisma'],
  evaluationId: string,
  groupScope: string,
) => {
  // Load evaluation skeleton
  const evaluation = await prisma.evaluation.findUnique({
    where: { id: evaluationId },
    include: {
      evaluationToQuestions: true,
      students: { select: { user: true } },
      group: true,
    },
  })

  if (!evaluation) return null

  const includeStudentSubmissions = !evaluation.purgedAt

  // Fetch questions with professor select clause
  const questions = await prisma.evaluationToQuestion.findMany({
    where: {
      evaluationId,
      question: { group: { scope: groupScope } },
    },
    select: {
      title: true,
      order: true,
      points: true,
      gradingPoints: true,
      questionId: true,
      question: {
        select: selectForProfessorExport(includeStudentSubmissions),
      },
    },
    orderBy: { order: 'asc' },
  })

  // 1. Solutions section (prof-only)
  const questionsWithSolutions: QuestionWithMeta<QuestionPayloadProfessor>[] =
    questions.map((etq) => mapProfessorQuestion(etq))

  // 2. Student submissions (only if not purged)
  let studentsWithQuestionsAndAnswers: Array<{
    student: UserPayload
    questions: StudentSubmission<QuestionPayloadProfessor>[]
  }> = []

  if (includeStudentSubmissions) {
    studentsWithQuestionsAndAnswers = evaluation.students
      .filter((studentObj) => studentObj.user.email !== null)
      .map((studentObj) => {
        const student = studentObj.user

        const qList = questions.map((etq) =>
          mapStudentSubmission<QuestionPayloadProfessor>(
            etq,
            student,
            student.email!, // Safe because we filtered out null emails
          ),
        )

        return { student, questions: qList }
      })
  }

  // Template context
  return {
    includeConditionsPage: !!evaluation.conditions,
    includeSectionTwo: false,
    includeStudentSubmissions,
    evaluation,
    studentsCount: evaluation.students.length,
    conditions: evaluation.conditions,
    questionsWithSolutions,
    studentsWithQuestionsAndAnswers,
    muiTheme,
  }
}

// ----------------------------------------------------------

const get = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const { prisma } = ctx
  const { evaluationId, groupScope } = req.query

  if (typeof evaluationId !== 'string')
    return res.status(400).json({ message: 'Invalid evaluationId' })

  if (typeof groupScope !== 'string')
    return res.status(400).json({ message: 'Invalid groupScope' })

  const meta = await prisma.evaluation.findUnique({
    where: { id: evaluationId },
    select: {
      id: true,
      kind: true,
      label: true,
      conditions: true,
      group: { select: { label: true } },
    },
  })

  if (!meta) return res.status(404).json({ message: 'evaluation not found' })

  let template = mainTemplate
  let context: Record<string, unknown> | null

  if (meta.kind === EvaluationKind.META) {
    // A meta-evaluation is exported with the export of each of its teams
    const teams = await prisma.evaluation.findMany({
      where: { parentEvaluationId: evaluationId, kind: EvaluationKind.TEAM },
      select: { id: true, label: true, teamDomain: true },
      orderBy: { label: 'asc' },
    })

    const teamContexts = []
    for (const team of teams) {
      const teamContext = await buildEvaluationContext(
        prisma,
        team.id,
        groupScope,
      )
      if (!teamContext) continue
      teamContexts.push({
        ...teamContext,
        // the conditions are shared, they open the export once
        includeConditionsPage: false,
        evaluation: {
          ...teamContext.evaluation,
          label: [meta.label, team.label, team.teamDomain]
            .filter(Boolean)
            .join(' — '),
        },
      })
    }

    template = metaMainTemplate
    context = {
      evaluation: meta,
      teams: teamContexts,
      studentsCount: teamContexts.reduce(
        (sum, teamContext) => sum + teamContext.studentsCount,
        0,
      ),
      includeConditionsPage: !!meta.conditions,
      conditions: meta.conditions,
      muiTheme,
    }
  } else {
    context = await buildEvaluationContext(prisma, evaluationId, groupScope)
  }

  if (!context) return res.status(404).json({ message: 'evaluation not found' })

  // Render HTML
  const hbs = loadHandlebars()
  let html = hbs.compile(template)(context)

  if (OUTPUT_FORMAT === 'pdf') {
    html = await inlineAssetImagesInHtml(html)
  }

  if (OUTPUT_FORMAT === 'html') {
    res.setHeader('Content-Type', 'text/html')
    return res.send(html)
  }

  // Generate PDF
  try {
    const headerText = `${meta.group.label} – Solutions`
    const pdf = await generatePDF(html, headerText)

    res.status(200)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="evaluation_${meta.id}.pdf"`,
    )
    res.end(Buffer.isBuffer(pdf) ? pdf : Buffer.from(pdf))
  } catch (err) {
    console.error(err)
    res.status(500).json({ message: 'Error generating PDF' })
  }
}

// ----------------------------------------------------------

export default withApiContext({
  GET: withGroupScope(
    withAuthorization(get, {
      roles: [Role.PROFESSOR, Role.ARCHIVIST],
    }),
  ),
})
