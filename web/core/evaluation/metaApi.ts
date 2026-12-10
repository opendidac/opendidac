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
import type { Prisma } from '@prisma/client'
import type { IApiContext } from '@/core/types/api'
import { toApiError } from '@/core/evaluation/meta'

/**
 * Reads a string parameter of the query string, or null when it is missing.
 */
export const queryParam = (
  req: NextApiRequest,
  name: string,
): string | null => {
  const value = req.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

/**
 * Runs a meta-evaluation action in a transaction and answers with its result.
 * A broken rule answers with its status, code and details; any other error
 * with a 500.
 */
export const respondWithMetaAction = async <T>(
  res: NextApiResponse,
  ctx: IApiContext,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
  successStatus = 200,
) => {
  try {
    const result = await ctx.prisma.$transaction(action)
    return res.status(successStatus).json(result ?? { message: 'ok' })
  } catch (error) {
    const apiError = toApiError(error)
    if (apiError) {
      return res.status(apiError.status).json(apiError.body)
    }
    console.error('Meta-evaluation action failed:', error)
    return res.status(500).json({ message: 'Meta-evaluation action failed' })
  }
}
