// Button element — a colored, clickable element that runs a command. LUI's CreateButton takes no
// text, so a button's label is a real child Text element (seeded on add): it reuses the whole Text
// element, stays independently editable, and can even bind to a data source. Oxide's CuiButton can
// bundle a label, but we keep the child-label model so both frameworks render identically and every
// designer element maps to exactly one wire node.

import { addFields, anchorPair, chain, color, esc, nameRef, offExpr, offsetPair, parentRef, posExpr, staggeredBox } from './emit'
import type { ChildFactory, CreateArgs, ElementDefinition, EmitContext } from './emit'
import type { BaseElement, ColorRGBA, CuiButtonComponent, CuiComponent } from '../types'

export interface ButtonProps {
  /** Button background color (and the Oxide button image tint). */
  color: ColorRGBA
  /** Console/chat command run on click. Empty = no command (a non-interactive colored box). */
  command: string
  /** Carbon command protection (Carbon-only; Oxide has no equivalent and ignores it). */
  isProtected: boolean
  /**
   * Element to destroy CLIENT-SIDE on click (CuiButton.Close / .SetButtonClose) — no server
   * round-trip. Holds the target's element ID, or CLOSE_ROOT for the generated root wrapper (the
   * whole menu); resolved to the generated name at emit. Empty/absent => nothing closes.
   */
  close?: string
  /**
   * "Switches tab": clicking runs the target tab view's command with this page index appended (the
   * generated handler re-renders with that page active). Overrides `command`. The button stays a
   * completely ordinary element — style it, move it, put it anywhere.
   */
  tabSwitch?: { target: string; page: number } | null
  /** Color while this button's page is the active one (only with tabSwitch). Alpha 0 = invisible
   *  when selected. Absent/null => no active styling. */
  activeColor?: ColorRGBA | null
  /** Other colors while the mouse is on it or holds it down. */
  states?: ButtonStates | null
  /** Shown, but can't be clicked. */
  disabled?: boolean
  /** Material asset path, like on a panel. */
  material?: string
}

/** The colors as they look in the game. A missing one is the button's own color. */
export interface ButtonStates {
  hover?: ColorRGBA
  pressed?: ColorRGBA
  disabled?: ColorRGBA
}

/** Seconds from one color to the next, which is what the game uses by itself. */
const STATE_FADE = 0.1

/**
 * The game multiplies the button's color with the color of the state, which can only make it darker. So
 * with states the button itself is white, and its own color is the one for the normal state. Selected is
 * what a button stays after a click. The fade is always written, or the button flashes white when it opens.
 */
function look({ props }: ButtonElement): Pick<CuiButtonComponent, 'color' | 'normalColor' | 'highlightedColor' | 'pressedColor' | 'selectedColor' | 'disabledColor' | 'fadeDuration'> {
  const { states } = props
  const own = color(props.color)
  if (!states) return { color: own }
  return {
    color: '1 1 1 1',
    normalColor: own,
    highlightedColor: states.hover ? color(states.hover) : own,
    pressedColor: color(states.pressed ?? states.hover ?? props.color),
    selectedColor: own,
    ...(states.disabled ? { disabledColor: color(states.disabled) } : {}),
    fadeDuration: STATE_FADE,
  }
}

const STATE_KEYS = ['normalColor', 'highlightedColor', 'pressedColor', 'selectedColor', 'disabledColor'] as const

/** props.close sentinel: close the transparent root wrapper codegen creates (the whole menu). */
export const CLOSE_ROOT = '__root__'

/** Resolve a button's close target to its generated wire name ('' = none). */
function closeRef(el: ButtonElement, ctx: EmitContext): string {
  if (!el.props.close) return ''
  if (el.props.close === CLOSE_ROOT) return ctx.rootParent
  return ctx.names.get(el.props.close) ?? ''
}

export interface ButtonElement extends BaseElement {
  type: 'button'
  props: ButtonProps
}

