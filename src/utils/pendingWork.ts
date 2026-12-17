export const PENDING_WORK_UPDATED_EVENT = 'mf:pending-work-updated'

export function notifyPendingWorkUpdated(): void {
    if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event(PENDING_WORK_UPDATED_EVENT))
    }
}
