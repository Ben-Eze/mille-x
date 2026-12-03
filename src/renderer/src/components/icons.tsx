// Icons: the drawings and <Icon> are in iconSet.tsx (shared with the phone/iPad apps); this adds the desktop's
// Button labels setting (icons only, or icons and words).
import type { ReactNode } from 'react'
import { useStore } from '@/state/store'
import { Icon, type IconName } from './iconSet'

export { Icon, type IconName } from './iconSet'

/** Show words beside the icons? (Settings › Look › Button labels; icons only by default.) */
export const useWords = (): boolean => useStore((s) => s.buttonLabels === 'words')

/** A button's face: the icon, and its word too when Button labels is "Icons and words". */
export function IconText({ icon, label, size = 15, words }: { icon: IconName; label: ReactNode; size?: number; words?: boolean }): ReactNode {
  const on = useWords()
  return (
    <span className="ic-text">
      <Icon name={icon} size={size} />
      {(words ?? on) && <span>{label}</span>}
    </span>
  )
}
