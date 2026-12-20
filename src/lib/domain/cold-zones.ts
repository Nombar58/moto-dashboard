export const DEFAULT_CABINET_ZONE_COUNTS: Record<string, number> = {
    'CS-001': 6,
    'CS-002': 6,
    'CS-003': 12,
}

/**
 * Resolves the zone count for a cold storage cabinet, preferring an explicit
 * positive integer from the database and falling back to MOTO defaults
 * (`CS-001`: 6, `CS-002`: 6, `CS-003`: 12, otherwise 6).
 */
export function resolveCabinetZoneCount(
    cabinetCode: string,
    zoneCount?: number | null,
): number {
    if (
        typeof zoneCount === 'number' &&
        Number.isFinite(zoneCount) &&
        zoneCount > 0
    ) {
        return Math.trunc(zoneCount)
    }
    return DEFAULT_CABINET_ZONE_COUNTS[cabinetCode] ?? 6
}

/**
 * Builds the ordered list of zone codes (`['Z1', 'Z2', ..., 'Z{n}']`) for a cabinet.
 */
export function buildCabinetZones(
    cabinetCode: string,
    zoneCount?: number | null,
): string[] {
    const count = resolveCabinetZoneCount(cabinetCode, zoneCount)
    return Array.from({ length: count }, (_, idx) => `Z${idx + 1}`)
}

/**
 * Normalizes user-provided zone codes to canonical `Z{n}` format (e.g. `'z3'` -> `'Z3'`,
 * `'Zone 3'` -> `'Z3'`, `'3'` -> `'Z3'`). Returns `null` for empty/missing input.
 */
export function normalizeZoneCode(
    raw: string | null | undefined,
): string | null {
    if (raw === null || raw === undefined) {
        return null
    }
    const trimmed = raw.trim()
    if (!trimmed) {
        return null
    }
    const zoneMatch = /^(?:ZONE\s*|Z)?(\d+)$/i.exec(trimmed)
    if (zoneMatch) {
        const num = Number(zoneMatch[1])
        if (Number.isInteger(num) && num > 0) {
            return `Z${num}`
        }
    }
    return trimmed.toUpperCase()
}

/**
 * Checks whether a normalized zone code belongs to a cabinet's valid zone range.
 */
export function isValidZoneForCabinet(
    cabinetCode: string,
    zoneCode: string,
    zoneCount?: number | null,
): boolean {
    const normalized = normalizeZoneCode(zoneCode)
    if (!normalized) {
        return false
    }
    return buildCabinetZones(cabinetCode, zoneCount).includes(normalized)
}

/**
 * Formats a cold storage location label (`CS-001 · Z1` or `CS-001` when unzoned).
 */
export function formatColdLocation(
    cabinetCode: string,
    zoneCode?: string | null,
): string {
    const normalized = normalizeZoneCode(zoneCode)
    return normalized ? `${cabinetCode} · ${normalized}` : cabinetCode
}
