import { motion } from 'motion/react'
import { shownTextFormat, useDeck, type BoxLook, type TextColor, type TextStyle } from '../deckStore'
import { noteToolbarPress } from '../TextBox'
import { AddBoxButton, DoneButton, EditTextButton, Icon, SyncBadge, rowMotion, type Option } from './parts'
import { ToolMenu } from './ToolMenu'

const STYLES: Option<TextStyle>[] = [
  { value: 'title', label: 'Title' },
  { value: 'heading', label: 'Heading' },
  { value: 'body', label: 'Body' },
  { value: 'small', label: 'Small' },
]

const COLORS: Option<TextColor>[] = [
  { value: 'black', label: 'Black' },
  { value: 'white', label: 'White' },
  { value: 'grey', label: 'Grey' },
]

const LOOKS: (Option<BoxLook> & { hint: string })[] = [
  { value: 'clear', label: 'Clear', hint: 'Text straight on the slide' },
  { value: 'frosted', label: 'Frosted', hint: 'Text on a frosted glass panel' },
]

/** The bottom row: text boxes, their size, colour and look, and the save state. */
export function TextToolbar({ onShowHistory }: { onShowHistory: () => void }) {
  const selected = useDeck((s) => s.boxes.find((box) => box.id === s.selectedId))
  const format = useDeck((s) => s.format)
  const textStyle = useDeck((s) => shownTextFormat(s, 'style'))
  const textColor = useDeck((s) => shownTextFormat(s, 'color'))
  const deck = useDeck.getState()
  // With a box selected the box controls show and change that box. Otherwise they set up the next one.
  const shown = selected ?? format

  return (
    <motion.div
      className="toolbar"
      role="toolbar"
      aria-label="Text"
      data-keeps-typing
      {...rowMotion(0.22)}
      // A click here must not pull focus out of a box that is being typed in. A tap can, so the box
      // is told to keep typing and take focus back.
      onPointerDownCapture={noteToolbarPress}
      onMouseDown={(event) => event.preventDefault()}
    >
      <AddBoxButton />
      <EditTextButton />

      <span className="tool-sep" />

      <ToolMenu
        label="Size"
        description={selected ? 'Text size' : 'Text size for the next box'}
        value={textStyle}
        options={STYLES}
        onChange={(style) => deck.applyFormat({ style })}
        renderOption={(option) => (
          <span className="tool-style" data-style={option.value}>
            {option.label}
          </span>
        )}
      />
      <ToolMenu
        label="Colour"
        description={selected ? 'Text colour' : 'Text colour for the next box'}
        value={textColor}
        options={COLORS}
        onChange={(color) => deck.applyFormat({ color })}
        renderValue={(option) => <span className="swatch" data-color={option?.value} aria-hidden="true" />}
        renderOption={(option) => (
          <>
            <span className="swatch" data-color={option.value} aria-hidden="true" />
            {option.label}
          </>
        )}
      />
      <ToolMenu
        label="Box"
        description={selected ? 'Box background' : 'Box background for the next box'}
        value={shown.look}
        options={LOOKS}
        onChange={(look) => deck.applyFormat({ look })}
      />

      <span className="tool-sep" />

      <button
        type="button"
        className="tool-icon"
        disabled={!selected}
        title="Delete text box (Delete)"
        aria-label="Delete text box"
        onClick={() => selected && deck.removeBox(selected.id)}
      >
        <Icon d="M3 4.5h10 M6.3 4.5V2.8h3.4v1.7 M4.6 4.5l.6 8.7h5.6l.6-8.7" />
      </button>

      <span className="tool-sep" />

      <SyncBadge />

      <button
        type="button"
        className="tool-icon"
        title="Version history"
        aria-label="Version history"
        onClick={onShowHistory}
      >
        <Icon d="M8 4.5V8l2.3 1.5 M2.6 8a5.4 5.4 0 1 0 1.6-3.8 M2.4 2.6v2.6H5" />
      </button>

      <DoneButton />
    </motion.div>
  )
}
