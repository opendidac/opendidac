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

// An upload lives in assets/<folder>/<file> and is served at /api/assets/<folder>/<file>
const ASSET_FOLDER_REGEX = /\/api\/assets\/([^/\s"'`<>()[\]]+)\//g

// Upload folders are named by createId() (24 lowercase letters and digits, a letter first).
// Anything else in assets/ is not an upload and is never deleted.
const UPLOAD_FOLDER_NAME_REGEX = /^[a-z][a-z0-9]{23}$/

// An image uploaded in an editor is only referenced once the content is saved
export const MIN_UNUSED_AGE_MS = 24 * 60 * 60 * 1000

/**
 * Folders of every upload address in the text, whatever the host or the syntax
 * (Markdown, HTML, code).
 */
export const extractAssetFolders = (text) =>
  Array.from(text.matchAll(ASSET_FOLDER_REGEX), (match) => match[1])

const quoteIdentifier = (name) => `"${name.replaceAll('"', '""')}"`

/**
 * Folders referenced anywhere in the database: every text, JSON, array and custom-type
 * column of every table is searched, so no list of fields has to be kept up to date.
 */
export const findReferencedAssetFolders = async (prisma) => {
  const columns = await prisma.$queryRaw`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = current_schema()
      AND data_type IN (
        'text', 'character varying', 'json', 'jsonb', 'ARRAY', 'USER-DEFINED'
      )`

  const referenced = new Set()
  for (const { table_name, column_name } of columns) {
    // Identifiers come from the catalog, not from the request
    const column = `${quoteIdentifier(column_name)}::text`
    const rows = await prisma.$queryRawUnsafe(
      `SELECT ${column} AS value FROM ${quoteIdentifier(table_name)}
       WHERE ${column} LIKE '%/api/assets/%'`,
    )
    rows.forEach(({ value }) =>
      extractAssetFolders(value).forEach((folder) => referenced.add(folder)),
    )
  }
  return referenced
}

/**
 * Folders that can be deleted: upload folders referenced nowhere and not modified recently.
 * folders: [{ name, modifiedAtMs }]
 */
export const selectUnusedFolders = (folders, referenced, nowMs) =>
  folders
    .filter(({ name }) => UPLOAD_FOLDER_NAME_REGEX.test(name))
    .filter(({ name }) => !referenced.has(name))
    .filter(({ modifiedAtMs }) => nowMs - modifiedAtMs >= MIN_UNUSED_AGE_MS)
    .map(({ name }) => name)
