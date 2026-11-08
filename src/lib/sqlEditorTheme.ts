import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { EditorView } from '@codemirror/view'
import { tags } from '@lezer/highlight'
import { color, font, fontSize, radius } from '../tokens.stylex'

const iconGlyph = (content: string, tint: string) => ({
  '&:after': { content: `"${content}"` },
  color: tint,
  opacity: 1,
})

/** Every value is a StyleX CSS variable, so light and dark follow the page without branching. */
const editorTheme = EditorView.theme(
  {
    '&': {
      height: '100%',
      color: color.text,
      backgroundColor: color.surface,
      fontSize: fontSize.xs,
      borderRadius: radius.md,
      border: `1px solid ${color.borderStrong}`,
    },
    '&.cm-focused': { outline: 'none', borderColor: color.primary },
    '.cm-scroller': { fontFamily: font.mono, lineHeight: '1.6', overflow: 'auto' },
    '.cm-content': { padding: '10px', caretColor: color.text },
    '.cm-line': { padding: '0' },
    '.cm-cursor, .cm-dropCursor': { borderLeftColor: color.text },
    '.cm-placeholder': { color: color.faint },
    '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
      { backgroundColor: color.selection },
    '.cm-selectionMatch': { backgroundColor: color.hover },
    '&.cm-focused .cm-matchingBracket': {
      backgroundColor: color.active,
      outline: `1px solid ${color.borderStrong}`,
    },
    '&.cm-focused .cm-nonmatchingBracket': { backgroundColor: color.dangerBg },
    '.cm-panels': { backgroundColor: color.raised, color: color.text },
    '.cm-searchMatch': { backgroundColor: color.active },
    '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: color.selection },

    '.cm-tooltip': {
      fontFamily: font.mono,
      fontSize: fontSize.xs,
      color: color.text,
      backgroundColor: color.raised,
      border: `1px solid ${color.borderStrong}`,
      borderRadius: radius.lg,
      boxShadow: `0 8px 24px ${color.shadow}`,
      overflow: 'hidden',
    },
    '.cm-tooltip.cm-tooltip-autocomplete': {
      '& > ul': { fontFamily: font.mono, maxHeight: '240px', minWidth: '220px', padding: '4px' },
      '& > ul > li': {
        display: 'flex',
        alignItems: 'center',
        padding: '2px 8px 2px 4px',
        borderRadius: radius.sm,
        lineHeight: '1.6',
      },
      '& > ul > li[aria-selected]': { backgroundColor: color.active, color: color.text },
      '& .cm-completionLabel': { color: color.text },
      '& .cm-completionMatchedText': {
        textDecoration: 'none',
        fontWeight: '700',
        color: color.primary,
      },
      '& .cm-completionDetail': {
        marginLeft: 'auto',
        paddingLeft: '20px',
        fontStyle: 'normal',
        color: color.faint,
      },
      '& .cm-completionIcon': {
        width: '1.6em',
        paddingRight: '0',
        fontSize: '100%',
        fontWeight: '600',
        textAlign: 'center',
        color: color.faint,
        opacity: 1,
      },
      '& .cm-completionIcon-namespace': iconGlyph('D', color.synKeyword),
      '& .cm-completionIcon-class': iconGlyph('T', color.synFunction),
      '& .cm-completionIcon-property': iconGlyph('c', color.synString),
      '& .cm-completionIcon-function': iconGlyph('ƒ', color.synNumber),
      '& .cm-completionIcon-keyword': iconGlyph('k', color.faint),
      '& .cm-completionIcon-type': iconGlyph('t', color.synType),
      '& .cm-completionIcon-constant': iconGlyph('a', color.muted),
    },
  },
  { dark: true },
)

const highlight = syntaxHighlighting(
  HighlightStyle.define([
    { tag: tags.keyword, color: color.synKeyword },
    { tag: tags.typeName, color: color.synType },
    { tag: tags.standard(tags.name), color: color.synFunction },
    { tag: tags.special(tags.string), color: color.text },
    { tag: tags.string, color: color.synString },
    { tag: [tags.number, tags.bool, tags.null], color: color.synNumber },
    { tag: [tags.lineComment, tags.blockComment], color: color.synComment, fontStyle: 'italic' },
    { tag: [tags.operator, tags.punctuation, tags.paren, tags.squareBracket], color: color.muted },
    { tag: tags.name, color: color.text },
  ]),
)

export const sqlEditorTheme = [editorTheme, highlight]
