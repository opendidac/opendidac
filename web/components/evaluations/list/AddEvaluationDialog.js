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

import { useRouter } from 'next/router'
import { Autocomplete, Stack, TextField, Typography } from '@mui/material'

import { useSnackbar } from '@/context/SnackbarContext'
import DialogFeedback from '@/components/feedback/DialogFeedback'
import { useEffect, useState } from 'react'
import CardSelector from '@/components/input/CardSelector'
import {
  EvaluationKind,
  QuestionSource,
  QuestionStatus,
  UserOnEvaluationAccessMode,
} from '@prisma/client'
import ToggleWithLabel from '@/components/input/ToggleWithLabel'
import useSWR from 'swr'
import { fetcher } from '@/core/utils'
import UserHelpPopper from '@/components/feedback/UserHelpPopper'

const Presets = [
  {
    value: 'exam',
    label: 'Final Exam',
    description: 'Formal course-ending exams.',
    settings: {
      showSolutionWhenFinished: false, // No solutions after exam
      restrictAccess: true, // Restricted access only
      consultationEnabled: false, // Consultation is disabled for exams
      desktopAppRequired: false, // Desktop app requirement disabled by default
    },
  },
  {
    value: 'te',
    label: 'Test (TE)',
    description: 'Written tests taken throughout the semester.',
    settings: {
      showSolutionWhenFinished: true, // Solutions available after TE is finished
      restrictAccess: true, // Restricted access for TE
      consultationEnabled: true, // Consultation is allowed for TE
      desktopAppRequired: false, // Desktop app requirement disabled by default
    },
  },
  {
    value: 'training',
    label: 'Training',
    description: 'For homework and training purposes.',
    settings: {
      showSolutionWhenFinished: true, // Solutions available after training
      restrictAccess: false, // No restrictions for training
      consultationEnabled: true, // Consultation is allowed
      desktopAppRequired: false, // Desktop app requirement disabled by default
    },
  },
  {
    value: 'from_existing',
    label: 'Start-over an existing evaluation',
    description: 'Chose an existing evaluation as a template',
    settings: {},
  },
]

