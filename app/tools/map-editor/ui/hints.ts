import { computed, type Ref } from 'vue'
import type { Editor } from '../editor'
import { isOnZones } from '../model/zone-actions'

/** What the mouse and the keys do right now, for the line at the bottom. */
export const useHints = (editor: Editor, isWalking: Ref<boolean>, isNoclip: Ref<boolean>) => computed<[string, string][]>(() => {
  const { route, logic, sculpt, paint, tool, place, gizmo } = editor
  if (isNoclip.value) return [['W A S D', 'fly through anything'], ['Shift', 'faster'], ['Space', 'up'], ['C', 'slower'], ['L', 'light'], ['O', 'walk again'], ['Esc', 'stop walking']]
  if (isWalking.value) return [['W A S D', 'walk'], ['Shift', 'run'], ['Space', 'jump'], ['C', 'crouch'], ['L', 'light'], ['E', 'open doors'], ['Tab', 'clothes'], ['O', 'noclip'], ['G', 'step out of the body']]
  if (logic.isDrawing && logic.tab === 'zones' && editor.zones.shape !== 'outline') return [['Drag', editor.zones.shape === 'sphere' ? 'from the middle outward' : 'from one corner to the other'], ['Esc', 'cancel']]
  if (route.isDrawing || logic.isDrawing) return [['Click', 'next point'], ['Backspace', 'one back'], ['Enter', 'finish'], ['Esc', 'cancel']]
  const look: [string, string] = ['Right button', 'look and fly with W A S D']
  if (tool.value === 'place') {
    if (place.isScatter) return place.mix.length || place.path || place.custom ? [['Drag', 'to scatter'], ['Ctrl drag', 'to erase'], ['[ ]', 'size'], ['Esc', 'stop'], look] : [['Click', 'prefabs at the bottom to scatter them'], look]
    if (!place.path && !place.custom) return [['Drag', 'a prefab from below onto the map'], ['Shift P', 'find one by its name'], look]
    return [['Click', 'to place'], ['Drag', 'to turn it'], ['Shift wheel', 'turn'], ['Ctrl wheel', 'size'], ['Esc', 'stop'], look]
  }
  if (tool.value === 'measure') return editor.measured.value.length ? [['Click', 'to go on'], ['Backspace', 'one back'], ['Esc', 'clear'], look] : [['Click', 'where to start'], look]
  const sizes: [string, string][] = [['S and move', 'size and strength'], ['Shift wheel', 'size'], look]
  if (tool.value === 'sculpt' && sculpt.mode === 'ramp') return [['Drag', 'from one end of the slope to the other'], ['Shift wheel', 'width'], look]
  if (tool.value === 'sculpt' && sculpt.mode === 'stamp') return editor.stamp.isCopying ? [['Drag', 'a circle around the land to copy'], ['Esc', 'cancel']] : [['Click', 'to stamp'], ['Drag', 'to size and turn it, with Ctrl the height'], ['S and move', 'size and height'], ['R', 'turn'], look]
  if (tool.value === 'sculpt') return [['Drag', 'to shape'], ...(/^(raise|lower|smooth|sharpen)$/.test(sculpt.mode) ? [['Ctrl', 'the other way'] as [string, string]] : []), ...(sculpt.mode === 'height' ? [['Alt click', 'take a height'] as [string, string]] : []), ['Shift', 'smooth'], ...sizes]
  if (tool.value === 'paint') return [['Drag', 'to paint'], ...(paint.layer === 'look' ? [] : [['Ctrl', 'take away'] as [string, string]]), ...(paint.layer === 'splat' || paint.layer === 'biome' ? [['Shift', 'soften'] as [string, string]] : []), ...(paint.layer === 'look' ? [] : [['Alt click', 'pick up'] as [string, string]]), ...sizes]
  const points: [string, string][] = editor.nodes.value.size
    ? [['Drag', 'the arrows or a point'], ['Ctrl click', 'one more'], ...(editor.nodes.value.size > 1 ? [['W E R', 'move, turn, scale'] as [string, string]] : []), ['Del', 'delete'], ['Esc', 'let go'], look]
    : [['Click', 'a point'], ['Drag', 'a box around several'], ['Double click', 'the line for a new point'], ['Esc', 'done'], look]
  if (tool.value === 'paths') return route.key === null ? [['Click', 'a road to change it'], look] : points
  if (tool.value === 'logic' && logic.tab === 'wires') return logic.from ? [['Click', 'what the wire goes to'], ['Esc', 'cancel']] : [['Click', 'a thing with sockets'], look]
  if (isOnZones(editor) && !editor.nodes.value.size) return logic.key === null ? [['Click', 'a zone to change it'], look] : [['Drag', 'a handle'], ['F', 'look at it'], ['Ctrl D', 'duplicate'], ['Del', 'delete'], ['Esc', 'done'], look]
  if (tool.value === 'logic' && logic.key !== null) return points
  if (tool.value === 'logic' && logic.tab === 'npcs') return [['Click', 'a route to change it'], look]
  if (tool.value === 'logic') return [look, ['Middle button', 'move the view'], ['Wheel', 'zoom']]
  if (editor.selected.value.length) return [['W E R', 'move, turn, scale'], ...(gizmo.value === 'move' ? [['Ctrl drag the middle', 'onto a surface'], ['Ctrl Shift', 'and tilt with the ground']] as [string, string][] : []), ['Ctrl drag', 'slowly'], ['Alt drag', 'go around it'], ['Shift drag', 'a copy'], ['Right click', 'more'], ['Shift right click', 'what is behind'], look]
  return [['Click', 'to select'], ['Shift right click', 'all under the pointer'], ['Drag', 'a box around several'], look, ['Middle button', 'move the view'], ['Wheel', 'zoom']]
})
