import type { Component } from 'vue'

export interface MenuItem {
  label: string
  icon?: Component
  /** Smaller text on the right, like a shortcut. */
  hint?: string
  isDanger?: boolean
  isDisabled?: boolean
  /** Present for items that can be on or off. They leave the menu open. */
  isChecked?: boolean
  /** Starts a new group. */
  isFirst?: boolean
  run?: () => void
  items?: MenuItem[]
}
