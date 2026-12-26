/**
 * Product variant domain rules shared by main and the renderer (feature 13).
 * Option axes are single-valued (OQ-45); every variant is a `products` row whose
 * stored display name is `<group name> (<variant label>)` (FR-VAR-15).
 */

export const VARIANT_GROUP_NAME_MAX_LENGTH = 100
export const OPTION_AXIS_MAX_LENGTH = 30
export const VARIANT_LABEL_MAX_LENGTH = 40
export const MIN_VARIANTS_ON_CREATE = 2
export const MAX_VARIANTS_PER_GROUP = 20

// Intentionally matches C0/C1 control characters; shared with product name rules.
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_PATTERN = /[\u0000-\u001f\u007f]/

export function variantDisplayName(groupName: string, variantLabel: string): string {
  return `${groupName.trim()} (${variantLabel.trim()})`
}

export function groupNameError(value: string): string | null {
  const name = value.trim()
  if (name.length < 1) return 'Enter a group name.'
  if (name.length > VARIANT_GROUP_NAME_MAX_LENGTH) return 'Use at most 100 characters.'
  if (CONTROL_CHAR_PATTERN.test(name)) return 'That name contains unsupported characters.'
  return null
}

export function optionAxisError(value: string): string | null {
  const axis = value.trim()
  if (axis.length < 1) return 'Enter the option name.'
  if (axis.length > OPTION_AXIS_MAX_LENGTH) return 'Use at most 30 characters.'
  if (CONTROL_CHAR_PATTERN.test(axis)) return 'That name contains unsupported characters.'
  return null
}

export function variantLabelError(value: string): string | null {
  const label = value.trim()
  if (label.length < 1) return 'Enter an option value.'
  if (label.length > VARIANT_LABEL_MAX_LENGTH) return 'Use at most 40 characters.'
  if (CONTROL_CHAR_PATTERN.test(label)) return 'That name contains unsupported characters.'
  return null
}

/** Card label inside the locked Sales product grid (FR-VAR-16, OQ-43). */
export function gridVariantName(
  name: string,
  groupName?: string | null,
  variantLabel?: string | null,
): string {
  return groupName && variantLabel ? `${groupName} · ${variantLabel}` : name
}