const AddEvaluationDialog = ({ existingEvaluations, open, onClose }) => {
  const router = useRouter()

  const { groupScope } = router.query

  const { show: showSnackbar } = useSnackbar()

  const [preset, setPreset] = useState('exam')

  const [templateEvaluation, setTemplateEvaluation] = useState(null)
  const [input, setInput] = useState('')
  const [isMeta, setIsMeta] = useState(false)

  // A start-over takes the kind of its template
  const isFromExisting = preset === 'from_existing'
  const kind =
    !isFromExisting && isMeta ? EvaluationKind.META : EvaluationKind.STANDARD

  useEffect(() => {
    setTemplateEvaluation(null)
  }, [preset])

  const handleAdd = async () => {
    await fetch(`/api/${groupScope}/evaluations`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        preset: Presets.find((p) => p.value === preset),
        templateEvaluation: templateEvaluation,
        kind,
      }),
    }).then((res) => {
      res.json().then((data) => {
        if (res.ok) {
          showSnackbar('Evaluation created successfully', 'success')
          onClose()
          router.push(`/${groupScope}/evaluations/${data.id}`)
        } else {
          showSnackbar(data.message, 'error')
        }
      })
    })
  }

  const handleChange = (preset) => {
    setPreset(preset)
  }

  const getPresetSettings = (preset) => {
    if (preset === 'from_existing') {
      const selected = existingEvaluations.find(
        (e) => e.id === templateEvaluation?.id,
      )
      if (!selected) {
        return null
      } else {
        return {
          showSolutionWhenFinished: selected.showSolutionsWhenFinished,
          restrictAccess:
            selected.accessMode ===
            UserOnEvaluationAccessMode.LINK_AND_ACCESS_LIST,
          grade: selected.grade || true,
          desktopAppRequired: selected.desktopAppRequired || false,
        }
      }
    }
    return Presets.find((p) => p.value === preset).settings
  }

  return (
    <DialogFeedback
      open={open}
      onClose={onClose}
      title="Create a new evaluation"
      content={
        <Stack spacing={2} sx={{ width: '750px' }}>
          <Typography variant="body1">
            Please select the type of evaluation you want to create
          </Typography>
          <CardSelector
            options={Presets}
            selected={preset}
            onSelect={handleChange}
          />

          {!isFromExisting && (
            <Stack direction="row" alignItems="center" spacing={1}>
              <ToggleWithLabel
                label="Meta-evaluation: a set of questions per student team"
                checked={isMeta}
                onChange={(e) => setIsMeta(e.target.checked)}
              />
              <UserHelpPopper
                ariaLabel="Meta-evaluation information"
                title="Meta-evaluation"
              >
                <Stack spacing={1} sx={{ maxWidth: 520 }}>
                  <Typography variant="body2">
                    A meta-evaluation runs <b>one evaluation per team</b> of
                    students, at the same time and with the same settings.
                  </Typography>
                  <Typography variant="body2">
                    Each team gets the questions of <b>its own domain</b>, for
                    instance to check the knowledge a team needs for its
                    project. Teams of the same domain can share their
                    composition.
                  </Typography>
                  <Typography variant="body2">
                    Students join with the link or PIN of the meta-evaluation
                    and are sent to their team.
                  </Typography>
                </Stack>
              </UserHelpPopper>
            </Stack>
          )}

          {preset === 'from_existing' && (
            <Autocomplete
              id="evaluation-id"
              inputValue={input}
              options={existingEvaluations || []}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Find the evaluation to use as a template"
                  error={!templateEvaluation}
                  helperText={
                    templateEvaluation ? '' : 'Please select an evaluation'
                  }
                />
              )}
              noOptionsText="No evaluations found"
              onInputChange={(_, value) => setInput(value)}
              onChange={(_, value) => {
                setTemplateEvaluation(value)
              }}
            />
          )}

          <Stack spacing={1}>
            {preset !== 'from_existing' ? (
              <Typography variant="h6">Selected preset details</Typography>
            ) : (
              <Typography variant="h6">Selected evaluation details</Typography>
            )}
            <PresetSummary
              preset={getPresetSettings(preset)}
              isMeta={kind === EvaluationKind.META}
            />

            {templateEvaluation && (
              <EvaluationSummary
                groupScope={groupScope}
                evaluationId={templateEvaluation?.id}
              />
            )}
          </Stack>
        </Stack>
      }
      onConfirm={handleAdd}
    />
  )
}

const EvaluationSummary = ({ groupScope, evaluationId }) => {
  const { data: evaluation } = useSWR(
    `/api/${groupScope}/evaluations/${evaluationId}`,
    fetcher,
  )
  const { data: composition } = useSWR(
    `/api/${groupScope}/evaluations/${evaluationId}/composition`,
    fetcher,
  )

  // Check if evaluation exists
  if (!evaluation) return null

  if (evaluation.kind === EvaluationKind.META) {
    return (
      <Typography variant="body2">
        This meta-evaluation and its teams, with their members and compositions,
        will be copied.
      </Typography>
    )
  }

  const hasQuestions = Boolean(composition?.length)

  // Draft evaluations reference bank questions directly (source = BANK,
  // own status); after composition they hold copies (source = EVAL) linked
  // to their bank original via sourceQuestion. Distinguish three states:
  // active, archived (still in the bank), and untraceable (original
  // deleted, or the evaluation predates question linking).
  const questionsInComposition = composition ?? []

  const countArchivedQuestions = questionsInComposition.filter((q) =>
    q.question?.source === QuestionSource.EVAL
      ? q.question.sourceQuestion?.status === QuestionStatus.ARCHIVED
      : q.question?.status === QuestionStatus.ARCHIVED,
  ).length

  const countUntraceableQuestions = questionsInComposition.filter(
    (q) =>
      q.question?.source === QuestionSource.EVAL && !q.question.sourceQuestion,
  ).length

  const hasAccessList =
    evaluation.accessMode === UserOnEvaluationAccessMode.LINK_AND_ACCESS_LIST ||
    Boolean(evaluation.accessList?.length)

  const hasConditions = Boolean(evaluation.conditions?.length)

  return (
    <>
      {hasAccessList && (
        <Stack direction="row" justifyContent="space-between">
          <Typography variant="body2">
            The access list contains{' '}
            <b>{evaluation.accessList?.length || 0} emails</b>
          </Typography>
        </Stack>
      )}

      {hasQuestions && (
        <Typography variant="body2">
          Contains <b>{composition.length} questions</b>.
        </Typography>
      )}

      {countArchivedQuestions > 0 && (
        <Typography variant="body2" color={'error'}>
          <b>{countArchivedQuestions} questions</b> are archived in the question
          bank — they will not be included when starting over
        </Typography>
      )}

      {countUntraceableQuestions > 0 && (
        <Typography variant="body2" color={'error'}>
          <b>{countUntraceableQuestions} questions</b> could not be matched to a
          question in the bank (deleted, or the evaluation predates question
          linking) — they will not be included when starting over
        </Typography>
      )}

      {countArchivedQuestions === 0 && countUntraceableQuestions === 0 && (
        <Typography variant="body2" color={'info'}>
          All questions are still available in the question bank
        </Typography>
      )}

      {hasConditions && (
        <Typography variant="body2">Conditions are set</Typography>
      )}
    </>
  )
}

