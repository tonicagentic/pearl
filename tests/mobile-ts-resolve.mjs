/** Resolve extensionless relative imports to `.ts` for Node's type-stripping loader. */
export async function resolve(specifier, context, nextResolve) {
  // These tests exercise the mobile send pipeline under Node, without Metro.
  if (specifier === "expo-crypto" && context.parentURL?.endsWith("/chat/send-request.ts")) {
    return nextResolve("node:crypto", context);
  }
  if (
    (specifier.startsWith("./") || specifier.startsWith("../"))
    && !/\.[cm]?[jt]sx?$/.test(specifier)
  ) {
    try {
      return await nextResolve(`${specifier}.ts`, context);
    } catch {
      // fall through
    }
  }
  return nextResolve(specifier, context);
}
