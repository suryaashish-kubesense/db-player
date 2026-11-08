import * as stylex from '@stylexjs/stylex'
import { Radio } from '@base-ui/react/radio'
import { RadioGroup } from '@base-ui/react/radio-group'
import { FOLDER_COLORS, FOLDER_COLOR_NAMES, type FolderColor } from '~/lib/types'
import { color } from '../../tokens.stylex'

const styles = stylex.create({
  group: { display: 'flex', gap: 8, flexWrap: 'wrap' },
  swatch: (bg: string) => ({
    width: 22,
    height: 22,
    padding: 0,
    borderRadius: '50%',
    backgroundColor: bg,
    borderWidth: 2,
    borderStyle: 'solid',
    borderColor: 'transparent',
    cursor: 'pointer',
    outline: 'none',
  }),
  checked: { borderColor: color.text },
})

export function ColorSwatchPicker({
  value,
  onValueChange,
}: {
  value: FolderColor
  onValueChange: (value: FolderColor) => void
}) {
  return (
    <RadioGroup
      value={value}
      onValueChange={(v) => onValueChange(v as FolderColor)}
      aria-label="Folder color"
      {...stylex.props(styles.group)}
    >
      {FOLDER_COLOR_NAMES.map((name) => (
        <Radio.Root
          key={name}
          value={name}
          aria-label={name}
          title={name}
          {...stylex.props(styles.swatch(FOLDER_COLORS[name]), value === name && styles.checked)}
        />
      ))}
    </RadioGroup>
  )
}
