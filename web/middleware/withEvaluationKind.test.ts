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
import { EvaluationKind } from '@prisma/client'
import { withEvaluationKind } from './withEvaluationKind'

const response = () => {
  const res: any = {}
  res.status = vi.fn(() => res)
  res.json = vi.fn(() => res)
  return res
}

const context = (evaluation: { kind: EvaluationKind } | null) =>
  ({
    prisma: { evaluation: { findUnique: vi.fn(async () => evaluation) } },
    user: {},
  }) as any

const request = (evaluationId?: string) =>
  ({ query: evaluationId ? { evaluationId } : {} }) as any

describe('withEvaluationKind', () => {
  it('runs the handler on an allowed kind', async () => {
    const handler = vi.fn(async () => 'handled')
    const guarded = withEvaluationKind(handler, [EvaluationKind.STANDARD])

    await expect(
      guarded(
        request('e1'),
        response(),
        context({ kind: EvaluationKind.STANDARD }),
      ),
    ).resolves.toBe('handled')
  })

  it('refuses a team, whose settings come from its meta-evaluation', async () => {
    const handler = vi.fn()
    const res = response()
    await withEvaluationKind(handler, [
      EvaluationKind.STANDARD,
      EvaluationKind.META,
    ])(request('team'), res, context({ kind: EvaluationKind.TEAM }))

    expect(handler).not.toHaveBeenCalled()
    expect(res.status).toHaveBeenCalledWith(409)
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'EVALUATION_KIND_NOT_ALLOWED' }),
    )
  })

  it('answers 404 for an unknown evaluation and 400 without one', async () => {
    const handler = vi.fn()
    const guarded = withEvaluationKind(handler, [EvaluationKind.META])

    const missing = response()
    await guarded(request('nope'), missing, context(null))
    expect(missing.status).toHaveBeenCalledWith(404)

    const invalid = response()
    await guarded(request(), invalid, context(null))
    expect(invalid.status).toHaveBeenCalledWith(400)

    expect(handler).not.toHaveBeenCalled()
  })
})
