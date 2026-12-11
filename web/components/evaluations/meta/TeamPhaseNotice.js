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

import Link from 'next/link'
import { Alert, Button, Stack, Typography } from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'

/**
 * Shown on the page of a team in place of the phase controls: a team moves
 * with its meta-evaluation, which holds its settings, phase and time.
 */
const TeamPhaseNotice = ({ groupScope, parentEvaluation }) => (
  <Stack spacing={1} px={1}>
    <Alert severity="info">
      <Typography variant="body2">
        This team follows its meta-evaluation: the settings, the phase and the
        remaining time are managed there.
      </Typography>
    </Alert>
    {parentEvaluation && (
      <Button
        component={Link}
        href={`/${groupScope}/evaluations/${parentEvaluation.id}`}
        startIcon={<ArrowBackIcon />}
        aria-label={`Back to the meta-evaluation ${parentEvaluation.label ?? ''}`}
      >
        Back to the meta-evaluation
      </Button>
    )}
  </Stack>
)

export default TeamPhaseNotice
