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

import { useEffect, useState } from 'react'
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material'
import { formatMemberEmails, parseMemberEmails } from './teamMembers'

/**
 * Creates or edits a team: its label, the domain of its project and its
 * members. Stays open on an error, so that the professor can fix it.
 */
const TeamDialog = ({ open, team, membersEditable, onClose, onSave }) => {
  const [label, setLabel] = useState('')
  const [domain, setDomain] = useState('')
  const [membersText, setMembersText] = useState('')
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!open) return
    setLabel(team?.label ?? '')
    setDomain(team?.teamDomain ?? '')
    setMembersText(formatMemberEmails(team?.members))
    setError(null)
  }, [open, team])

  const members = parseMemberEmails(membersText)
  const isLabelMissing = label.trim().length === 0

  const handleSave = async () => {
    if (isLabelMissing || saving) return
    setSaving(true)
    const changes = { label, domain }
    if (membersEditable) changes.members = members
    const result = await onSave(changes)
    setSaving(false)
    if (result.ok) {
      onClose()
    } else {
      setError(result.message)
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      aria-labelledby="team-dialog-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="team-dialog-title">
        {team ? `Edit ${team.label}` : 'New team'}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} pt={1}>
          <TextField
            id="team-label"
            label="Label"
            value={label}
            size="small"
            required
            autoFocus
            onChange={(e) => setLabel(e.target.value)}
            error={isLabelMissing}
            helperText={isLabelMissing ? 'A team needs a label' : ''}
          />
          <TextField
            id="team-domain"
            label="Domain"
            value={domain}
            size="small"
            onChange={(e) => setDomain(e.target.value)}
            helperText="The domain of the team's project, to find the questions to ask. Professors only."
          />
          <TextField
            id="team-members"
            label="Members"
            value={membersText}
            multiline
            minRows={3}
            disabled={!membersEditable}
            onChange={(e) => setMembersText(e.target.value)}
            helperText={
              membersEditable
                ? 'Email addresses of the students, separated by commas, spaces or new lines.'
                : 'The members can no longer change.'
            }
            inputProps={{ 'aria-describedby': 'team-members-count' }}
          />
          <Typography
            id="team-members-count"
            variant="caption"
            color="text.secondary"
          >
            {members.length} member{members.length === 1 ? '' : 's'}
          </Typography>
          {error && (
            <Alert severity="error" role="alert">
              {error}
            </Alert>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Cancel</Button>
        <Button
          variant="contained"
          color="success"
          onClick={handleSave}
          disabled={isLabelMissing || saving}
        >
          Save
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export default TeamDialog
