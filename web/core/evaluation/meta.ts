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
 * Meta-evaluations
 *
 * A META evaluation runs one TEAM evaluation per student team, at the same
 * time and with the same settings. Each team evaluation is a regular
 * evaluation (composition, grading, consultation, exports) whose access list
 * holds the members of the team. The meta-evaluation owns the join link, the
 * PIN, the shared settings and the phase, and hands them down to its teams.
 */

import {
  EvaluationKind,
  EvaluationPhase,
  Prisma,
  QuestionSource,
  UserOnEvaluationAccessMode,
} from '@prisma/client'
import { phaseGT } from '@/core/phase'

type Db = Prisma.TransactionClient

const EMAIL_PATTERN = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/

/**
 * Settings decided once on the meta-evaluation and applied to every team.
 * Label, access mode and access list stay specific to each team.
 */
export const SHARED_SETTINGS_FIELDS = [
  'conditions',
  'status',
  'durationActive',
  'durationHours',
  'durationMins',
  'startAt',
  'endAt',
  'consultationEnabled',
  'showSolutionsWhenFinished',
  'ipRestrictions',
  'desktopAppRequired',
] as const

export type SharedSettingsField = (typeof SHARED_SETTINGS_FIELDS)[number]

export type SharedSettings = Pick<
  Prisma.EvaluationUncheckedCreateInput,
  SharedSettingsField
>

export type MetaEvaluationErrorCode =
  | 'NOT_FOUND'
  | 'NOT_A_META_EVALUATION'
  | 'INVALID_LABEL'
  | 'DUPLICATE_LABEL'
  | 'INVALID_EMAILS'
  | 'MEMBER_IN_ANOTHER_TEAM'
  | 'MEMBER_ALREADY_JOINED'
  | 'TEAM_HAS_PARTICIPANTS'
  | 'COMPOSITION_LOCKED'
  | 'TEAMS_LOCKED'
  | 'MEMBERS_LOCKED'

const HTTP_STATUS: Record<MetaEvaluationErrorCode, number> = {
  NOT_FOUND: 404,
  NOT_A_META_EVALUATION: 400,
  INVALID_LABEL: 400,
  DUPLICATE_LABEL: 409,
  INVALID_EMAILS: 400,
  MEMBER_IN_ANOTHER_TEAM: 409,
  MEMBER_ALREADY_JOINED: 409,
  TEAM_HAS_PARTICIPANTS: 409,
  COMPOSITION_LOCKED: 409,
  TEAMS_LOCKED: 409,
  MEMBERS_LOCKED: 409,
}

/**
 * Raised by the meta-evaluation rules. Carries the http status the API
 * answers with, and the emails or labels the professor has to fix.
 */
export class MetaEvaluationError extends Error {
  readonly code: MetaEvaluationErrorCode
  readonly status: number
  readonly details: string[]

  constructor(
    code: MetaEvaluationErrorCode,
    message: string,
    details: string[] = [],
  ) {
    super(message)
    this.name = 'MetaEvaluationError'
    this.code = code
    this.status = HTTP_STATUS[code]
    this.details = details
  }
}

export interface TeamInput {
  label?: string
  domain?: string | null
  members?: string[]
}

export interface TeamMembership {
  id: string
  label: string
  members: string[]
}

/* --------------------------------------------------------------------------
 * PURE RULES
 * -------------------------------------------------------------------------- */

export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase()

/**
 * Normalizes a list of member emails: trimmed, lower-cased, without
 * duplicates, in the order given. Throws with the entries that are not
 * email addresses.
 */
export const normalizeMembers = (members: unknown): string[] => {
  if (!Array.isArray(members)) {
    throw new MetaEvaluationError(
      'INVALID_EMAILS',
      'Members must be a list of email addresses',
    )
  }

  const invalid = members.filter(
    (member) =>
      typeof member !== 'string' || !EMAIL_PATTERN.test(normalizeEmail(member)),
  )
  if (invalid.length > 0) {
    throw new MetaEvaluationError(
      'INVALID_EMAILS',
      'Some members are not valid email addresses',
      invalid.map(String),
    )
  }

  return [...new Set((members as string[]).map(normalizeEmail))]
}

export const normalizeTeamLabel = (label: unknown): string => {
  const normalized = typeof label === 'string' ? label.trim() : ''
  if (normalized.length === 0) {
    throw new MetaEvaluationError('INVALID_LABEL', 'A team needs a label')
  }
  return normalized
}

