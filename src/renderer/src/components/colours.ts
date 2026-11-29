import type { ClipTag, Status } from '@shared/types'

export const TAG_COLOURS: Record<ClipTag, string> = {
  TEXT: '#7FB8FF', LINK: '#9AA3AE', VIDEO: '#FF5C5C', CODE: '#E58B6B', PHONE: '#F2A541', CLAUDE: '#D97757', IMG: '#5FD39A', MATH: '#B59CFF'
}

export const STATUS_COLOURS: Record<Status, string> = { unread: '#7D8794', reading: '#7FB8FF', read: '#5FD39A', key: '#F2A541' }

export const TYPE_LABEL: Record<string, string> = { paper: 'Paper', web: 'Web', video: 'Video', repo: 'Repo', pdf: 'Local PDF', snippet: 'Snippet' }
