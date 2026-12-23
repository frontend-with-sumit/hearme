import { describe, expect, it } from "vitest";

import { fillTokens } from "./fill-tokens";

describe("fillTokens", () => {
  it("fills every token, including a repeated one", () => {
    expect(fillTokens("{step}/{total} of {total}", { step: 1, total: 4 })).toBe(
      "1/4 of 4",
    );
  });

  it("leaves an unknown token as written", () => {
    expect(fillTokens("Hello {name}", {})).toBe("Hello {name}");
  });
});
