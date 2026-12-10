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

import { getObtainedPoints } from '@/components/evaluations/analytics/stats'
import { Button } from '@mui/material'
import Image from 'next/image'
import { useCallback } from 'react'
import { cell, downloadCsv, numberCell, resultsFileName, toCsv } from './csv'

const ExportCSV = ({ evaluation, results, attendance }) => {
  const exportAsCSV = useCallback(() => {
    const participants = attendance?.registered?.map((r) => r.user) ?? []

    const header = [
      'Name',
      'Email',
      'Success Rate',
      'Total Points',
      'Obtained Points',
      ...results.map((jstq) => `Q${jstq.order + 1}`),
    ]

    const rows = [header.map(cell)]

    participants.forEach((participant) => {
      const obtainedPoints = getObtainedPoints(results, participant)

      const totalPoints = results.reduce((acc, jstq) => acc + jstq.points, 0)
      const participantSuccessRate =
        totalPoints > 0 ? Math.round((obtainedPoints / totalPoints) * 100) : 0

      const row = [
        cell(participant.name),
        cell(participant.email),
        cell(`${participantSuccessRate} %`),
        numberCell(totalPoints),
        numberCell(obtainedPoints),
        ...results.map((jstq) => {
          const studentAnswer = jstq.question.studentAnswer.find(
            (sa) => sa.user.email === participant.email,
          )
          return numberCell(
            studentAnswer?.studentGrading
              ? studentAnswer.studentGrading.pointsObtained
              : '-',
          )
        }),
      ]

      rows.push(row)
    })

    downloadCsv(resultsFileName(evaluation), toCsv(rows))
  }, [evaluation, results, attendance])

  return (
    <Button
      color={'info'}
      onClick={exportAsCSV}
      startIcon={
        <Image
          alt="Export"
          src="/svg/icons/file-csv.svg"
          width="22"
          height="22"
        />
      }
    >
      Export as CSV
    </Button>
  )
}

export default ExportCSV
