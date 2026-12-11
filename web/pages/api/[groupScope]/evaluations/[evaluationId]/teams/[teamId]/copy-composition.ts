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
import { EvaluationKind, Role } from '@prisma/client'
import {
  withAuthorization,
  withGroupScope,
} from '@/middleware/withAuthorization'
import { withApiContext } from '@/middleware/withApiContext'
import { withEvaluationKind } from '@/middleware/withEvaluationKind'
import type { IApiContext } from '@/core/types/api'
import { copyTeamComposition } from '@/core/evaluation/meta'
import { queryParam, respondWithMetaAction } from '@/core/evaluation/metaApi'

/**
 * POST /api/[groupScope]/evaluations/[evaluationId]/teams/[teamId]/copy-composition
 * Body: { sourceTeamId }
 * Replaces the composition of the team with the one of another team of the
 * same meta-evaluation.
 */
const post = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const evaluationId = queryParam(req, 'evaluationId') as string
  const teamId = queryParam(req, 'teamId')
  const { sourceTeamId } = req.body ?? {}

  if (!teamId || typeof sourceTeamId !== 'string' || !sourceTeamId) {
    return res
      .status(400)
      .json({ message: 'A team and a source team are required' })
  }
  if (sourceTeamId === teamId) {
    return res
      .status(400)
      .json({ message: 'A team cannot copy its own composition' })
  }

  return respondWithMetaAction(res, ctx, async (tx) => ({
    questionCount: await copyTeamComposition(
      tx,
      evaluationId,
      sourceTeamId,
      teamId,
    ),
  }))
}

export default withApiContext({
  POST: withGroupScope(
    withAuthorization(withEvaluationKind(post, [EvaluationKind.META]), {
      roles: [Role.PROFESSOR],
    }),
  ),
})
