// eve embeds these local instruction assets at build time.
declare module "*.md?raw" {
  const markdown: string;
  export default markdown;
}
