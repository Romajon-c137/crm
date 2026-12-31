export const probeKey = (tenantId: string, id: string) => 'pbx:' + tenantId + ':' + id
export const isLive = (at: number | null, now = Date.now()) => !!at && now - at >= 0 && now - at < 30000
