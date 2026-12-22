import type { CanvasConfig, DataSource, DesignerElement } from './types'

export interface LayoutData {
  elements: DesignerElement[]
  /** Missing in layouts saved before data sources existed. */
  dataSources?: DataSource[]
  canvas: CanvasConfig
}

export interface Layout {
  id: string
  name: string
  data: LayoutData
  updatedAt: number
  /** Path like "UI/HUD". Missing means it is in no folder. */
  folder?: string
  /** What it looked like when it was last opened, so a bad edit can be taken back. */
  backup?: LayoutData
}

export interface Example {
  id: string
  name: string
  hint: string
  category: 'element' | 'fill' | 'modifier' | 'showcase'
  data: LayoutData
}

/** Every key is present, because this is assigned over the canvas of the layout before it. */
export function defaultCanvas(): CanvasConfig {
  return { aspect: '16:9', rootLayer: 'Overlay', rootName: '', plugin: undefined }
}

export const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value))

/** Brings a layout from storage, a file or an example up to date. The canvas size used to be stored and is fixed now. */
export function migrateLayoutData(data: LayoutData): LayoutData {
  data.elements ??= []
  data.dataSources ??= []
  const canvas = (data.canvas ??= defaultCanvas()) as CanvasConfig & { referenceWidth?: number; referenceHeight?: number }
  delete canvas.referenceWidth
  delete canvas.referenceHeight
  return data
}
