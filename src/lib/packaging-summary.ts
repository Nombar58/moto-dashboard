export interface DrumIbcPackageSummaryInput {
    packagingTypeCode: string
    tareKg?: string | number | null
    containerNo?: string | null
}

export interface DrumIbcTareSummary {
    packageCount: number
    totalContainers: number
    totalTareKg: number
}

const CONTAINER_COUNT_PATTERN = /^(\d+)\s*(?:DRUM|IBC)\b/i

export function extractDrumIbcContainerCount(
    containerNo: string | null | undefined,
): number {
    if (!containerNo) {
        return 1
    }
    const match = containerNo.trim().match(CONTAINER_COUNT_PATTERN)
    if (!match) {
        return 1
    }
    const parsed = Number.parseInt(match[1], 10)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1
}

export function summarizeDrumIbcTare(
    packages: ReadonlyArray<DrumIbcPackageSummaryInput> | null | undefined,
): DrumIbcTareSummary {
    if (!packages || packages.length === 0) {
        return { packageCount: 0, totalContainers: 0, totalTareKg: 0 }
    }

    let packageCount = 0
    let totalContainers = 0
    let totalTareKg = 0

    for (const pkg of packages) {
        if (
            pkg.packagingTypeCode !== 'DRUM' &&
            pkg.packagingTypeCode !== 'IBC'
        ) {
            continue
        }
        packageCount += 1
        totalContainers += extractDrumIbcContainerCount(pkg.containerNo)
        totalTareKg += Number(pkg.tareKg ?? 0) || 0
    }

    const roundedTare = Math.round((totalTareKg + Number.EPSILON) * 1000) / 1000
    return {
        packageCount,
        totalContainers,
        totalTareKg: roundedTare === 0 ? 0 : roundedTare,
    }
}
