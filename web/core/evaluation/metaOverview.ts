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

/**
 * Follow-up of the teams of a meta-evaluation: progress, grading and results
 * of each team and student, for the meta-evaluation page and its CSV export.
 * Points are counted as on the results of a regular evaluation.
 */

import {
  EvaluationKind,
  Prisma,
  StudentAnswerStatus,
  UserOnEvaluationStatus,
} from '@prisma/client'
import { getMetaEvaluation, membersOf } from '@/core/evaluation/meta'

type Db = Prisma.TransactionClient

const TEAM_OVERVIEW_SELECT = {
  id: true,
  label: true,
  teamDomain: true,
  accessList: true,
  students: {
    select: {
      status: true,
      user: { select: { name: true, email: true } },
    },
    orderBy: { registeredAt: 'asc' },
  },
  evaluationToQuestions: {
    select: {
      order: true,
      points: true,
      question: {
        select: {
          studentAnswer: {
            select: {
              userEmail: true,
              status: true,
              studentGrading: {
                select: { pointsObtained: true, signedByUserEmail: true },
              },
            },
          },
        },
      },
    },
    orderBy: { order: 'asc' },
  },
} as const satisfies Prisma.EvaluationSelect

export type TeamOverviewRecord = Prisma.EvaluationGetPayload<{
  select: typeof TEAM_OVERVIEW_SELECT
}>

export interface StudentOverview {
  name: string | null
  email: string
  finished: boolean
  obtainedPoints: number
  successRate: number
  /** points of each question, in order; null when not graded */
  pointsByQuestion: Array<number | null>
}

export interface TeamOverview {
  id: string
  label: string
  teamDomain: string | null
  memberCount: number
  participantCount: number
  finishedCount: number
  questionCount: number
  totalPoints: number
  answers: {
    total: number
    missing: number
    inProgress: number
    submitted: number
    /** answers the student started, saved or submitted */
    answered: number
  }
  grading: {
    total: number
    signed: number
    awardedPoints: number
    maxPointsSigned: number
  }
  students: StudentOverview[]
}

const percentage = (part: number, total: number) =>
  total > 0 ? Math.round((part / total) * 100) : 0

/**
 * Summarizes one team: its answers, gradings and the points of each of its
 * students.
 */
export const summarizeTeam = (team: TeamOverviewRecord): TeamOverview => {
  const questions = team.evaluationToQuestions
  const totalPoints = questions.reduce((sum, { points }) => sum + points, 0)

  const answers = {
    total: 0,
    missing: 0,
    inProgress: 0,
    submitted: 0,
    answered: 0,
  }
  const grading = { total: 0, signed: 0, awardedPoints: 0, maxPointsSigned: 0 }

  for (const { points, question } of questions) {
    for (const answer of question.studentAnswer) {
      answers.total += 1
      if (answer.status === StudentAnswerStatus.MISSING) answers.missing += 1
      if (answer.status === StudentAnswerStatus.IN_PROGRESS)
        answers.inProgress += 1
      if (answer.status === StudentAnswerStatus.SUBMITTED)
        answers.submitted += 1
      // as the progress of a regular evaluation: an answer saved counts,
      // students rarely submit each question one by one
      if (answer.status !== StudentAnswerStatus.MISSING) answers.answered += 1

      grading.total += 1
      if (answer.studentGrading?.signedByUserEmail) {
        grading.signed += 1
        grading.awardedPoints += answer.studentGrading.pointsObtained
        grading.maxPointsSigned += points
      }
    }
  }

  const students = team.students.map(({ status, user }) => {
    const email = user.email ?? ''
    const pointsByQuestion = questions.map(({ question }) => {
      const answer = question.studentAnswer.find(
        (studentAnswer) => studentAnswer.userEmail === email,
      )
      return answer?.studentGrading
        ? answer.studentGrading.pointsObtained
        : null
    })
    const obtainedPoints = pointsByQuestion.reduce<number>(
      (sum, points) => sum + (points ?? 0),
      0,
    )
    return {
      name: user.name,
      email,
      finished: status === UserOnEvaluationStatus.FINISHED,
      obtainedPoints,
      successRate: percentage(obtainedPoints, totalPoints),
      pointsByQuestion,
    }
  })

  return {
    id: team.id,
    label: team.label ?? '',
    teamDomain: team.teamDomain,
    memberCount: membersOf(team.accessList).length,
    participantCount: team.students.length,
    finishedCount: students.filter(({ finished }) => finished).length,
    questionCount: questions.length,
    totalPoints,
    answers,
    grading,
    students,
  }
}

/**
 * Overview of every team of a meta-evaluation, by label.
 */
export const getTeamsOverview = async (
  db: Db,
  metaEvaluationId: string,
): Promise<TeamOverview[]> => {
  await getMetaEvaluation(db, metaEvaluationId)
  const teams = await db.evaluation.findMany({
    where: { parentEvaluationId: metaEvaluationId, kind: EvaluationKind.TEAM },
    select: TEAM_OVERVIEW_SELECT,
    orderBy: { label: 'asc' },
  })
  return teams.map(summarizeTeam)
}

/**
 * Completion over all teams, in percent: answers given and answers
 * graded.
 */
export const overallCompletion = (teams: TeamOverview[]) => {
  const sum = (pick: (team: TeamOverview) => number) =>
    teams.reduce((total, team) => total + pick(team), 0)
  return {
    answered: percentage(
      sum((team) => team.answers.answered),
      sum((team) => team.answers.total),
    ),
    graded: percentage(
      sum((team) => team.grading.signed),
      sum((team) => team.grading.total),
    ),
  }
}
