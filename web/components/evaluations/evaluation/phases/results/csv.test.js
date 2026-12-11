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
import {
  cell,
  metaResultsRows,
  numberCell,
  resultsFileName,
  toCsv,
} from './csv'

describe('csv cells', () => {
  it('quotes cells and writes decimals with a comma for Excel', () => {
    expect(cell('Say "hi"')).toBe('"Say ""hi"""')
    expect(numberCell(22.5)).toBe('"22,5"')
    expect(numberCell('-')).toBe('"-"')
  })

  it('writes a file Excel opens with its accents', () => {
    expect(
      toCsv([
        ['"a"', '"b"'],
        ['"c"', '"d"'],
      ]),
    ).toBe('\uFEFF' + '"a";"b"\r\n"c";"d"\r\n')
  })

  it('names the file after the evaluation', () => {
    expect(resultsFileName({ id: 'e1', label: 'PRG3 Check' })).toBe(
      'evaluation-e1-prg3_check-results.csv',
    )
  })
})

describe('metaResultsRows', () => {
  it('writes one row per student with their team, up to the largest composition', () => {
    const rows = metaResultsRows([
      {
        label: 'Team 1',
        teamDomain: 'Constraint programming',
        questionCount: 2,
        totalPoints: 8,
        students: [
          {
            name: 'Alice',
            email: 'alice@heig-vd.ch',
            successRate: 75,
            obtainedPoints: 6,
            pointsByQuestion: [4, 2],
          },
        ],
      },
      {
        label: 'Team 3',
        teamDomain: null,
        questionCount: 1,
        totalPoints: 4,
        students: [
          {
            name: null,
            email: 'carol@heig-vd.ch',
            successRate: 0,
            obtainedPoints: 0,
            pointsByQuestion: [null],
          },
        ],
      },
    ])

    expect(rows).toEqual([
      [
        '"Team"',
        '"Domain"',
        '"Name"',
        '"Email"',
        '"Success Rate"',
        '"Total Points"',
        '"Obtained Points"',
        '"Q1"',
        '"Q2"',
      ],
      [
        '"Team 1"',
        '"Constraint programming"',
        '"Alice"',
        '"alice@heig-vd.ch"',
        '"75 %"',
        '"8"',
        '"6"',
        '"4"',
        '"2"',
      ],
      [
        '"Team 3"',
        '""',
        '""',
        '"carol@heig-vd.ch"',
        '"0 %"',
        '"4"',
        '"0"',
        '"-"',
        '""',
      ],
    ])
  })
})
