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

import { Button } from '@mui/material'
import Image from 'next/image'
import {
  downloadCsv,
  metaResultsRows,
  resultsFileName,
  toCsv,
} from '../evaluation/phases/results/csv'

/**
 * Exports the results of all the teams of a meta-evaluation in one CSV file,
 * one row per student with their team and its domain.
 */
const ExportMetaCSV = ({ evaluation, overview }) => (
  <Button
    color={'info'}
    disabled={!overview}
    onClick={() =>
      downloadCsv(resultsFileName(evaluation), toCsv(metaResultsRows(overview)))
    }
    startIcon={
      <Image alt="" src="/svg/icons/file-csv.svg" width="22" height="22" />
    }
  >
    Export as CSV
  </Button>
)

export default ExportMetaCSV
