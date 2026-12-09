export const WORKSPACE_DEAL_EVENT = 'workspace.deal.activity'

export type WorkspaceDealEvent = {
  tenantId: string
  userId: string
  dealId: string
  kind: 'deal' | 'whatsapp'
  messageId?: string
}
