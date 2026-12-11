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

import { useState } from 'react'
import Link from 'next/link'
import { EvaluationPhase } from '@prisma/client'
import {
  Alert,
  Button,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material'
import AddIcon from '@mui/icons-material/Add'
import EditIcon from '@mui/icons-material/Edit'
import DeleteIcon from '@mui/icons-material/Delete'
import ContentCopyIcon from '@mui/icons-material/ContentCopy'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import GradingIcon from '@mui/icons-material/Grading'
import { useSnackbar } from '@/context/SnackbarContext'
import DialogFeedback from '@/components/feedback/DialogFeedback'
import EvaluationTitleBar from '../evaluation/layout/EvaluationTitleBar'
import { phaseGreaterThan } from '../evaluation/phases'
import TeamDialog from './TeamDialog'
import CopyCompositionDialog from './CopyCompositionDialog'

/**
 * The teams of a meta-evaluation: who is in which team, on which domain, with
 * how many questions and registered students. Each team opens on its own
 * evaluation page, where its composition, attendance, progress and results
 * are managed as for any evaluation.
 */
const MetaEvaluationTeams = ({
  groupScope,
  evaluation,
  teamsApi,
  deniedStudents = [],
  overview,
  title = 'Teams',
  action,
}) => {
  const { show: showSnackbar } = useSnackbar()
  const { teams = [], createTeam, updateTeam, deleteTeam } = teamsApi

  const [editedTeam, setEditedTeam] = useState(null)
  const [isCreating, setIsCreating] = useState(false)
  const [copyTarget, setCopyTarget] = useState(null)
  const [teamToDelete, setTeamToDelete] = useState(null)

  const compositionEditable = !phaseGreaterThan(
    evaluation.phase,
    EvaluationPhase.COMPOSITION,
  )
  const membersEditable = !phaseGreaterThan(
    evaluation.phase,
    EvaluationPhase.IN_PROGRESS,
  )

  const handleSaveTeam = (changes) =>
    editedTeam ? updateTeam(editedTeam.id, changes) : createTeam(changes)

  const handleDeleteTeam = async () => {
    const result = await deleteTeam(teamToDelete.id)
    showSnackbar(
      result.ok ? `${teamToDelete.label} deleted` : result.message,
      result.ok ? 'success' : 'error',
    )
  }

  const handleCopyComposition = async (sourceTeamId, targetTeamId) => {
    const result = await teamsApi.copyComposition(sourceTeamId, targetTeamId)
    if (result.ok) {
      showSnackbar(`${result.data.questionCount} questions copied`, 'success')
    }
    return result
  }

  const memberCount = teams.reduce((sum, team) => sum + team.members.length, 0)

  // progress and grading of each team, once the meta-evaluation started
  const overviewByTeam = new Map(
    (overview ?? []).map((team) => [team.id, team]),
  )
  const showFollowUp = Boolean(overview)
  const isGrading = phaseGreaterThan(
    evaluation.phase,
    EvaluationPhase.IN_PROGRESS,
  )
  const columnCount = showFollowUp ? 8 : 6

  return (
    <Stack flex={1} px={1} spacing={2}>
      <EvaluationTitleBar
        title={title}
        action={
          <Stack direction="row" spacing={2} alignItems="center">
            {action}
            {compositionEditable && (
              <Button
                startIcon={<AddIcon />}
                onClick={() => setIsCreating(true)}
              >
                Add a team
              </Button>
            )}
          </Stack>
        }
      />

      <Alert severity="info">
        <Typography variant="body2">
          Each team answers its own questions, at the same time as the others
          and with the settings of the meta-evaluation. Students join with the
          link or PIN of the meta-evaluation and are sent to their team.
        </Typography>
        {compositionEditable && (
          <Typography variant="body2">
            Open a team to compose its questions. Teams working in the same
            domain can start from the composition of another team.
          </Typography>
        )}
      </Alert>

      <Typography variant="body2" color="text.secondary">
        {teams.length} team{teams.length === 1 ? '' : 's'}, {memberCount}{' '}
        student{memberCount === 1 ? '' : 's'}
      </Typography>

      <Table size="small" aria-label="Teams of the meta-evaluation">
        <TableHead>
          <TableRow>
            <TableCell>Team</TableCell>
            <TableCell>Domain</TableCell>
            <TableCell>Members</TableCell>
            <TableCell align="right">Questions</TableCell>
            <TableCell align="right">Registered</TableCell>
            {showFollowUp && (
              <>
                <TableCell align="right">Answered</TableCell>
                <TableCell align="right">Graded</TableCell>
              </>
            )}
            <TableCell align="right">Actions</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {teams.length === 0 && (
            <TableRow>
              <TableCell colSpan={columnCount}>
                <Typography variant="body2" color="text.secondary">
                  No team yet.
                </Typography>
              </TableCell>
            </TableRow>
          )}
          {teams.map((team) => (
            <TableRow key={team.id} hover>
              <TableCell>
                <Typography variant="body2" fontWeight="medium">
                  {team.label}
                </Typography>
              </TableCell>
              <TableCell>
                {team.teamDomain ? (
                  <Chip size="small" label={team.teamDomain} />
                ) : (
                  <Typography variant="caption" color="text.secondary">
                    —
                  </Typography>
                )}
              </TableCell>
              <TableCell>
                <Stack>
                  {team.members.length === 0 && (
                    <Typography variant="caption" color="error">
                      No member
                    </Typography>
                  )}
                  {team.members.map((email) => (
                    <Typography key={email} variant="caption">
                      {email}
                    </Typography>
                  ))}
                </Stack>
              </TableCell>
              <TableCell align="right">
                <Typography
                  variant="body2"
                  color={team.questionCount === 0 ? 'error' : 'text.primary'}
                >
                  {team.questionCount}
                </Typography>
              </TableCell>
              <TableCell align="right">
                {team.participantCount} / {team.members.length}
              </TableCell>
              {showFollowUp && (
                <TeamFollowUpCells overview={overviewByTeam.get(team.id)} />
              )}
              <TableCell align="right">
                <Stack direction="row" justifyContent="flex-end">
                  <Tooltip title={`Open ${team.label}`}>
                    <IconButton
                      component={Link}
                      href={`/${groupScope}/evaluations/${team.id}`}
                      aria-label={`Open ${team.label}`}
                      size="small"
                    >
                      <OpenInNewIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  {isGrading && (
                    <Tooltip title={`Grade ${team.label}`}>
                      <IconButton
                        component={Link}
                        href={`/${groupScope}/evaluations/${team.id}/grading/1`}
                        aria-label={`Grade ${team.label}`}
                        size="small"
                      >
                        <GradingIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                  <Tooltip title={`Edit ${team.label}`}>
                    <IconButton
                      aria-label={`Edit ${team.label}`}
                      size="small"
                      onClick={() => setEditedTeam(team)}
                    >
                      <EditIcon fontSize="small" />
                    </IconButton>
                  </Tooltip>
                  {compositionEditable && teams.length > 1 && (
                    <Tooltip title="Copy the composition of another team">
                      <IconButton
                        aria-label={`Copy a composition into ${team.label}`}
                        size="small"
                        onClick={() => setCopyTarget(team)}
                      >
                        <ContentCopyIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                  {compositionEditable && (
                    <Tooltip title={`Delete ${team.label}`}>
                      <IconButton
                        aria-label={`Delete ${team.label}`}
                        size="small"
                        onClick={() => setTeamToDelete(team)}
                      >
                        <DeleteIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  )}
                </Stack>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>

      {deniedStudents.length > 0 && (
        <StudentsWithoutTeam
          students={deniedStudents}
          teams={teams}
          membersEditable={membersEditable}
          onAdd={async (teamId, email) => {
            const result = await teamsApi.addMemberToTeam(teamId, email)
            showSnackbar(
              result.ok ? `${email} added to the team` : result.message,
              result.ok ? 'success' : 'error',
            )
          }}
        />
      )}

      <TeamDialog
        open={isCreating || Boolean(editedTeam)}
        team={editedTeam}
        membersEditable={membersEditable}
        onClose={() => {
          setIsCreating(false)
          setEditedTeam(null)
        }}
        onSave={handleSaveTeam}
      />

      <CopyCompositionDialog
        open={Boolean(copyTarget)}
        team={copyTarget}
        teams={teams}
        onClose={() => setCopyTarget(null)}
        onCopy={handleCopyComposition}
      />

      <DialogFeedback
        open={Boolean(teamToDelete)}
        title={`Delete ${teamToDelete?.label ?? 'team'}`}
        content={
          <Typography variant="body1">
            The team and its composition will be deleted. The questions stay in
            the question bank.
          </Typography>
        }
        onClose={() => setTeamToDelete(null)}
        onConfirm={handleDeleteTeam}
      />
    </Stack>
  )
}

const percent = (part, total) =>
  total > 0 ? `${Math.round((part / total) * 100)}%` : '—'

/**
 * Answers given by the team, and answers graded with the success rate of
 * the graded ones.
 */
const TeamFollowUpCells = ({ overview }) => {
  if (!overview) {
    return (
      <>
        <TableCell align="right">—</TableCell>
        <TableCell align="right">—</TableCell>
      </>
    )
  }
  const { answers, grading, finishedCount, participantCount } = overview
  return (
    <>
      <TableCell align="right">
        <Tooltip
          title={`${answers.answered} of ${answers.total} answers given (${answers.submitted} submitted), ${finishedCount} of ${participantCount} students finished`}
        >
          <span>{percent(answers.answered, answers.total)}</span>
        </Tooltip>
      </TableCell>
      <TableCell align="right">
        <Tooltip
          title={`${grading.signed} of ${grading.total} answers graded, success rate ${percent(grading.awardedPoints, grading.maxPointsSigned)}`}
        >
          <span>{percent(grading.signed, grading.total)}</span>
        </Tooltip>
      </TableCell>
    </>
  )
}

/**
 * Students who reached the meta-evaluation without belonging to a team.
 */
const StudentsWithoutTeam = ({ students, teams, membersEditable, onAdd }) => (
  <Stack spacing={1}>
    <Typography variant="h6" component="h3">
      Students without a team
    </Typography>
    <Typography variant="body2" color="text.secondary">
      These students tried to join but belong to no team. Add them to their team
      to let them in.
    </Typography>
    {students.map(({ user }) => (
      <StudentWithoutTeam
        key={user.email}
        user={user}
        teams={teams}
        disabled={!membersEditable}
        onAdd={onAdd}
      />
    ))}
  </Stack>
)

const StudentWithoutTeam = ({ user, teams, disabled, onAdd }) => {
  const [teamId, setTeamId] = useState('')
  const selectId = `team-for-${user.email}`

  return (
    <Stack direction="row" spacing={2} alignItems="center">
      <Typography variant="body2" sx={{ minWidth: 240 }}>
        {user.name ? `${user.name} (${user.email})` : user.email}
      </Typography>
      <FormControl size="small" sx={{ minWidth: 200 }} disabled={disabled}>
        <InputLabel id={`${selectId}-label`}>Team</InputLabel>
        <Select
          labelId={`${selectId}-label`}
          id={selectId}
          value={teamId}
          label="Team"
          onChange={(e) => setTeamId(e.target.value)}
        >
          {teams.map((team) => (
            <MenuItem key={team.id} value={team.id}>
              {team.label}
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      <Button
        size="small"
        disabled={disabled || !teamId}
        onClick={() => onAdd(teamId, user.email)}
        aria-label={`Add ${user.email} to the selected team`}
      >
        Add
      </Button>
    </Stack>
  )
}

export default MetaEvaluationTeams
