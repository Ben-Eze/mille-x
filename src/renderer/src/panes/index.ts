import type { ComponentType } from 'react'
import type { PaneType } from './registry'
import { Library } from './library/Library'
import { Browser } from './browser/Browser'
import { Reader } from './reader/Reader'
import { Notes } from './notes/Notes'
import { Code } from './code/Code'
import { Write } from './write/Write'
import { Claude } from './claude/Claude'
import { Bibliography } from './bib/Bibliography'
import { Outputs } from './outputs/Outputs'
import { Board } from './board/Board'
import { Calendar } from './calendar/Calendar'

export const PANE_COMPONENTS: Record<PaneType, ComponentType> = {
  library: Library,
  browser: Browser,
  reader: Reader,
  notes: Notes,
  code: Code,
  write: Write,
  claude: Claude,
  bib: Bibliography,
  outputs: Outputs,
  board: Board,
  calendar: Calendar
}