function oxide(el: ButtonElement, ctx: EmitContext): string[] {
  const parent = esc(parentRef(el, ctx))
  const name = esc(nameRef(el, ctx))
  // CuiButton's Button block carries the command + color; the label is a separate child element.
  const close = closeRef(el, ctx)
  const style = look(el)
  const extra = [
    ...STATE_KEYS.flatMap((x) => (style[x] ? [`${x[0].toUpperCase()}${x.slice(1)} = "${style[x]}"`] : [])),
    ...(style.fadeDuration ? [`FadeDuration = ${style.fadeDuration}f`] : []),
    ...(el.props.disabled ? ['Interactable = false'] : []),
    ...(el.props.material ? [`Material = "${esc(el.props.material)}"`] : []),
  ]
  const lines = [
    'container.Add(new CuiButton',
    '{',
    '    Button =',
    '    {',
    `        Command = "${esc(el.props.command)}",`,
    ...(close ? [`        Close = "${esc(close)}",`] : []),
    `        Color = "${style.color}"`,
    '    },',
    '    RectTransform =',
    '    {',
    `        AnchorMin = "${anchorPair(el.anchorMin)}",`,
    `        AnchorMax = "${anchorPair(el.anchorMax)}",`,
    `        OffsetMin = "${offsetPair(el.offsetMin)}",`,
    `        OffsetMax = "${offsetPair(el.offsetMax)}"`,
    '    }',
    `}, "${parent}", "${name}");`,
    '',
  ]
  return addFields(lines, extra)
}

function carbon(el: ButtonElement, ctx: EmitContext): string[] {
  // CreateButton(parent, pos, offset, command, color, isProtected, name); close chains SetButtonClose.
  const close = closeRef(el, ctx)
  const style = look(el)
  const states = STATE_KEYS.flatMap((x) => (style[x] ? [`${x}: "${style[x]}"`] : []))
  const calls =
    (states.length ? `.SetButtonColors(${states.join(', ')}, fadeDuration: ${style.fadeDuration}f)` : '') +
    (el.props.disabled ? '.SetButtonInteractable(false)' : '') +
    (el.props.material ? `.SetButtonMaterial("${esc(el.props.material)}")` : '')
  const lines = [
    `cui.v2.CreateButton("${esc(parentRef(el, ctx))}",`,
    `    ${posExpr(el)},`,
    `    ${offExpr(el)},`,
    `    "${esc(el.props.command)}", "${style.color}", ${el.props.isProtected}, "${esc(nameRef(el, ctx))}")${close ? `` : `;`}`,
    ...(close ? [`    .SetButtonClose("${esc(close)}");`] : []),
    '',
  ]
  return chain(lines, calls)
}

function adduiComponents(el: ButtonElement, ctx: EmitContext): CuiComponent[] {
  const close = closeRef(el, ctx)
  return [{ type: 'UnityEngine.UI.Button', command: el.props.command, ...(close ? { close } : {}), ...look(el), ...(el.props.disabled ? { interactable: false } : {}), ...(el.props.material ? { material: el.props.material } : {}) }]
}

/** Seed a centered child Text label filling the button (reuses the Text element wholesale). */
function seedChildren(btn: ButtonElement, mk: ChildFactory) {
  const label = mk('text', btn.id)
  label.name = `${btn.name} Label`
  label.anchorMin = { x: 0, y: 0 }
  label.anchorMax = { x: 1, y: 1 }
  label.offsetMin = { x: 0, y: 0 }
  label.offsetMax = { x: 0, y: 0 }
  label.passthrough = true // grabbing the caption grabs the button; Alt-click to reach the caption
  if (label.type === 'text') label.props.text = 'Button'
  return [label]
}

export const buttonDefinition: ElementDefinition<ButtonElement> = {
  type: 'button',
  label: 'Button',
  create({ id, n, parentId, index, color: fill }: CreateArgs): ButtonElement {
    // A button is always a fixed-size box (never a full-stretch container), staggered on add.
    return { id, name: `Button.${n}`, parentId, type: 'button', ...staggeredBox(index, 80, 22), props: { color: fill, command: '', isProtected: true } }
  },
  cloneProps(el) {
    return {
      ...el.props,
      color: { ...el.props.color },
      ...(el.props.tabSwitch ? { tabSwitch: { ...el.props.tabSwitch } } : {}),
      ...(el.props.activeColor ? { activeColor: { ...el.props.activeColor } } : {}),
      ...(el.props.states ? { states: { ...el.props.states } } : {}),
    }
  },
  seedChildren,
  oxide,
  carbon,
  adduiComponents,
}
