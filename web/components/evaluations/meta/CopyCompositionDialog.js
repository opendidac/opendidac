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
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Stack,
  Typography,
} from '@mui/material'

/**
 * Replaces the composition of a team with the one of another team, for teams
 * working in the same domain. Teams of the same domain are listed first.
 */
const CopyCompositionDialog = ({ open, team, teams, onClose, onCopy }) => {
  const [sourceTeamId, setSourceTeamId] = useState('')
  const [error, setError] = useState(null)

  useEffect(() => {
    if (!open) return
    setSourceTeamId('')
    setError(null)
  }, [open])

  if (!team) return null

  const sameDomain = (other) =>
    Boolean(team.teamDomain) && other.teamDomain === team.teamDomain

  const sources = (teams || [])
    .filter((other) => other.id !== team.id)
    .sort((a, b) => Number(sameDomain(b)) - Number(sameDomain(a)))

  const handleCopy = async () => {
    if (!sourceTeamId) return
    const result = await onCopy(sourceTeamId, team.id)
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
      aria-labelledby="copy-composition-title"
      fullWidth
      maxWidth="sm"
    >
      <DialogTitle id="copy-composition-title">
        Copy a composition into {team.label}
      </DialogTitle>
      <DialogContent>
        <Stack spacing={2} pt={1}>
          <FormControl size="small" fullWidth>
            <InputLabel id="copy-composition-source-label">
              From team
            </InputLabel>
            <Select
              labelId="copy-composition-source-label"
              id="copy-composition-source"
              value={sourceTeamId}
              label="From team"
              onChange={(e) => setSourceTeamId(e.target.value)}
            >
              {sources.map((source) => (
                <MenuItem key={source.id} value={source.id}>
                  {source.label}
                  {source.teamDomain ? ` — ${source.teamDomain}` : ''} (
                  {source.questionCount} questions)
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <Alert severity="warning">
            <Typography variant="body2">
              The {team.questionCount} questions of {team.label} will be
              replaced. You can then add the questions specific to this team.
            </Typography>
          </Alert>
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
          onClick={handleCopy}
          disabled={!sourceTeamId}
        >
          Copy
        </Button>
      </DialogActions>
    </Dialog>
  )
}

export default CopyCompositionDialog
