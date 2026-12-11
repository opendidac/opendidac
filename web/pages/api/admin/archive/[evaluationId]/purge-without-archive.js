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

import { EvaluationKind, Role, ArchivalPhase } from '@prisma/client'
import { withAuthorization } from '@/middleware/withAuthorization'
import { withApiContext } from '@/middleware/withApiContext'
import { withEvaluation } from '@/middleware/withEvaluation'
import { withEvaluationKind } from '@/middleware/withEvaluationKind'
import { getUser } from '@/core/auth/auth'
import { purgeEvaluationData } from '@/core/evaluation/purge'

const post = async (req, res, ctx) => {
  const { prisma, evaluation } = ctx
  const { evaluationId } = req.query

  // Only allow purging from ACTIVE phase
  if (evaluation.archivalPhase !== 'ACTIVE') {
    res.status(400).json({
      message:
        'Evaluation can only be purged without archival from ACTIVE phase',
    })
    return
  }

  if (evaluation.purgedAt) {
    res.status(400).json({ message: 'Evaluation is already purged' })
    return
  }

  // Get the user performing the action
  const user = await getUser(req, res)
  if (!user) {
    res.status(401).json({ message: 'Unauthorized' })
    return
  }

  try {
    // Use the refactored purge function
    const result = await purgeEvaluationData(
      prisma,
      evaluationId,
      user.email,
      ArchivalPhase.PURGED_WITHOUT_ARCHIVAL,
    )

    res.status(200).json({
      message: result.message,
      evaluation: result.evaluation,
      stats: result.stats,
    })
  } catch (error) {
    console.error('Error purging evaluation without archival:', error)
    res
      .status(500)
      .json({ message: 'Failed to purge evaluation without archival' })
  }
}

export default withApiContext({
  POST: withEvaluation(
    withAuthorization(
      withEvaluationKind(post, [EvaluationKind.STANDARD, EvaluationKind.META]),
      {
        roles: [Role.SUPER_ADMIN, Role.ARCHIVIST],
      },
    ),
  ),
})
