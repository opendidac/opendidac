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

import { describe, it, expect } from 'vitest'
import {
  extractAssetFolders,
  MIN_UNUSED_AGE_MS,
  selectUnusedFolders,
} from './unusedUploads'

describe('extractAssetFolders', () => {
  it('finds addresses on any host, and relative ones', () => {
    // the previous version only recognised http://localhost:3000, so it deleted everything in production
    const text = [
      '![](https://opendidac.heig-vd.in/api/assets/aaa/image.png)',
      '![](https://eval.iict-heig-vd.in/api/assets/bbb/image.png)',
      '![](http://localhost:3000/api/assets/ccc/image.png)',
      '![](/api/assets/ddd/image.png)',
    ].join('\n')

    expect(extractAssetFolders(text)).toEqual(['aaa', 'bbb', 'ccc', 'ddd'])
  })

  it('finds addresses outside Markdown images', () => {
    const text = [
      '[sujet](https://opendidac.heig-vd.in/api/assets/aaa/donnee.pdf)',
      '<img src="https://opendidac.heig-vd.in/api/assets/bbb/a.png">',
      'const url = "https://opendidac.heig-vd.in/api/assets/ccc/image.png$0"',
      '`https://opendidac.heig-vd.in/api/assets/ddd/a%20b.png`',
    ].join('\n')

    expect(extractAssetFolders(text)).toEqual(['aaa', 'bbb', 'ccc', 'ddd'])
  })

  it('finds nothing in text without upload addresses', () => {
    expect(
      extractAssetFolders('see https://opendidac.heig-vd.in/api/other/x/'),
    ).toEqual([])
  })
})

describe('selectUnusedFolders', () => {
  const now = Date.parse('2026-11-30T12:00:00Z')
  const old = now - MIN_UNUSED_AGE_MS

  it('keeps referenced folders and selects the others', () => {
    const used = 'r90a3g2aqiduqpovnovefd13'
    const unused = 'pxpoumia76gd2096fgn1jf7o'
    const folders = [
      { name: used, modifiedAtMs: old },
      { name: unused, modifiedAtMs: old },
    ]

    expect(selectUnusedFolders(folders, new Set([used]), now)).toEqual([unused])
  })

  it('keeps folders that are not uploads', () => {
    const folders = [
      'lost+found',
      '.backup',
      'tmp',
      'r90a3g2aqiduqpovnovefd1',
    ].map((name) => ({ name, modifiedAtMs: old }))

    expect(selectUnusedFolders(folders, new Set(), now)).toEqual([])
  })

  it('keeps recent folders: their content may not be saved yet', () => {
    const folders = [
      { name: 'yjkxqe5n39iitz57ufp6ehjk', modifiedAtMs: old + 1 },
    ]

    expect(selectUnusedFolders(folders, new Set(), now)).toEqual([])
  })
})
