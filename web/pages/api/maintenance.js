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

import fs from 'fs/promises'
import path from 'path'
import { withAuthorization } from '@/middleware/withAuthorization'
import { withApiContext } from '@/middleware/withApiContext'
import { runSandbox } from '@/sandbox/runSandboxTC'
import { CodeQuestionType, Role } from '@prisma/client'
import {
  findReferencedAssetFolders,
  selectUnusedFolders,
} from '@/core/assets/unusedUploads'

const migrateCodeQuestionsExpectedOutput = async (prisma) => {
  // Select all Code questions of type codeWriting
  const codeQuestions = await prisma.code.findMany({
    where: {
      codeType: CodeQuestionType.codeWriting,
    },
    include: {
      codeWriting: {
        include: {
          testCases: true,
          solutionFiles: {
            include: {
              file: true,
            },
          },
        },
      },
      sandbox: true,
    },
  })

  for (const codeQuestion of codeQuestions) {
    if (!codeQuestion.codeWriting) continue // Skip if no codeWriting associated

    const { sandbox, codeWriting } = codeQuestion
    const { testCases } = codeWriting

    // Prepare sandbox execution parameters
    const sandboxParams = {
      image: sandbox.image,
      files: codeWriting.solutionFiles.map((sf) => sf.file), // Assuming solutionFiles is correctly related to files
      beforeAll: sandbox.beforeAll,
      tests: testCases,
    }

    // Execute the sandbox for the current question
    const result = await runSandbox(sandboxParams)

    // Update each test case with the new expected output from the sandbox result
    for (const testResult of result.tests) {
      // Find the corresponding test case by input
      const testCase = testCases.find((tc) => tc.input === testResult.input)
      if (!testCase) {
        console.warn(
          `No test case found with input '${testResult.input}' for questionId ${codeWriting.questionId}.`,
        )
        continue
      }

      await prisma.testCase.update({
        where: {
          index_questionId: {
            index: testCase.index,
            questionId: codeWriting.questionId,
          },
        },
        data: {
          expectedOutput: testResult.output, // Update the expected output with the sandbox output
        },
      })
    }
  }

  return true
}

const uploadsBasePath = path.join(process.cwd(), 'assets')

const isMissing = (error) => error.code === 'ENOENT'

const listUploadFolders = async () => {
  let directories
  try {
    directories = await fs.readdir(uploadsBasePath, { withFileTypes: true })
  } catch (error) {
    if (isMissing(error)) return [] // nothing uploaded yet
    throw error
  }

  const folders = await Promise.all(
    directories
      .filter((dirent) => dirent.isDirectory())
      .map(async ({ name }) => {
        try {
          const { mtimeMs } = await fs.stat(path.join(uploadsBasePath, name))
          return { name, modifiedAtMs: mtimeMs }
        } catch (error) {
          if (isMissing(error)) return null // removed meanwhile
          throw error
        }
      }),
  )
  return folders.filter(Boolean)
}

// Computed again on every call: the deletion never relies on an earlier preview
const planUploadsCleanup = async (prisma) => {
  const folders = await listUploadFolders()
  const referenced = await findReferencedAssetFolders(prisma)

  // No reference at all means the search failed, not that every upload is unused
  if (folders.length > 0 && referenced.size === 0) {
    throw new Error(
      'No upload is referenced anywhere in the database: nothing deleted',
    )
  }

  return {
    all: folders.length,
    referenced: referenced.size,
    unused: selectUnusedFolders(folders, referenced, Date.now()),
  }
}

// Deletes only folders the admin saw in the preview and that are still unused now
const cleanupUnusedUploads = async (prisma, confirmedFolders) => {
  const {
    all,
    referenced,
    unused: stillUnused,
  } = await planUploadsCleanup(prisma)
  const confirmed = new Set(confirmedFolders)
  const unused = stillUnused.filter((name) => confirmed.has(name))

  // One folder that cannot be deleted must not stop the others, nor hide what was done
  const failed = []
  for (const name of unused) {
    try {
      await fs.rm(path.join(uploadsBasePath, name), {
        recursive: true,
        force: true,
      })
    } catch (error) {
      console.error(`Error deleting upload folder ${name}:`, error)
      failed.push(name)
    }
  }

  return {
    all,
    referenced,
    deleted: unused.length - failed.length,
    failed: failed.length,
  }
}

const post = async (req, res, ctx) => {
  const { prisma } = ctx
  const { action, folders } = req.body

  switch (action) {
    case 'run_all_sandboxes_and_update_expected_output':
      const done = await migrateCodeQuestionsExpectedOutput(prisma)
      res.status(200).json({ done })
      break
    case 'preview_unused_uploads':
      try {
        const { all, referenced, unused } = await planUploadsCleanup(prisma)
        res.status(200).json({ all, referenced, unused })
      } catch (error) {
        console.error('Error previewing unused uploads:', error)
        res.status(500).json({ message: error.message })
      }
      break
    case 'cleanup_unused_uploads':
      try {
        if (!Array.isArray(folders)) {
          res
            .status(400)
            .json({ message: 'The folders to delete are required' })
          break
        }
        res.status(200).json(await cleanupUnusedUploads(prisma, folders))
      } catch (error) {
        console.error('Error cleaning up unused uploads:', error)
        res.status(500).json({ message: error.message })
      }
      break
    default:
      res.status(400).json({ error: 'Invalid action specified' })
  }
}

export default withApiContext({
  POST: withAuthorization(post, { roles: [Role.SUPER_ADMIN] }),
})
