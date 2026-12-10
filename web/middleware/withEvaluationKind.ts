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
import { EvaluationKind } from '@prisma/client'
import type { IApiContext } from '@/core/types/api'

const REFUSALS: Record<EvaluationKind, string> = {
  [EvaluationKind.STANDARD]:
    'This action is only available on a meta-evaluation.',
  [EvaluationKind.META]:
    'A meta-evaluation has no questions of its own: manage its teams instead.',
  [EvaluationKind.TEAM]:
    'This team follows its meta-evaluation: change the meta-evaluation instead.',
}

/**
 * Lets a route act only on the given kinds of evaluations, the one named by
 * evaluationId in the query string. A meta-evaluation has no composition of
 * its own, and a team takes its settings and phase from its meta-evaluation.
 */
export function withEvaluationKind<T extends IApiContext>(
  handler: (req: NextApiRequest, res: NextApiResponse, ctx: T) => Promise<any>,
  allowedKinds: EvaluationKind[],
) {
  return async (
    req: NextApiRequest,
    res: NextApiResponse,
    ctx: T,
  ): Promise<any> => {
    const { evaluationId } = req.query

    if (!evaluationId || typeof evaluationId !== 'string') {
      return res.status(400).json({ message: 'Invalid evaluationId' })
    }

    const evaluation = await ctx.prisma.evaluation.findUnique({
      where: { id: evaluationId },
      select: { kind: true },
    })

    if (!evaluation) {
      return res.status(404).json({ message: 'Evaluation not found' })
    }

    if (!allowedKinds.includes(evaluation.kind)) {
      return res.status(409).json({
        code: 'EVALUATION_KIND_NOT_ALLOWED',
        message: REFUSALS[evaluation.kind],
      })
    }

    return handler(req, res, ctx)
  }
}