const handleAccessAfterGrading = (preset) => {
  if (!preset.consultationEnabled) {
    return 'Access to feedback and solutions is disabled for this exam. No consultation is allowed.'
  } else if (preset.showSolutionsWhenFinished) {
    return 'Solutions and feedback are available. The students can consult their results.'
  } else {
    return 'Feedback is available, but no solutions are provided.'
  }
}

const PresetSummary = ({ preset, isMeta }) => {
  return (
    preset && (
      <>
        <Stack direction="row" alignItems="center">
          <Typography variant="body2">
            {preset.desktopAppRequired ? (
              <>
                Desktop application <b>is</b> required to access this evaluation
              </>
            ) : (
              <>
                Desktop application <b>is not</b> required to access this
                evaluation
              </>
            )}
          </Typography>
          <UserHelpPopper
            ariaLabel="Desktop application requirement information"
            title="Desktop application requirement"
          >
            <Stack spacing={1} sx={{ maxWidth: 520 }}>
              <Typography variant="body2">
                You can make the <b>desktop application mandatory</b> for
                students. This ensures the evaluation runs in a{' '}
                <b>controlled environment</b>.
              </Typography>
              <Typography variant="body2">
                By enforcing the desktop app, the{' '}
                <b>browser context can be better controlled</b> to reduce misuse
                of <b>external tools (e.g., AI assistants)</b>, limit{' '}
                <b>screen overlays</b>, and apply <b>stricter policies</b>.
              </Typography>
              <Typography variant="body2">
                This setting complements other{' '}
                <b>security options (access restrictions, IP rules)</b> and is
                recommended for{' '}
                <b>high‑stakes evaluations such as TE or Final Exams</b>.
              </Typography>
              <Typography variant="body2">
                The desktop application is available for <b>Windows</b>,{' '}
                <b>macOS</b>, and <b>Linux</b> and can be downloaded{' '}
                <a
                  href="/downloads"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ textDecoration: 'underline' }}
                >
                  here
                </a>
                .
              </Typography>
            </Stack>
          </UserHelpPopper>
        </Stack>
        <Stack direction="row" justifyContent="space-between">
          <Typography variant="body2">
            {handleAccessAfterGrading(preset)}
          </Typography>
        </Stack>
        <Stack direction="row" justifyContent="space-between">
          {isMeta ? (
            <Typography variant="body2">
              Access <b>is</b> restricted to the members of the teams
            </Typography>
          ) : preset.restrictAccess ? (
            <Typography variant="body2">
              Access <b>is</b> restricted to the evaluation
            </Typography>
          ) : (
            <Typography variant="body2">
              Access <b>is not</b> restricted to the evaluation
            </Typography>
          )}
        </Stack>
      </>
    )
  )
}

export default AddEvaluationDialog
