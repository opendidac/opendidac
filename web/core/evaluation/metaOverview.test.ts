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

import { describe, it, expect } from 'vitest'
import { overallCompletion, summarizeTeam } from './metaOverview'

const answer = (
  userEmail: string,
  status: string,
  grading?: { pointsObtained: number; signedByUserEmail: string | null },
) => ({ userEmail, status, studentGrading: grading ?? null })

const TEAM = {
  id: 'team-4',
  label: 'Team 4',
  teamDomain: 'Functional programming',
  accessList: ['dave@heig-vd.ch', 'erin@heig-vd.ch'],
  students: [
    {
      status: 'FINISHED',
      user: { name: 'Dave', email: 'dave@heig-vd.ch' },
    },
    {
      status: 'IN_PROGRESS',
      user: { name: 'Erin', email: 'erin@heig-vd.ch' },
    },
  ],
  evaluationToQuestions: [
    {
      order: 0,
      points: 4,
      question: {
        studentAnswer: [
          answer('dave@heig-vd.ch', 'SUBMITTED', {
            pointsObtained: 3,
            signedByUserEmail: 'prof@heig-vd.ch',
          }),
          answer('erin@heig-vd.ch', 'IN_PROGRESS', {
            pointsObtained: 1,
            signedByUserEmail: null,
          }),
        ],
      },
    },
    {
      order: 1,
      points: 6,
      question: {
        studentAnswer: [
          answer('dave@heig-vd.ch', 'SUBMITTED', {
            pointsObtained: 6,
            signedByUserEmail: 'prof@heig-vd.ch',
          }),
          answer('erin@heig-vd.ch', 'MISSING'),
        ],
      },
    },
  ],
} as any

describe('summarizeTeam', () => {
  it('counts the answers and gradings of the team', () => {
    const summary = summarizeTeam(TEAM)
    expect(summary).toMatchObject({
      id: 'team-4',
      label: 'Team 4',
      teamDomain: 'Functional programming',
      memberCount: 2,
      participantCount: 2,
      finishedCount: 1,
      questionCount: 2,
      totalPoints: 10,
      answers: {
        total: 4,
        missing: 1,
        inProgress: 1,
        submitted: 2,
        answered: 3,
      },
      grading: { total: 4, signed: 2, awardedPoints: 9, maxPointsSigned: 10 },
    })
  })

  it('gives the points of each student, question by question', () => {
    const [dave, erin] = summarizeTeam(TEAM).students
    expect(dave).toEqual({
      name: 'Dave',
      email: 'dave@heig-vd.ch',
      finished: true,
      obtainedPoints: 9,
      successRate: 90,
      pointsByQuestion: [3, 6],
    })
    // an answer without grading counts no point, as on the results page
    expect(erin).toMatchObject({
      finished: false,
      obtainedPoints: 1,
      successRate: 10,
      pointsByQuestion: [1, null],
    })
  })
})

describe('overallCompletion', () => {
  it('adds up the teams', () => {
    const summary = summarizeTeam(TEAM)
    const empty = summarizeTeam({
      ...TEAM,
      id: 'team-5',
      students: [],
      evaluationToQuestions: [],
    })
    expect(overallCompletion([summary, empty])).toEqual({
      answered: 75,
      graded: 50,
    })
    expect(overallCompletion([])).toEqual({ answered: 0, graded: 0 })
  })
})
