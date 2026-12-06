// What every tool file shares: the shape of a tool and its arguments' schema.
export type Content = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string }

export interface Tool {
  name: string
  description: string
  /** JSON Schema of the arguments. */
  input: Record<string, unknown>
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
  run(chapter: string, args: Record<string, unknown>): Promise<string | Content[]> | string | Content[]
}

/** A JSON Schema object of the given properties (all required unless listed as optional). */
export const schema = (properties: Record<string, unknown>, optional: string[] = []) => ({
  type: "object",
  properties,
  required: Object.keys(properties).filter((k) => !optional.includes(k)),
  additionalProperties: false,
})
