// P10.6 · the Stage player, its edit layer and the format guide, bundled into mille-X (copied into each talk folder;
// the edit layer is only ever served by mille-X).
import STAGE_JS from '../stage/stage.js?raw'
import STAGE_EDIT_JS from '../stage/stage-edit.js?raw'
import STAGE_MD from '../stage/STAGE.md?raw'

export { STAGE_JS, STAGE_EDIT_JS, STAGE_MD }

export function stageAsset(name: string): string | null {
  if (name === 'stage.js') return STAGE_JS
  if (name === 'stage-edit.js') return STAGE_EDIT_JS
  return null
}
