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

import { useCallback } from 'react'
import useSWR from 'swr'
import { fetcher } from '@/core/utils'
import { describeTeamError } from './teamMembers'

const send = async (url, method, body) => {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  })
  const data = await response.json().catch(() => ({}))
  return response.ok
    ? { ok: true, data }
    : { ok: false, message: describeTeamError(data) }
}

/**
 * Teams of a meta-evaluation, and the actions professors take on them.
 * Every action answers { ok, data } or { ok: false, message } and refreshes
 * the teams once it succeeded.
 */
const useMetaTeams = (groupScope, metaEvaluationId, options = {}) => {
  const teamsUrl =
    groupScope && metaEvaluationId
      ? `/api/${groupScope}/evaluations/${metaEvaluationId}/teams`
      : null

  const {
    data: teams,
    error,
    mutate,
  } = useSWR(teamsUrl, fetcher, {
    refreshInterval: options.refreshInterval ?? 0,
  })

  const afterSuccess = useCallback(
    async (result) => {
      if (result.ok) await mutate()
      return result
    },
    [mutate],
  )

  const createTeam = useCallback(
    async (team) => afterSuccess(await send(teamsUrl, 'POST', team)),
    [teamsUrl, afterSuccess],
  )

  const updateTeam = useCallback(
    async (teamId, changes) =>
      afterSuccess(await send(`${teamsUrl}/${teamId}`, 'PATCH', changes)),
    [teamsUrl, afterSuccess],
  )

  const deleteTeam = useCallback(
    async (teamId) =>
      afterSuccess(await send(`${teamsUrl}/${teamId}`, 'DELETE')),
    [teamsUrl, afterSuccess],
  )

  const copyComposition = useCallback(
    async (sourceTeamId, targetTeamId) =>
      afterSuccess(
        await send(`${teamsUrl}/${targetTeamId}/copy-composition`, 'POST', {
          sourceTeamId,
        }),
      ),
    [teamsUrl, afterSuccess],
  )

  /**
   * Adds a student, denied because they were in no team, to a team.
   */
  const addMemberToTeam = useCallback(
    async (teamId, email) => {
      const team = teams?.find(({ id }) => id === teamId)
      if (!team) return { ok: false, message: 'Team not found' }
      return updateTeam(teamId, { members: [...team.members, email] })
    },
    [teams, updateTeam],
  )

  return {
    teams,
    error,
    mutate,
    createTeam,
    updateTeam,
    deleteTeam,
    copyComposition,
    addMemberToTeam,
  }
}

export default useMetaTeams
