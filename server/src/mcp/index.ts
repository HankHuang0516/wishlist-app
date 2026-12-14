/**
 * Legacy stdio MCP server: DISABLED (dispatch #26, P0).
 *
 * The old server exposed every wishlist in the system as one resource, and
 * tools that accepted an arbitrary `userId`, with no authentication at all.
 * Anyone who could run this process against the database could read all
 * users' data and write as any user.
 *
 * It is intentionally not replaced here: remote, authenticated MCP access is
 * provided by the /mcp Streamable HTTP endpoint with per-worker keys
 * (see src/mcp/workerMcp.ts). This entry point stays as a hard stop so old
 * launch commands fail loudly instead of silently serving data.
 */
console.error(
  "wishlist-app legacy stdio MCP is disabled: it had no authentication. " +
    "Use the authenticated remote /mcp endpoint with a worker key instead."
);
process.exit(1);
