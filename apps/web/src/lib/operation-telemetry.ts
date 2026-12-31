export const operationChangeEvent = "portfolio:operation-change"

export function notifyOperationChange(workspaceId: string) {
  window.dispatchEvent(new CustomEvent(operationChangeEvent, { detail: workspaceId }))
}