export const normalizeTeamDomain = (domain: unknown): string | null => {
  if (typeof domain !== 'string') return null
  const normalized = domain.trim()
  return normalized.length > 0 ? normalized : null
}

/**
 * Lists the members of a team that already belong to one of the other teams.
 * A student belongs to a single team, since joining the meta-evaluation sends
 * them to their team's evaluation.
 */
export const findMembersInOtherTeams = (
  members: string[],
  otherTeams: TeamMembership[],
): string[] => {
  const taken = new Map<string, string>()
  for (const team of otherTeams) {
    for (const email of team.members) {
      taken.set(normalizeEmail(email), team.label)
    }
  }
  return members
    .filter((email) => taken.has(email))
    .map((email) => `${email} (${taken.get(email)})`)
}

/**
 * Reads the members of a team from its access list, stored as JSON.
 */
export const membersOf = (accessList: Prisma.JsonValue | null): string[] =>
  Array.isArray(accessList)
    ? accessList.filter((email): email is string => typeof email === 'string')
    : []

/**
 * Copies the shared settings of the meta-evaluation.
 */
export const pickSharedSettings = (
  evaluation: Partial<Record<SharedSettingsField, unknown>>,
): SharedSettings => {
  const settings: Record<string, unknown> = {}
  for (const field of SHARED_SETTINGS_FIELDS) {
    if (evaluation[field] !== undefined) {
      settings[field] = evaluation[field]
    }
  }
  return settings as SharedSettings
}

/**
 * The composition of a team can change until its questions are copied, when
 * the meta-evaluation opens its registration.
 */
export const isCompositionEditable = (phase: EvaluationPhase): boolean =>
  !phaseGT(phase, EvaluationPhase.COMPOSITION)

/**
 * Members can change until the end of the in-progress phase, as the access
 * list of a regular evaluation, so that a forgotten student can be added
 * while the others answer.
 */
export const areMembersEditable = (phase: EvaluationPhase): boolean =>
  !phaseGT(phase, EvaluationPhase.IN_PROGRESS)

/**
 * Turns a meta-evaluation error into the answer of an API route. Other errors
 * are left to the caller.
 */
export const toApiError = (
  error: unknown,
): { status: number; body: Record<string, unknown> } | null =>
  error instanceof MetaEvaluationError
    ? {
        status: error.status,
        body: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      }
    : null

export interface TeamReadiness {
  label: string
  memberCount: number
  questionCount: number
}

/**
 * Lists what keeps a meta-evaluation from opening its registration: it needs
 * at least one team, and every team at least one member and one question.
 */
export const findReadinessProblems = (teams: TeamReadiness[]): string[] => {
  if (teams.length === 0) {
    return ['The meta-evaluation has no team']
  }
  const problems: string[] = []
  for (const team of teams) {
    if (team.memberCount === 0) {
      problems.push(`Team "${team.label}" has no member`)
    }
    if (team.questionCount === 0) {
      problems.push(`Team "${team.label}" has no question`)
    }
  }
  return problems
}

/* --------------------------------------------------------------------------
 * DATABASE OPERATIONS
 * Each one expects a transaction client, so that callers keep the
 * meta-evaluation and its teams consistent.
 * -------------------------------------------------------------------------- */

const META_SELECT = {
  id: true,
  kind: true,
  phase: true,
  groupId: true,
  createdByUserEmail: true,
  conditions: true,
  status: true,
  durationActive: true,
  durationHours: true,
  durationMins: true,
  startAt: true,
  endAt: true,
  consultationEnabled: true,
  showSolutionsWhenFinished: true,
  ipRestrictions: true,
  desktopAppRequired: true,
} as const satisfies Prisma.EvaluationSelect & Record<SharedSettingsField, true>

const TEAM_SELECT = {
  id: true,
  label: true,
  teamDomain: true,
  accessList: true,
  phase: true,
  parentEvaluationId: true,
} as const

export const getMetaEvaluation = async (db: Db, metaEvaluationId: string) => {
  const evaluation = await db.evaluation.findUnique({
    where: { id: metaEvaluationId },
    select: META_SELECT,
  })
  if (!evaluation) {
    throw new MetaEvaluationError('NOT_FOUND', 'Meta-evaluation not found')
  }
  if (evaluation.kind !== EvaluationKind.META) {
    throw new MetaEvaluationError(
      'NOT_A_META_EVALUATION',
      'This evaluation is not a meta-evaluation',
    )
  }
  return evaluation
}

