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

const EMAIL_IN_TEXT = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g

/**
 * Reads the email addresses of a pasted text, whatever separates them
 * (commas, spaces, new lines, a "Name <email>" list), lower-cased and without
 * duplicates.
 */
export const parseMemberEmails = (text) => {
  const matches = (text || '').match(EMAIL_IN_TEXT) || []
  return [...new Set(matches.map((email) => email.toLowerCase()))]
}

/**
 * Writes the members of a team one per line, to edit them as text.
 */
export const formatMemberEmails = (members) => (members || []).join('\n')

/**
 * Turns the answer of a failed team request into a readable message, with the
 * emails or labels the professor has to fix.
 */
export const describeTeamError = (body) => {
  const message = body?.message || 'The team could not be saved'
  const details = Array.isArray(body?.details) ? body.details : []
  return details.length > 0 ? `${message}: ${details.join(', ')}` : message
}
