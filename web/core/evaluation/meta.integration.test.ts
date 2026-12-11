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

// @vitest-environment node

/**
 * Meta-evaluation scenario against a real PostgreSQL database, from the
 * creation of the teams to the purge.
 *
 * Runs only when INTEGRATION_DATABASE_URL names a database with the
 * migrations applied, which it fills and empties:
 *
 *   INTEGRATION_DATABASE_URL=postgresql://user:pass@localhost:5432/eval-test \
 *     npx vitest run core/evaluation/meta.integration.test.ts
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import {
  ArchivalPhase,
  EvaluationKind,
  EvaluationPhase,
  PrismaClient,
  QuestionSource,
  QuestionType,
  StudentAnswerStatus,
} from '@prisma/client'
import {
  checkTeamsReadiness,
  copyTeamComposition,
  createTeam,
  findStudentTeamOrDeny,
  listTeams,
  propagateSharedSettings,
  updateTeam,
  MetaEvaluationError,
} from './meta'
import { moveEvaluationToPhase } from './phaseTransition'
import { getTeamsOverview } from './metaOverview'
import { purgeEvaluationData } from './purge'

const DATABASE_URL = process.env.INTEGRATION_DATABASE_URL

const RUN = `it${Date.now()}`
const email = (name: string) => `${name}.${RUN}@heig-vd.ch`

const PROFESSOR = email('prof')
const STUDENTS = ['alice', 'bob', 'carol', 'dave', 'erin', 'mallory']

describe.skipIf(!DATABASE_URL)('meta-evaluation on a database', () => {
  let prisma: PrismaClient
  let groupId: string
  let metaId: string
  const questions: Record<string, string> = {}
  const teams: Record<string, string> = {}

  const tx = <T>(action: (db: any) => Promise<T>) =>
    prisma.$transaction(action, { timeout: 60_000 })

  const linkQuestion = (evaluationId: string, questionId: string, order = 0) =>
    prisma.evaluationToQuestion.create({
      data: { evaluationId, questionId, order, points: 4, gradingPoints: 4 },
    })

  beforeAll(async () => {
    prisma = new PrismaClient({ datasources: { db: { url: DATABASE_URL } } })

    await prisma.user.create({
      data: { email: PROFESSOR, name: 'Prof', roles: ['PROFESSOR'] },
    })
    for (const name of STUDENTS) {
      await prisma.user.create({
        data: { email: email(name), name, roles: ['STUDENT'] },
      })
    }

    const group = await prisma.group.create({
      data: { label: `Group ${RUN}`, scope: `group-${RUN}` },
    })
    groupId = group.id

    for (const title of ['constraints', 'monads', 'folds']) {
      const question = await prisma.question.create({
        data: {
          type: QuestionType.essay,
          title,
          content: `About ${title}`,
          groupId,
          essay: { create: { template: '' } },
        },
      })
      questions[title] = question.id
    }

    const meta = await prisma.evaluation.create({
      data: {
        kind: EvaluationKind.META,
        label: 'Project check',
        conditions: 'Closed book',
        durationActive: true,
        durationHours: 1,
        durationMins: 0,
        groupId,
        createdByUserEmail: PROFESSOR,
      },
    })
    metaId = meta.id
  })

  afterAll(async () => {
    if (!prisma) return
    await prisma.group.deleteMany({ where: { id: groupId } })
    await prisma.user.deleteMany({
      where: { email: { endsWith: `.${RUN}@heig-vd.ch` } },
    })
    await prisma.$disconnect()
  })

  it('creates teams with the settings of the meta-evaluation', async () => {
    const team1 = await tx((db) =>
      createTeam(db, metaId, {
        label: 'Team 1',
        domain: 'Constraint programming',
        members: [email('alice'), email('bob')],
      }),
    )
    const team3 = await tx((db) =>
      createTeam(db, metaId, {
        label: 'Team 3',
        domain: 'Functional programming',
        members: [email('carol').toUpperCase()],
      }),
    )
    const team4 = await tx((db) =>
      createTeam(db, metaId, {
        label: 'Team 4',
        domain: 'Functional programming',
        members: [email('dave'), email('erin')],
      }),
    )
    teams.one = team1.id
    teams.three = team3.id
    teams.four = team4.id

    const stored = await prisma.evaluation.findUniqueOrThrow({
      where: { id: teams.three },
    })
    expect(stored).toMatchObject({
      kind: EvaluationKind.TEAM,
      parentEvaluationId: metaId,
      groupId,
      pin: null,
      conditions: 'Closed book',
      durationActive: true,
      durationHours: 1,
      accessMode: 'LINK_AND_ACCESS_LIST',
      accessList: [email('carol')],
    })
  })

  it('keeps a student in a single team', async () => {
    const error = await tx((db) =>
      createTeam(db, metaId, { label: 'Team 5', members: [email('carol')] }),
    ).catch((e) => e)
    expect(error).toBeInstanceOf(MetaEvaluationError)
    expect(error.code).toBe('MEMBER_IN_ANOTHER_TEAM')

    const duplicate = await tx((db) =>
      createTeam(db, metaId, { label: 'Team 1' }),
    ).catch((e) => e)
    expect(duplicate.code).toBe('DUPLICATE_LABEL')
  })

  it('waits for every team to have questions', async () => {
    expect(await tx((db) => checkTeamsReadiness(db, metaId))).toEqual([
      'Team "Team 1" has no question',
      'Team "Team 3" has no question',
      'Team "Team 4" has no question',
    ])
  })

  it('composes each team, sharing the composition of a domain', async () => {
    await linkQuestion(teams.one, questions.constraints)
    await linkQuestion(teams.three, questions.monads, 0)
    await linkQuestion(teams.three, questions.folds, 1)

    const copied = await tx((db) =>
      copyTeamComposition(db, metaId, teams.three, teams.four),
    )
    expect(copied).toBe(2)

    // a question specific to how team 4 uses functional programming
    await linkQuestion(teams.four, questions.constraints, 2)

    const listed = await tx((db) => listTeams(db, metaId))
    expect(
      listed.map(({ label, questionCount }) => [label, questionCount]),
    ).toEqual([
      ['Team 1', 1],
      ['Team 3', 2],
      ['Team 4', 3],
    ])
    expect(await tx((db) => checkTeamsReadiness(db, metaId))).toEqual([])
  })

  it('opens the registration of every team, each with its own copies', async () => {
    await tx((db) =>
      moveEvaluationToPhase(
        db,
        metaId,
        EvaluationPhase.REGISTRATION,
        new Date(),
      ),
    )

    const evaluations = await prisma.evaluation.findMany({
      where: { OR: [{ id: metaId }, { parentEvaluationId: metaId }] },
      select: { phase: true },
    })
    expect(
      evaluations.every(({ phase }) => phase === EvaluationPhase.REGISTRATION),
    ).toBe(true)

    const links = await prisma.evaluationToQuestion.findMany({
      where: { evaluationId: { in: [teams.three, teams.four] } },
      select: {
        evaluationId: true,
        question: {
          select: { id: true, source: true, sourceQuestionId: true },
        },
      },
    })
    expect(
      links.every(({ question }) => question.source === QuestionSource.EVAL),
    ).toBe(true)
    // teams 3 and 4 ask the same bank question through distinct copies
    const monadCopies = links.filter(
      ({ question }) => question.sourceQuestionId === questions.monads,
    )
    expect(monadCopies).toHaveLength(2)
    expect(new Set(monadCopies.map(({ question }) => question.id)).size).toBe(2)

    const locked = await tx((db) =>
      copyTeamComposition(db, metaId, teams.three, teams.one),
    ).catch((e) => e)
    expect(locked.code).toBe('COMPOSITION_LOCKED')
  })

  it('sends a student to their team, and records a student in none', async () => {
    expect(
      await tx((db) => findStudentTeamOrDeny(db, metaId, email('carol'))),
    ).toBe(teams.three)

    expect(
      await tx((db) => findStudentTeamOrDeny(db, metaId, email('mallory'))),
    ).toBeNull()
    expect(
      await prisma.userOnEvaluationDeniedAccessAttempt.count({
        where: { evaluationId: metaId, userEmail: email('mallory') },
      }),
    ).toBe(1)

    await tx((db) =>
      updateTeam(db, metaId, teams.one, {
        members: [email('alice'), email('bob'), email('mallory')],
      }),
    )
    expect(
      await prisma.userOnEvaluationDeniedAccessAttempt.count({
        where: { evaluationId: metaId },
      }),
    ).toBe(0)
    expect(
      await tx((db) => findStudentTeamOrDeny(db, metaId, email('mallory'))),
    ).toBe(teams.one)
  })

  it('starts every team at the same instant, and follows a duration change', async () => {
    const now = new Date('2026-12-11T08:00:00Z')
    await tx((db) =>
      moveEvaluationToPhase(db, metaId, EvaluationPhase.IN_PROGRESS, now),
    )

    const started = await prisma.evaluation.findMany({
      where: { OR: [{ id: metaId }, { parentEvaluationId: metaId }] },
      select: { startAt: true, endAt: true },
    })
    for (const { startAt, endAt } of started) {
      expect(startAt).toEqual(now)
      expect(endAt).toEqual(new Date('2026-12-11T09:00:00Z'))
    }

    await prisma.evaluation.update({
      where: { id: metaId },
      data: { endAt: new Date('2026-12-11T09:15:00Z') },
    })
    await tx((db) => propagateSharedSettings(db, metaId))
    const extended = await prisma.evaluation.findMany({
      where: { parentEvaluationId: metaId },
      select: { endAt: true },
    })
    expect(extended.map(({ endAt }) => endAt)).toEqual(
      Array(3).fill(new Date('2026-12-11T09:15:00Z')),
    )
  })

  it('sums up the answers and grades of each team', async () => {
    const [link] = await prisma.evaluationToQuestion.findMany({
      where: { evaluationId: teams.three },
      orderBy: { order: 'asc' },
    })
    await prisma.userOnEvaluation.create({
      data: { userEmail: email('carol'), evaluationId: teams.three },
    })
    await prisma.studentAnswer.create({
      data: {
        userEmail: email('carol'),
        questionId: link.questionId,
        status: StudentAnswerStatus.SUBMITTED,
        essay: { create: { content: 'A monad is…' } },
        studentGrading: {
          create: { pointsObtained: 3, signedByUserEmail: PROFESSOR },
        },
      },
    })

    const overview = await tx((db) => getTeamsOverview(db, metaId))
    const team3 = overview.find(({ id }) => id === teams.three)!
    expect(team3).toMatchObject({
      participantCount: 1,
      questionCount: 2,
      totalPoints: 8,
      answers: { total: 1, submitted: 1, answered: 1 },
      grading: { total: 1, signed: 1, awardedPoints: 3, maxPointsSigned: 4 },
    })
    expect(team3.students).toEqual([
      expect.objectContaining({
        email: email('carol'),
        obtainedPoints: 3,
        successRate: 38,
        pointsByQuestion: [3, null],
      }),
    ])
  })

  it('ends every team at the same instant', async () => {
    const now = new Date('2026-12-11T09:10:00Z')
    await tx((db) =>
      moveEvaluationToPhase(db, metaId, EvaluationPhase.GRADING, now),
    )
    const ended = await prisma.evaluation.findMany({
      where: { OR: [{ id: metaId }, { parentEvaluationId: metaId }] },
      select: { phase: true, endAt: true },
    })
    for (const { phase, endAt } of ended) {
      expect(phase).toBe(EvaluationPhase.GRADING)
      expect(endAt).toEqual(now)
    }

    const locked = await tx((db) =>
      updateTeam(db, metaId, teams.one, { members: [email('alice')] }),
    ).catch((e) => e)
    expect(locked.code).toBe('MEMBERS_LOCKED')
  })

  it('purges the answers held by the teams with the meta-evaluation', async () => {
    // purge.js is typed by JSDoc as a plain Object
    const result: any = await purgeEvaluationData(
      prisma,
      metaId,
      PROFESSOR,
      ArchivalPhase.PURGED_WITHOUT_ARCHIVAL,
    )
    expect(result.stats.studentAnswers).toBe(1)

    const purged = await prisma.evaluation.findMany({
      where: { OR: [{ id: metaId }, { parentEvaluationId: metaId }] },
      select: { archivalPhase: true, purgedAt: true },
    })
    for (const { archivalPhase, purgedAt } of purged) {
      expect(archivalPhase).toBe(ArchivalPhase.PURGED_WITHOUT_ARCHIVAL)
      expect(purgedAt).not.toBeNull()
    }
  })

  it('deletes the teams with their meta-evaluation', async () => {
    await prisma.evaluation.delete({ where: { id: metaId } })
    expect(
      await prisma.evaluation.count({ where: { parentEvaluationId: metaId } }),
    ).toBe(0)
  })
})