const getTeam = async (db: Db, metaEvaluationId: string, teamId: string) => {
  const team = await db.evaluation.findFirst({
    where: {
      id: teamId,
      kind: EvaluationKind.TEAM,
      parentEvaluationId: metaEvaluationId,
    },
    select: TEAM_SELECT,
  })
  if (!team) {
    throw new MetaEvaluationError('NOT_FOUND', 'Team not found')
  }
  return team
}

/**
 * Teams are added or removed while the compositions can still change: a team
 * added later would have no question.
 */
const assertTeamsEditable = (phase: EvaluationPhase) => {
  if (!isCompositionEditable(phase)) {
    throw new MetaEvaluationError(
      'TEAMS_LOCKED',
      'Teams can no longer be added or removed',
    )
  }
}

const getOtherTeamsMembership = async (
  db: Db,
  metaEvaluationId: string,
  excludedTeamId?: string,
): Promise<TeamMembership[]> => {
  const teams = await db.evaluation.findMany({
    where: {
      parentEvaluationId: metaEvaluationId,
      kind: EvaluationKind.TEAM,
      ...(excludedTeamId ? { id: { not: excludedTeamId } } : {}),
    },
    select: { id: true, label: true, accessList: true },
  })
  return teams.map((team) => ({
    id: team.id,
    label: team.label ?? '',
    members: membersOf(team.accessList),
  }))
}

const assertMembersFree = async (
  db: Db,
  metaEvaluationId: string,
  members: string[],
  excludedTeamId?: string,
) => {
  const otherTeams = await getOtherTeamsMembership(
    db,
    metaEvaluationId,
    excludedTeamId,
  )
  const conflicts = findMembersInOtherTeams(members, otherTeams)
  if (conflicts.length > 0) {
    throw new MetaEvaluationError(
      'MEMBER_IN_ANOTHER_TEAM',
      'Some students already belong to another team',
      conflicts,
    )
  }
}

const assertLabelFree = async (
  db: Db,
  metaEvaluationId: string,
  label: string,
  excludedTeamId?: string,
) => {
  const existing = await db.evaluation.findFirst({
    where: {
      parentEvaluationId: metaEvaluationId,
      label,
      ...(excludedTeamId ? { id: { not: excludedTeamId } } : {}),
    },
    select: { id: true },
  })
  if (existing) {
    throw new MetaEvaluationError(
      'DUPLICATE_LABEL',
      `A team is already called "${label}"`,
    )
  }
}

/**
 * Lists the teams of a meta-evaluation, with their members and the size of
 * their composition and attendance.
 */
export const listTeams = async (db: Db, metaEvaluationId: string) => {
  await getMetaEvaluation(db, metaEvaluationId)
  const teams = await db.evaluation.findMany({
    where: {
      parentEvaluationId: metaEvaluationId,
      kind: EvaluationKind.TEAM,
    },
    select: {
      ...TEAM_SELECT,
      _count: { select: { evaluationToQuestions: true, students: true } },
    },
    orderBy: { label: 'asc' },
  })
  return teams.map(({ accessList, _count, ...team }) => ({
    ...team,
    members: membersOf(accessList),
    questionCount: _count.evaluationToQuestions,
    participantCount: _count.students,
  }))
}

/**
 * Creates the evaluation of a team, with the shared settings and the phase of
 * its meta-evaluation. A team evaluation has no PIN: students join through the
 * meta-evaluation.
 */
export const createTeam = async (
  db: Db,
  metaEvaluationId: string,
  input: TeamInput,
) => {
  const meta = await getMetaEvaluation(db, metaEvaluationId)
  assertTeamsEditable(meta.phase)
  const label = normalizeTeamLabel(input.label)
  const members = normalizeMembers(input.members ?? [])

  await assertLabelFree(db, metaEvaluationId, label)
  await assertMembersFree(db, metaEvaluationId, members)

  return db.evaluation.create({
    data: {
      ...pickSharedSettings(meta),
      kind: EvaluationKind.TEAM,
      phase: meta.phase,
      label,
      teamDomain: normalizeTeamDomain(input.domain),
      accessMode: UserOnEvaluationAccessMode.LINK_AND_ACCESS_LIST,
      accessList: members,
      pin: null,
      groupId: meta.groupId,
      createdByUserEmail: meta.createdByUserEmail,
      parentEvaluationId: meta.id,
    },
    select: TEAM_SELECT,
  })
}

