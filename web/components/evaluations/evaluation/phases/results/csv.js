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

/**
 * CSV files opened by professors in Excel.
 *
 * Semicolon-separated, CRLF-terminated, all cells quoted: opens correctly
 * on double-click in European-locale Excel (which expects ';' as the list
 * separator) without coercing dot-decimal points like 1.33 into 133.
 */
const COLUMN_SEPARATOR = ';'
const LINE_SEPARATOR = '\r\n'

// Quote every cell and escape embedded quotes (RFC 4180).
export const cell = (value) => `"${String(value).replace(/"/g, '""')}"`

// Numeric cells use a comma decimal separator: with a dot, French-locale
// Excel reads 22.5 as the date "22 mai" and 1.33 as garbage.
export const numberCell = (value) =>
  cell(typeof value === 'number' ? String(value).replace('.', ',') : value)

/**
 * Joins rows of already formatted cells into the content of a CSV file.
 * The BOM keeps Excel from decoding the file as ANSI and breaking accents.
 */
export const toCsv = (rows) =>
  '\uFEFF' +
  rows.map((row) => row.join(COLUMN_SEPARATOR)).join(LINE_SEPARATOR) +
  LINE_SEPARATOR

/**
 * Names a results file after its evaluation.
 */
export const resultsFileName = (evaluation) =>
  `evaluation-${evaluation.id}-${(evaluation.label || '')
    .replace(/ /g, '_')
    .toLowerCase()}-results.csv`

/**
 * Hands a CSV file to the browser as a download.
 */
export const downloadCsv = (fileName, csv) => {
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', fileName)
  link.click()
}

/**
 * Rows of the results of a meta-evaluation: one row per student, with their
 * team and its domain. Teams have different questions, so the question
 * columns go up to the largest composition.
 */
export const metaResultsRows = (teams) => {
  const maxQuestions = Math.max(0, ...teams.map((team) => team.questionCount))
  const header = [
    'Team',
    'Domain',
    'Name',
    'Email',
    'Success Rate',
    'Total Points',
    'Obtained Points',
    ...Array.from({ length: maxQuestions }, (_, index) => `Q${index + 1}`),
  ].map(cell)

  const rows = teams.flatMap((team) =>
    team.students.map((student) => [
      cell(team.label),
      cell(team.teamDomain ?? ''),
      cell(student.name ?? ''),
      cell(student.email),
      cell(`${student.successRate} %`),
      numberCell(team.totalPoints),
      numberCell(student.obtainedPoints),
      ...Array.from({ length: maxQuestions }, (_, index) =>
        index < student.pointsByQuestion.length
          ? numberCell(student.pointsByQuestion[index] ?? '-')
          : cell(''),
      ),
    ]),
  )

  return [header, ...rows]
}
