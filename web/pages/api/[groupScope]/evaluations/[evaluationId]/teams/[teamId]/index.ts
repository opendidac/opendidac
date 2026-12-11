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
import { deleteTeam, updateTeam } from '@/core/evaluation/meta'
import { queryParam, respondWithMetaAction } from '@/core/evaluation/metaApi'

/**
 * PATCH /api/[groupScope]/evaluations/[evaluationId]/teams/[teamId]
 * Body: { label?, domain?, members? }
 * Updates a team of the meta-evaluation.
 */
const patch = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const evaluationId = queryParam(req, 'evaluationId') as string
  const teamId = queryParam(req, 'teamId')
  if (!teamId) {
    return res.status(400).json({ message: 'Invalid teamId' })
  }
  const { label, domain, members } = req.body ?? {}
  return respondWithMetaAction(res, ctx, (tx) =>
    updateTeam(tx, evaluationId, teamId, { label, domain, members }),
  )
}

/**
 * DELETE /api/[groupScope]/evaluations/[evaluationId]/teams/[teamId]
 * Deletes a team that no student has joined.
 */
const del = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const evaluationId = queryParam(req, 'evaluationId') as string
  const teamId = queryParam(req, 'teamId')
  if (!teamId) {
    return res.status(400).json({ message: 'Invalid teamId' })
  }
  return respondWithMetaAction(res, ctx, (tx) =>
    deleteTeam(tx, evaluationId, teamId),
  )
}

const META_ONLY = [EvaluationKind.META]

export default withApiContext({
  PATCH: withGroupScope(
    withAuthorization(withEvaluationKind(patch, META_ONLY), {
      roles: [Role.PROFESSOR],
    }),
  ),
  DELETE: withGroupScope(
    withAuthorization(withEvaluationKind(del, META_ONLY), {
      roles: [Role.PROFESSOR],
    }),
  ),
})
