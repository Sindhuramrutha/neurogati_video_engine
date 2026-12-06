// The agents' instructions are Markdown files beside the code (src/prompts/), bundled as text by the build.
declare module "*.md" {
  const text: string
  export default text
}
