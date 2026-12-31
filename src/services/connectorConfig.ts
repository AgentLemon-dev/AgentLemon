export const SITE_ORIGIN = 'https://agentlemon.web.app'
/**
 * The address people see: links, and the screen where they approve an app.
 * SITE_ORIGIN stays the old one for the catalog.
 */
export const LINK_ORIGIN = 'https://agentlemon.dev'
/**
 * Pages allowed to answer an approval. The old address stays so a screen opened
 * there just before a deploy can still finish.
 */
export const CONSENT_ORIGINS = [LINK_ORIGIN, SITE_ORIGIN]
export const CONNECTOR_ORIGIN =
  'https://agentlemon-connector.lesslimit.workers.dev'
export const ACCOUNT_RESOURCE = `${CONNECTOR_ORIGIN}/account/mcp`
export const READ = 'items:read'
export const WRITE = 'items:write'
