import { describe, expect, it } from "vitest"

import { formatHandle } from "@/lib/user"

describe("formatHandle", () => {
  it("adds the @ when the API sends a bare handle", () => {
    expect(formatHandle("ada")).toBe("@ada")
  })

  it("keeps a single @ when the API already sent one", () => {
    expect(formatHandle("@ada")).toBe("@ada")
    expect(formatHandle("@@ada")).toBe("@ada")
  })

  it("ignores surrounding whitespace", () => {
    expect(formatHandle("  ada ")).toBe("@ada")
  })
})
