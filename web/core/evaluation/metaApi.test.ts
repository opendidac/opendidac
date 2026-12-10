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
import { MetaEvaluationError } from './meta'
import { queryParam, respondWithMetaAction } from './metaApi'

const response = () => {
  const res: any = {}
  res.status = vi.fn(() => res)
  res.json = vi.fn(() => res)
  return res
}

// runs the action with a stand-in transaction client
const context = () =>
  ({
    prisma: { $transaction: vi.fn(async (action) => action('tx')) },
    user: {},
  }) as any

describe('queryParam', () => {
  it('reads a single string parameter only', () => {
    const req = { query: { teamId: 't1', ids: ['a', 'b'], empty: '' } } as any
    expect(queryParam(req, 'teamId')).toBe('t1')
    expect(queryParam(req, 'ids')).toBeNull()
    expect(queryParam(req, 'empty')).toBeNull()
    expect(queryParam(req, 'missing')).toBeNull()
  })
})

describe('respondWithMetaAction', () => {
  it('answers with the result of the action, run in a transaction', async () => {
    const res = response()
    const action = vi.fn(async () => ({ id: 'team' }))
    await respondWithMetaAction(res, context(), action, 201)

    expect(action).toHaveBeenCalledWith('tx')
    expect(res.status).toHaveBeenCalledWith(201)
    expect(res.json).toHaveBeenCalledWith({ id: 'team' })
  })

  it('answers with the status, code and details of a broken rule', async () => {
    const res = response()
    await respondWithMetaAction(res, context(), async () => {
      throw new MetaEvaluationError(
        'MEMBER_IN_ANOTHER_TEAM',
        'Some students already belong to another team',
        ['carol@heig-vd.ch (Team 3)'],
      )
    })

    expect(res.status).toHaveBeenCalledWith(409)
    expect(res.json).toHaveBeenCalledWith({
      code: 'MEMBER_IN_ANOTHER_TEAM',
      message: 'Some students already belong to another team',
      details: ['carol@heig-vd.ch (Team 3)'],
    })
  })

  it('hides other errors behind a 500', async () => {
    const res = response()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await respondWithMetaAction(res, context(), async () => {
      throw new Error('connection lost')
    })

    expect(res.status).toHaveBeenCalledWith(500)
    expect(res.json).toHaveBeenCalledWith({
      message: 'Meta-evaluation action failed',
    })
  })
})
