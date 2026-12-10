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

import { describe, it, expect, vi } from 'vitest'
import {
  EvaluationKind,
  EvaluationPhase,
  UserOnEvaluationAccessMode,
} from '@prisma/client'
import {
  MetaEvaluationError,
  areMembersEditable,
  copyTeamComposition,
  createTeam,
  deleteTeam,
  findStudentTeamOrDeny,
  findMembersInOtherTeams,
  findReadinessProblems,
  isCompositionEditable,
  normalizeMembers,
  normalizeTeamDomain,
  normalizeTeamLabel,
  pickSharedSettings,
  propagateSharedSettings,
  resolveTeamForStudent,
  studentFacingLabel,
  toApiError,
  updateTeam,
  updateTeamsOf,
} from './meta'

const META = {
  id: 'meta',
  kind: EvaluationKind.META,
  phase: EvaluationPhase.COMPOSITION,
  groupId: 'group',
  createdByUserEmail: 'prof@heig-vd.ch',
  conditions: 'Closed book',
  status: 'ACTIVE',
  durationActive: true,
  durationHours: 1,
  durationMins: 30,
  startAt: null,
  endAt: null,
  consultationEnabled: true,
  showSolutionsWhenFinished: false,
  ipRestrictions: '10.0.0.0/8',
  desktopAppRequired: true,
}

const TEAMS = [
  {
    id: 'team-1',
    label: 'Team 1',
    accessList: ['alice@heig-vd.ch', 'bob@heig-vd.ch'],
  },
  { id: 'team-3', label: 'Team 3', accessList: ['carol@heig-vd.ch'] },
]

/**
 * A transaction client answering with the meta-evaluation above and the given
 * teams. Each test overrides what it needs.
 */
const fakeDb = (overrides: Record<string, unknown> = {}) => {
  const db = {
    evaluation: {
      findUnique: vi.fn(async () => META),
      findFirst: vi.fn(async ({ where }) =>
        where.kind === EvaluationKind.TEAM
          ? { ...TEAMS.find(({ id }) => id === where.id), phase: META.phase }
          : null,
      ),
      findMany: vi.fn(async ({ where }) =>
        TEAMS.filter(({ id }) => !where.id || id !== where.id.not),
      ),
      create: vi.fn(async ({ data }) => ({ id: 'new-team', ...data })),
      update: vi.fn(async ({ data }) => data),
      updateMany: vi.fn(async () => ({ count: TEAMS.length })),
      delete: vi.fn(async () => ({})),
    },
    userOnEvaluation: {
      findMany: vi.fn(async () => []),
      count: vi.fn(async () => 0),
    },
    userOnEvaluationDeniedAccessAttempt: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
      upsert: vi.fn(async () => ({})),
    },
    evaluationToQuestion: {
      findMany: vi.fn(async () => []),
      deleteMany: vi.fn(async () => ({ count: 0 })),
      createMany: vi.fn(async () => ({ count: 0 })),
    },
    question: {
      deleteMany: vi.fn(async () => ({ count: 0 })),
    },
  }
  for (const [model, methods] of Object.entries(overrides)) {
    Object.assign(db[model as keyof typeof db], methods)
  }
  return db as never
}

const rejection = (promise: Promise<unknown>) =>
  promise.then(
    () => {
      throw new Error('expected a MetaEvaluationError')
    },
    (error: unknown) => error as MetaEvaluationError,
  )

describe('normalizeMembers', () => {
  it('trims, lower-cases and removes duplicates', () => {
    expect(
      normalizeMembers([' Alice@HEIG-VD.ch', 'alice@heig-vd.ch', 'bob@a.ch']),
    ).toEqual(['alice@heig-vd.ch', 'bob@a.ch'])
  })

  it('names the entries that are not email addresses', () => {
    expect(() => normalizeMembers(['alice@heig-vd.ch', 'bob', 42])).toThrow(
      expect.objectContaining({
        code: 'INVALID_EMAILS',
        status: 400,
        details: ['bob', '42'],
      }),
    )
  })

  it('refuses something that is not a list', () => {
    expect(() => normalizeMembers('alice@heig-vd.ch')).toThrow(
      MetaEvaluationError,
    )
  })
})

