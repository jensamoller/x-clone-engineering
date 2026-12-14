type DisplayNameUser = { name?: string | null; email: string }

export function getDisplayName(user: DisplayNameUser): string {
  return user.name?.trim() || user.email.split("@")[0]
}

/** A handle as shown on screen: always with exactly one leading "@", however the API sent it. */
export function formatHandle(handle: string): string {
  return `@${handle.trim().replace(/^@+/, "")}`
}