/**
 * Updates the label, the domain or the members of a team. A student who has
 * already joined the team's evaluation stays in it, since they may hold
 * answers.
 */
export const updateTeam = async (
  db: Db,
  metaEvaluationId: string,
  teamId: string,
  input: TeamInput,
) => {
  const meta = await getMetaEvaluation(db, metaEvaluationId)
  const team = await getTeam(db, metaEvaluationId, teamId)

  const data: Prisma.EvaluationUncheckedUpdateInput = {}

  if (input.label !== undefined) {
    const label = normalizeTeamLabel(input.label)
    await assertLabelFree(db, metaEvaluationId, label, teamId)
    data.label = label
  }

  if (input.domain !== undefined) {
    data.teamDomain = normalizeTeamDomain(input.domain)
  }

  if (input.members !== undefined) {
    if (!areMembersEditable(meta.phase)) {
      throw new MetaEvaluationError(
        'MEMBERS_LOCKED',
        'The members of the teams can no longer change',
      )
    }
    const members = normalizeMembers(input.members)
    await assertMembersFree(db, metaEvaluationId, members, teamId)

    const removed = membersOf(team.accessList).filter(
      (email) => !members.includes(normalizeEmail(email)),
    )
    if (removed.length > 0) {
      const joined = await db.userOnEvaluation.findMany({
        where: { evaluationId: teamId, userEmail: { in: removed } },
        select: { userEmail: true },
      })
      if (joined.length > 0) {
        throw new MetaEvaluationError(
          'MEMBER_ALREADY_JOINED',
          'Students who already joined the team cannot be removed from it',
          joined.map(({ userEmail }) => userEmail),
        )
      }
    }

    data.accessList = members

    // Students added to a team are no longer denied on the meta-evaluation
    await db.userOnEvaluationDeniedAccessAttempt.deleteMany({
      where: { evaluationId: metaEvaluationId, userEmail: { in: members } },
    })
  }

  return db.evaluation.update({
    where: { id: teamId },
    data,
    select: TEAM_SELECT,
  })
}

/**
 * Lists the questions owned by evaluations: copies made when they started,
 * which do not belong to the question bank. Deleting an evaluation does not
 * delete them through a cascade, the relation goes through
 * EvaluationToQuestion.
 */
export const findEvaluationOwnedQuestionIds = async (
  db: Db,
  evaluationIds: string[],
): Promise<string[]> => {
  const links = await db.evaluationToQuestion.findMany({
    where: {
      evaluationId: { in: evaluationIds },
      question: { source: { not: QuestionSource.BANK } },
    },
    select: { questionId: true },
  })
  return links.map(({ questionId }) => questionId)
}

/**
 * Deletes a team that no student has joined, with the questions it owns.
 */
export const deleteTeam = async (
  db: Db,
  metaEvaluationId: string,
  teamId: string,
) => {
  const meta = await getMetaEvaluation(db, metaEvaluationId)
  assertTeamsEditable(meta.phase)
  await getTeam(db, metaEvaluationId, teamId)

  const participantCount = await db.userOnEvaluation.count({
    where: { evaluationId: teamId },
  })
  if (participantCount > 0) {
    throw new MetaEvaluationError(
      'TEAM_HAS_PARTICIPANTS',
      'Students already joined this team, it cannot be deleted',
    )
  }

  const questionIds = await findEvaluationOwnedQuestionIds(db, [teamId])
  await db.question.deleteMany({ where: { id: { in: questionIds } } })
  await db.evaluation.delete({ where: { id: teamId } })
}

/**
 * Finds the team a student belongs to, or null when they belong to none.
 */
export const resolveTeamForStudent = async (
  db: Db,
  metaEvaluationId: string,
  studentEmail: string,
) => {
  const email = normalizeEmail(studentEmail)
  const teams = await getOtherTeamsMembership(db, metaEvaluationId)
  const team = teams.find(({ members }) =>
    members.some((member) => normalizeEmail(member) === email),
  )
  return team ? { id: team.id, label: team.label } : null
}