describe('team label and domain', () => {
  it('requires a label', () => {
    expect(normalizeTeamLabel('  Team 1 ')).toBe('Team 1')
    expect(() => normalizeTeamLabel('   ')).toThrow(
      expect.objectContaining({ code: 'INVALID_LABEL' }),
    )
  })

  it('stores an empty domain as no domain', () => {
    expect(normalizeTeamDomain(' Functional programming ')).toBe(
      'Functional programming',
    )
    expect(normalizeTeamDomain('  ')).toBeNull()
    expect(normalizeTeamDomain(undefined)).toBeNull()
  })
})

describe('findMembersInOtherTeams', () => {
  it('names the students already in another team, with that team', () => {
    const otherTeams = TEAMS.map(({ id, label, accessList }) => ({
      id,
      label,
      members: accessList,
    }))
    expect(
      findMembersInOtherTeams(
        ['dave@heig-vd.ch', 'carol@heig-vd.ch'],
        otherTeams,
      ),
    ).toEqual(['carol@heig-vd.ch (Team 3)'])
  })
})

describe('pickSharedSettings', () => {
  it('keeps the shared settings only', () => {
    const settings = pickSharedSettings(META)
    expect(settings).toMatchObject({
      conditions: 'Closed book',
      durationHours: 1,
      durationMins: 30,
      ipRestrictions: '10.0.0.0/8',
      desktopAppRequired: true,
    })
    expect(settings).not.toHaveProperty('groupId')
    expect(settings).not.toHaveProperty('phase')
  })
})

describe('isCompositionEditable', () => {
  it('locks the composition once the questions are copied at registration', () => {
    expect(isCompositionEditable(EvaluationPhase.COMPOSITION)).toBe(true)
    expect(isCompositionEditable(EvaluationPhase.REGISTRATION)).toBe(false)
    expect(isCompositionEditable(EvaluationPhase.IN_PROGRESS)).toBe(false)
  })
})

describe('areMembersEditable', () => {
  it('lets members change until the end of the in-progress phase', () => {
    expect(areMembersEditable(EvaluationPhase.IN_PROGRESS)).toBe(true)
    expect(areMembersEditable(EvaluationPhase.GRADING)).toBe(false)
  })
})

describe('toApiError', () => {
  it('answers with the status, code and details of the rule', () => {
    expect(
      toApiError(new MetaEvaluationError('INVALID_EMAILS', 'Invalid', ['bob'])),
    ).toEqual({
      status: 400,
      body: { code: 'INVALID_EMAILS', message: 'Invalid', details: ['bob'] },
    })
  })

  it('leaves other errors to the caller', () => {
    expect(toApiError(new Error('database down'))).toBeNull()
  })
})

describe('findReadinessProblems', () => {
  it('needs at least one team', () => {
    expect(findReadinessProblems([])).toEqual([
      'The meta-evaluation has no team',
    ])
  })

  it('needs members and questions in every team', () => {
    expect(
      findReadinessProblems([
        { label: 'Team 1', memberCount: 2, questionCount: 3 },
        { label: 'Team 2', memberCount: 0, questionCount: 0 },
      ]),
    ).toEqual(['Team "Team 2" has no member', 'Team "Team 2" has no question'])
  })
})

describe('createTeam', () => {
  it('creates a team evaluation with the settings and phase of its meta-evaluation', async () => {
    const db = fakeDb()
    await createTeam(db, 'meta', {
      label: 'Team 4',
      domain: 'Functional programming',
      members: ['Dave@heig-vd.ch', 'erin@heig-vd.ch'],
    })

    const { data } = (db as any).evaluation.create.mock.calls[0][0]
    expect(data).toMatchObject({
      kind: EvaluationKind.TEAM,
      phase: EvaluationPhase.COMPOSITION,
      label: 'Team 4',
      teamDomain: 'Functional programming',
      accessMode: UserOnEvaluationAccessMode.LINK_AND_ACCESS_LIST,
      accessList: ['dave@heig-vd.ch', 'erin@heig-vd.ch'],
      pin: null,
      groupId: 'group',
      parentEvaluationId: 'meta',
      conditions: 'Closed book',
      desktopAppRequired: true,
    })
  })

  it('refuses a student who already belongs to another team', async () => {
    const db = fakeDb()
    const error = await rejection(
      createTeam(db, 'meta', {
        label: 'Team 4',
        members: ['carol@heig-vd.ch'],
      }),
    )
    expect(error).toMatchObject({
      code: 'MEMBER_IN_ANOTHER_TEAM',
      status: 409,
      details: ['carol@heig-vd.ch (Team 3)'],
    })
    expect((db as any).evaluation.create).not.toHaveBeenCalled()
  })

  it('refuses a label already used by a team of the meta-evaluation', async () => {
    const db = fakeDb({
      evaluation: { findFirst: vi.fn(async () => ({ id: 'team-1' })) },
    })
    const error = await rejection(
      createTeam(db, 'meta', { label: 'Team 1', members: [] }),
    )
    expect(error.code).toBe('DUPLICATE_LABEL')
  })

  it('refuses a new team once the questions of the teams are copied', async () => {
    const db = fakeDb({
      evaluation: {
        findUnique: vi.fn(async () => ({
          ...META,
          phase: EvaluationPhase.REGISTRATION,
        })),
      },
    })
    const error = await rejection(createTeam(db, 'meta', { label: 'Team 4' }))
    expect(error.code).toBe('TEAMS_LOCKED')
  })

  it('refuses an evaluation that is not a meta-evaluation', async () => {
    const db = fakeDb({
      evaluation: {
        findUnique: vi.fn(async () => ({
          ...META,
          kind: EvaluationKind.STANDARD,
        })),
      },
    })
    const error = await rejection(createTeam(db, 'meta', { label: 'Team 4' }))
    expect(error.code).toBe('NOT_A_META_EVALUATION')
  })
})

