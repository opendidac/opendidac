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
import { createTeam, listTeams } from '@/core/evaluation/meta'
import { queryParam, respondWithMetaAction } from '@/core/evaluation/metaApi'

/**
 * GET /api/[groupScope]/evaluations/[evaluationId]/teams
 * Lists the teams of a meta-evaluation, with their domain, members and the
 * size of their composition and attendance.
 */
const get = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const evaluationId = queryParam(req, 'evaluationId') as string
  return respondWithMetaAction(res, ctx, (tx) => listTeams(tx, evaluationId))
}

/**
 * POST /api/[groupScope]/evaluations/[evaluationId]/teams
 * Body: { label, domain?, members? }
 * Creates a team with the shared settings and phase of the meta-evaluation.
 */
const post = async (
  req: NextApiRequest,
  res: NextApiResponse,
  ctx: IApiContext,
) => {
  const evaluationId = queryParam(req, 'evaluationId') as string
  const { label, domain, members } = req.body ?? {}
  return respondWithMetaAction(
    res,
    ctx,
    (tx) => createTeam(tx, evaluationId, { label, domain, members }),
    201,
  )
}

const META_ONLY = [EvaluationKind.META]

export default withApiContext({
  GET: withGroupScope(
    withAuthorization(withEvaluationKind(get, META_ONLY), {
      roles: [Role.PROFESSOR],
    }),
  ),
  POST: withGroupScope(
    withAuthorization(withEvaluationKind(post, META_ONLY), {
      roles: [Role.PROFESSOR],
    }),
  ),
})
