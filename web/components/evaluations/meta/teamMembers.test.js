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
  describeTeamError,
  formatMemberEmails,
  parseMemberEmails,
} from './teamMembers'

describe('parseMemberEmails', () => {
  it('reads emails whatever separates them', () => {
    expect(
      parseMemberEmails(
        'Alice@HEIG-VD.ch, bob@heig-vd.ch\nCarol Doe <carol@heig-vd.ch>; alice@heig-vd.ch',
      ),
    ).toEqual(['alice@heig-vd.ch', 'bob@heig-vd.ch', 'carol@heig-vd.ch'])
  })

  it('reads nothing from an empty text', () => {
    expect(parseMemberEmails('')).toEqual([])
    expect(parseMemberEmails(undefined)).toEqual([])
  })
})

describe('formatMemberEmails', () => {
  it('writes one member per line', () => {
    expect(formatMemberEmails(['a@b.ch', 'c@d.ch'])).toBe('a@b.ch\nc@d.ch')
    expect(formatMemberEmails(undefined)).toBe('')
  })
})

describe('describeTeamError', () => {
  it('names what the professor has to fix', () => {
    expect(
      describeTeamError({
        message: 'Some students already belong to another team',
        details: ['carol@heig-vd.ch (Team 3)'],
      }),
    ).toBe(
      'Some students already belong to another team: carol@heig-vd.ch (Team 3)',
    )
    expect(describeTeamError(undefined)).toBe('The team could not be saved')
  })
})