describe('updateTeam', () => {
  it('lets a team keep its own members', async () => {
    const db = fakeDb()
    await updateTeam(db, 'meta', 'team-1', {
      members: ['alice@heig-vd.ch', 'bob@heig-vd.ch', 'dave@heig-vd.ch'],
    })

    expect((db as any).evaluation.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'team-1' },
        data: {
          accessList: ['alice@heig-vd.ch', 'bob@heig-vd.ch', 'dave@heig-vd.ch'],
        },
      }),
    )
  })

  it('clears the denied attempts of the students added to the team', async () => {
    const db = fakeDb()
    await updateTeam(db, 'meta', 'team-3', {
      members: ['carol@heig-vd.ch', 'dave@heig-vd.ch'],
    })

    expect(
      (db as any).userOnEvaluationDeniedAccessAttempt.deleteMany,
    ).toHaveBeenCalledWith({
      where: {
        evaluationId: 'meta',
        userEmail: { in: ['carol@heig-vd.ch', 'dave@heig-vd.ch'] },
      },
    })
  })

  it('keeps a student who already joined the team', async () => {
    const db = fakeDb({
      userOnEvaluation: {
        findMany: vi.fn(async () => [{ userEmail: 'bob@heig-vd.ch' }]),
      },
    })
    const error = await rejection(
      updateTeam(db, 'meta', 'team-1', { members: ['alice@heig-vd.ch'] }),
    )
    expect(error).toMatchObject({
      code: 'MEMBER_ALREADY_JOINED',
      details: ['bob@heig-vd.ch'],
    })
    expect((db as any).evaluation.update).not.toHaveBeenCalled()
  })
})

describe('updateTeam once graded', () => {
  it('keeps the members but lets the label and domain change', async () => {
    const db = fakeDb({
      evaluation: {
        findUnique: vi.fn(async () => ({
          ...META,
          phase: EvaluationPhase.GRADING,
        })),
      },
    })
    const error = await rejection(
      updateTeam(db, 'meta', 'team-1', { members: ['alice@heig-vd.ch'] }),
    )
    expect(error.code).toBe('MEMBERS_LOCKED')

    await updateTeam(db, 'meta', 'team-1', { domain: 'Constraints' })
    expect((db as any).evaluation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { teamDomain: 'Constraints' } }),
    )
  })
})

describe('deleteTeam', () => {
  it('deletes the team with the questions it owns', async () => {
    const db = fakeDb({
      evaluationToQuestion: {
        findMany: vi.fn(async () => [{ questionId: 'q-copy' }]),
      },
    })
    await deleteTeam(db, 'meta', 'team-1')

    expect((db as any).question.deleteMany).toHaveBeenCalledWith({
      where: { id: { in: ['q-copy'] } },
    })
    expect((db as any).evaluation.delete).toHaveBeenCalledWith({
      where: { id: 'team-1' },
    })
  })

  it('keeps a team that students already joined', async () => {
    const db = fakeDb({ userOnEvaluation: { count: vi.fn(async () => 2) } })
    const error = await rejection(deleteTeam(db, 'meta', 'team-1'))
    expect(error.code).toBe('TEAM_HAS_PARTICIPANTS')
    expect((db as any).evaluation.delete).not.toHaveBeenCalled()
  })
})

