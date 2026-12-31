export const SITE_ORIGIN = 'https://agentlemon.web.app'
/**
 * The address in links people read. SITE_ORIGIN stays the old one: the app
 * approval screen and the catalog are served and checked against it.
 */
export const LINK_ORIGIN = 'https://agentlemon.dev'
export const CONNECTOR_ORIGIN =
  'https://agentlemon-connector.lesslimit.workers.dev'
export const ACCOUNT_RESOURCE = `${CONNECTOR_ORIGIN}/account/mcp`
export const READ = 'items:read'
export const WRITE = 'items:write'