/**
 * Applies the shared settings of the meta-evaluation to all of its teams.
 */
export const propagateSharedSettings = async (
  db: Db,
  metaEvaluationId: string,
) => {
  const meta = await getMetaEvaluation(db, metaEvaluationId)
  await db.evaluation.updateMany({
    where: { parentEvaluationId: meta.id, kind: EvaluationKind.TEAM },
    data: pickSharedSettings(meta),
  })
}

/**
 * Replaces the composition of a team with the one of another team of the same
 * meta-evaluation, for teams working in the same domain. Both compositions
 * still point to bank questions, they are copied when the meta-evaluation
 * opens its registration.
 */
export const copyTeamComposition = async (
  db: Db,
  metaEvaluationId: string,
  sourceTeamId: string,
  targetTeamId: string,
) => {
  const meta = await getMetaEvaluation(db, metaEvaluationId)
  if (!isCompositionEditable(meta.phase)) {
    throw new MetaEvaluationError(
      'COMPOSITION_LOCKED',
      'The composition of the teams can no longer change',
    )
  }
  await getTeam(db, metaEvaluationId, sourceTeamId)
  await getTeam(db, metaEvaluationId, targetTeamId)

  const sourceLinks = await db.evaluationToQuestion.findMany({
    where: { evaluationId: sourceTeamId },
    select: {
      questionId: true,
      points: true,
      gradingPoints: true,
      order: true,
      title: true,
      addendum: true,
    },
    orderBy: { order: 'asc' },
  })

  await db.evaluationToQuestion.deleteMany({
    where: { evaluationId: targetTeamId },
  })
  await db.evaluationToQuestion.createMany({
    data: sourceLinks.map((link) => ({ ...link, evaluationId: targetTeamId })),
  })

  return sourceLinks.length
}

/**
 * Lists what keeps the teams of a meta-evaluation from opening registration.
 */
export const checkTeamsReadiness = async (
  db: Db,
  metaEvaluationId: string,
): Promise<string[]> => {
  const teams = await listTeams(db, metaEvaluationId)
  return findReadinessProblems(
    teams.map((team) => ({
      label: team.label ?? '',
      memberCount: team.members.length,
      questionCount: team.questionCount,
    })),
  )
}

/**
 * Applies the same change to the teams of an evaluation. Archival follows the
 * meta-evaluation: its teams are archived, kept or purged with it. Does
 * nothing for an evaluation without teams.
 */
export const updateTeamsOf = (
  db: Db,
  evaluationId: string,
  data: Prisma.EvaluationUpdateManyMutationInput,
) =>
  db.evaluation.updateMany({
    where: { parentEvaluationId: evaluationId, kind: EvaluationKind.TEAM },
    data,
  })

/* --------------------------------------------------------------------------
 * STUDENTS
 * -------------------------------------------------------------------------- */

/**
 * The label a student sees: a team is shown under the label of its
 * meta-evaluation, the team label and domain being for professors.
 */
export const studentFacingLabel = (evaluation: {
  label: string | null
  parentEvaluation?: { label: string | null } | null
}): string | null => evaluation.parentEvaluation?.label ?? evaluation.label

/**
 * Finds the team evaluation a student joins through a meta-evaluation. A
 * student in no team is recorded as denied on the meta-evaluation, where the
 * professors see them and can add them to a team.
 */
export const findStudentTeamOrDeny = async (
  db: Db,
  metaEvaluationId: string,
  studentEmail: string,
): Promise<string | null> => {
  const team = await resolveTeamForStudent(db, metaEvaluationId, studentEmail)
  if (team) {
    return team.id
  }
  await db.userOnEvaluationDeniedAccessAttempt.upsert({
    where: {
      userEmail_evaluationId: {
        userEmail: studentEmail,
        evaluationId: metaEvaluationId,
      },
    },
    update: {},
    create: { userEmail: studentEmail, evaluationId: metaEvaluationId },
  })
  return null
}

/**
 * The answer sent to a student who reached a meta-evaluation without a team,
 * the same as for a regular evaluation they are not in the access list of.
 */
export const NO_TEAM_RESPONSE = {
  type: 'info',
  id: 'access-list',
  message:
    'Your attempt to access this evaluation has been registered. Awaiting approval.',
} as const