describe('resolveTeamForStudent', () => {
  it('finds the team of a student, whatever the case of their email', async () => {
    await expect(
      resolveTeamForStudent(fakeDb(), 'meta', 'Carol@HEIG-VD.ch'),
    ).resolves.toEqual({ id: 'team-3', label: 'Team 3' })
  })

  it('answers null for a student in no team', async () => {
    await expect(
      resolveTeamForStudent(fakeDb(), 'meta', 'mallory@heig-vd.ch'),
    ).resolves.toBeNull()
  })
})

describe('propagateSharedSettings', () => {
  it('applies the shared settings to every team of the meta-evaluation', async () => {
    const db = fakeDb()
    await propagateSharedSettings(db, 'meta')

    const { where, data } = (db as any).evaluation.updateMany.mock.calls[0][0]
    expect(where).toEqual({
      parentEvaluationId: 'meta',
      kind: EvaluationKind.TEAM,
    })
    expect(data).toEqual(pickSharedSettings(META))
  })
})

describe('copyTeamComposition', () => {
  it('replaces the composition of the target team', async () => {
    const links = [
      {
        questionId: 'q1',
        points: 4,
        gradingPoints: 4,
        order: 0,
        title: 'Monads',
        addendum: null,
      },
    ]
    const db = fakeDb({
      evaluationToQuestion: { findMany: vi.fn(async () => links) },
    })

    await expect(
      copyTeamComposition(db, 'meta', 'team-3', 'team-1'),
    ).resolves.toBe(1)
    expect((db as any).evaluationToQuestion.deleteMany).toHaveBeenCalledWith({
      where: { evaluationId: 'team-1' },
    })
    expect((db as any).evaluationToQuestion.createMany).toHaveBeenCalledWith({
      data: [{ ...links[0], evaluationId: 'team-1' }],
    })
  })

  it('refuses once the questions of the teams are copied', async () => {
    const db = fakeDb({
      evaluation: {
        findUnique: vi.fn(async () => ({
          ...META,
          phase: EvaluationPhase.REGISTRATION,
        })),
      },
    })
    const error = await rejection(
      copyTeamComposition(db, 'meta', 'team-3', 'team-1'),
    )
    expect(error.code).toBe('COMPOSITION_LOCKED')
    expect((db as any).evaluationToQuestion.deleteMany).not.toHaveBeenCalled()
  })
})

describe('updateTeamsOf', () => {
  it('applies the change to the teams of the evaluation only', async () => {
    const db = fakeDb()
    await updateTeamsOf(db, 'meta', { archivalPhase: 'ARCHIVED' })

    expect((db as any).evaluation.updateMany).toHaveBeenCalledWith({
      where: { parentEvaluationId: 'meta', kind: EvaluationKind.TEAM },
      data: { archivalPhase: 'ARCHIVED' },
    })
  })
})

describe('studentFacingLabel', () => {
  it('shows a team under the label of its meta-evaluation', () => {
    expect(
      studentFacingLabel({
        label: 'Team 3',
        parentEvaluation: { label: 'PRG3 project check' },
      }),
    ).toBe('PRG3 project check')
    expect(studentFacingLabel({ label: 'Exam', parentEvaluation: null })).toBe(
      'Exam',
    )
  })
})

describe('findStudentTeamOrDeny', () => {
  it('sends a student to their team', async () => {
    const db = fakeDb()
    await expect(
      findStudentTeamOrDeny(db, 'meta', 'carol@heig-vd.ch'),
    ).resolves.toBe('team-3')
    expect(
      (db as any).userOnEvaluationDeniedAccessAttempt.upsert,
    ).not.toHaveBeenCalled()
  })

  it('records a student in no team as denied on the meta-evaluation', async () => {
    const db = fakeDb()
    await expect(
      findStudentTeamOrDeny(db, 'meta', 'mallory@heig-vd.ch'),
    ).resolves.toBeNull()
    expect(
      (db as any).userOnEvaluationDeniedAccessAttempt.upsert,
    ).toHaveBeenCalledWith({
      where: {
        userEmail_evaluationId: {
          userEmail: 'mallory@heig-vd.ch',
          evaluationId: 'meta',
        },
      },
      update: {},
      create: { userEmail: 'mallory@heig-vd.ch', evaluationId: 'meta' },
    })
  })
})
