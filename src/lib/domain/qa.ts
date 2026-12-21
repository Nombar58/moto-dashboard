import { Prisma, QaResult, QaStage } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import {
    BadRequestError,
    ConflictError,
    NotFoundError,
} from '@/lib/api/response'
import { round2 } from '@/lib/domain/coa'
import { assertTimestampChain, DomainError } from '@/lib/domain/fifo'

export const QA_INSPECTION_INCLUDE = {
    spec: true,
    inspector: {
        select: { id: true, fullName: true, email: true },
    },
    retestOf: {
        select: {
            id: true,
            lotNo: true,
            stage: true,
            inspectedAt: true,
            result: true,
            ffaPct: true,
            mcPct: true,
            moisturePct: true,
        },
    },
    retests: {
        orderBy: [{ inspectedAt: 'asc' }, { id: 'asc' }],
        select: {
            id: true,
            inspectedAt: true,
            result: true,
            ffaPct: true,
            mcPct: true,
            moisturePct: true,
        },
    },
} satisfies Prisma.QaInspectionInclude

export const COA_INCLUDE = {
    customer: true,
    product: true,
    spec: true,
    issuer: {
        select: { id: true, fullName: true, email: true },
    },
    delivery: {
        include: {
            salesOrder: {
                include: {
                    lines: {
                        orderBy: { id: 'asc' },
                        include: {
                            product: { select: { sku: true, name: true } },
                        },
                    },
                },
            },
            items: {
                orderBy: { id: 'asc' },
                include: {
                    packaging: {
                        include: {
                            consolidation: {
                                include: {
                                    sources: {
                                        orderBy: { id: 'asc' },
                                        select: { lotNo: true },
                                    },
                                },
                            },
                        },
                    },
                    cracklingLot: {
                        include: {
                            product: { select: { sku: true, name: true } },
                            sources: {
                                orderBy: { id: 'asc' },
                                select: { batchNo: true },
                            },
                        },
                    },
                },
            },
        },
    },
    consolidation: {
        include: {
            sources: {
                orderBy: { id: 'asc' },
                select: { lotNo: true },
            },
        },
    },
    cracklingLot: {
        include: {
            product: { select: { sku: true, name: true } },
            sources: {
                orderBy: { id: 'asc' },
                select: { batchNo: true },
            },
        },
    },
} satisfies Prisma.CoaCertificateInclude

export function defaultSpecCodeForStage(stage: QaStage): 'FG-OIL' | 'CK-MOIST' {
    return stage === QaStage.CRACKLING ? 'CK-MOIST' : 'FG-OIL'
}

/**
 * Resolves the upstream lot entity (`FinishGood`, `Consolidation`, or `CracklingLot`)
 * and returns its canonical `lotNo` and production/collection timestamp `sourceAt`.
 */
export async function resolveInspectionSourceTx(
    tx: DbTx,
    input: { lotNo: string; stage: QaStage },
): Promise<{ canonicalLotNo: string; sourceAt: Date }> {
    const trimmed = input.lotNo.trim()

    if (input.stage === QaStage.POST_PRODUCTION) {
        const batchNo = trimmed.startsWith('FG-') ? trimmed.slice(3) : trimmed
        const fg = await tx.finishGood.findUnique({
            where: { batchNo },
        })
        if (!fg) {
            throw new NotFoundError(
                `FinishGood lot ${trimmed} not found for POST_PRODUCTION inspection`,
                { lotNo: trimmed, batchNo },
            )
        }
        return {
            canonicalLotNo: `FG-${fg.batchNo}`,
            sourceAt: new Date(fg.endedAt),
        }
    }

    if (input.stage === QaStage.POST_CONSOLIDATION) {
        const cl = await tx.consolidation.findUnique({
            where: { clLotNo: trimmed },
        })
        if (!cl) {
            throw new NotFoundError(
                `Consolidation lot ${trimmed} not found for POST_CONSOLIDATION inspection`,
                { lotNo: trimmed },
            )
        }
        return {
            canonicalLotNo: cl.clLotNo,
            sourceAt: new Date(cl.consolidatedAt),
        }
    }

    const ck = await tx.cracklingLot.findUnique({
        where: { ckLotNo: trimmed },
    })
    if (!ck) {
        throw new NotFoundError(
            `Crackling lot ${trimmed} not found for CRACKLING inspection`,
            { lotNo: trimmed },
        )
    }
    return {
        canonicalLotNo: ck.ckLotNo,
        sourceAt: new Date(ck.collectedAt),
    }
}

export interface ResolvedQaSpec {
    id: number
    specCode: string
    specVersion: number
    stage: QaStage
    maxFfaPct: unknown
    maxMcPct: unknown
    maxMoisturePct: unknown
    active: boolean
}

/**
 * Resolves the target `QaSpec` (specific version or latest active version for `specCode`)
 * and verifies compatibility with the inspection stage.
 */
export async function resolveQaSpecTx(
    tx: DbTx,
    input: {
        stage: QaStage
        specCode?: string | null
        specVersion?: number | null
    },
): Promise<ResolvedQaSpec> {
    const specCode = input.specCode?.trim() || defaultSpecCodeForStage(input.stage)

    if (input.stage === QaStage.CRACKLING && specCode !== 'CK-MOIST') {
        throw new BadRequestError(
            `CRACKLING inspections must use CK-MOIST spec (got ${specCode})`,
            'INVALID_QA_SPEC',
            { stage: input.stage, specCode },
        )
    }
    if (input.stage !== QaStage.CRACKLING && specCode !== 'FG-OIL') {
        throw new BadRequestError(
            `${input.stage} inspections must use FG-OIL spec (got ${specCode})`,
            'INVALID_QA_SPEC',
            { stage: input.stage, specCode },
        )
    }

    const spec =
        input.specVersion != null
            ? await tx.qaSpec.findUnique({
                  where: {
                      specCode_specVersion: {
                          specCode,
                          specVersion: input.specVersion,
                      },
                  },
              })
            : await tx.qaSpec.findFirst({
                  where: { specCode, active: true },
                  orderBy: { specVersion: 'desc' },
              })

    if (!spec) {
        throw new NotFoundError(
            `Active QA spec not found for ${specCode}${
                input.specVersion != null ? ` v${input.specVersion}` : ''
            }`,
            { specCode, specVersion: input.specVersion },
        )
    }

    return spec
}

/**
 * Evaluates PASS / FAIL against spec limits (`maxFfaPct`, `maxMcPct`, `maxMoisturePct`).
 */
export function evaluateQaInspectionResult(
    spec: ResolvedQaSpec,
    metrics: {
        stage: QaStage
        ffaPct: number | null
        mcPct: number | null
        moisturePct: number | null
    },
): QaResult {
    if (metrics.stage === QaStage.CRACKLING) {
        const limit =
            spec.maxMoisturePct != null ? Number(spec.maxMoisturePct) : null
        if (metrics.moisturePct === null || limit === null) {
            throw new BadRequestError(
                'Crackling evaluation requires moisturePct and spec maxMoisturePct',
                'INVALID_QA_METRICS',
            )
        }
        return round2(metrics.moisturePct) <= round2(limit)
            ? QaResult.PASS
            : QaResult.FAIL
    }

    const maxFfa = spec.maxFfaPct != null ? Number(spec.maxFfaPct) : null
    const maxMc = spec.maxMcPct != null ? Number(spec.maxMcPct) : null
    if (
        metrics.ffaPct === null ||
        metrics.mcPct === null ||
        maxFfa === null ||
        maxMc === null
    ) {
        throw new BadRequestError(
            'Oil evaluation requires ffaPct, mcPct, and FG-OIL spec limits',
            'INVALID_QA_METRICS',
        )
    }

    return round2(metrics.ffaPct) <= round2(maxFfa) &&
        round2(metrics.mcPct) <= round2(maxMc)
        ? QaResult.PASS
        : QaResult.FAIL
}

/**
 * Enforces strictly increasing timestamp ordering for a retest (`retest.inspectedAt > original.inspectedAt`)
 * and ensures matching `lotNo` and `stage`.
 */
export function assertStrictRetestTimestamp(
    label: string,
    earlier: Date,
    later: Date,
): void {
    const earlierDate = new Date(earlier)
    const laterDate = new Date(later)
    if (laterDate.getTime() <= earlierDate.getTime()) {
        throw new DomainError(
            400,
            'INVALID_TIMESTAMP_ORDER',
            `Invalid timestamp order for ${label}: ${laterDate.toISOString()} must be strictly after ${earlierDate.toISOString()}`,
            {
                label,
                before: earlierDate.toISOString(),
                after: laterDate.toISOString(),
            },
        )
    }
}

export async function validateRetestTargetTx(
    tx: DbTx,
    input: {
        retestOfId: number
        lotNo: string
        stage: QaStage
        inspectedAt: Date
    },
) {
    const original = await tx.qaInspection.findUnique({
        where: { id: input.retestOfId },
    })
    if (!original) {
        throw new NotFoundError(
            `Original QA inspection #${input.retestOfId} not found`,
            { retestOfId: input.retestOfId },
        )
    }
    if (original.lotNo !== input.lotNo || original.stage !== input.stage) {
        throw new BadRequestError(
            `Retest must match original inspection lotNo (${original.lotNo}) and stage (${original.stage})`,
            'INVALID_RETEST_TARGET',
            {
                retestOfId: input.retestOfId,
                expectedLotNo: original.lotNo,
                expectedStage: original.stage,
                lotNo: input.lotNo,
                stage: input.stage,
            },
        )
    }

    assertStrictRetestTimestamp(
        `retest.inspectedAt > original.inspectedAt (#${original.id})`,
        original.inspectedAt,
        input.inspectedAt,
    )

    return original
}

export async function assertInspectionTimestampsTx(
    tx: DbTx,
    input: {
        sourceAt: Date
        inspectedAt: Date
        now: Date
        retestOfId?: number | null
        childRetests?: ReadonlyArray<{ id: number; inspectedAt: Date }>
    },
): Promise<void> {
    assertTimestampChain([
        {
            label: 'inspectedAt >= sourceAt',
            before: input.sourceAt,
            after: input.inspectedAt,
        },
        {
            label: 'inspectedAt <= now',
            before: input.inspectedAt,
            after: input.now,
        },
    ])

    if (input.retestOfId != null) {
        const parent = await tx.qaInspection.findUnique({
            where: { id: input.retestOfId },
            select: { id: true, inspectedAt: true },
        })
        if (parent) {
            assertStrictRetestTimestamp(
                `retest.inspectedAt > original.inspectedAt (#${parent.id})`,
                parent.inspectedAt,
                input.inspectedAt,
            )
        }
    }

    if (input.childRetests && input.childRetests.length > 0) {
        for (const child of input.childRetests) {
            assertStrictRetestTimestamp(
                `childRetest.inspectedAt > original.inspectedAt (#${child.id})`,
                input.inspectedAt,
                child.inspectedAt,
            )
        }
    }
}

export async function assertInspectionDeletableTx(
    tx: DbTx,
    id: number,
): Promise<void> {
    const childCount = await tx.qaInspection.count({
        where: { retestOfId: id },
    })
    if (childCount > 0) {
        throw new ConflictError(
            `Cannot delete QA inspection #${id} because ${childCount} retest record(s) reference it`,
            'DOWNSTREAM_DEPENDENCY_EXISTS',
            { id, retestCount: childCount },
        )
    }
}

export interface CoaTestResultRow {
    parameter: string
    method: string
    specLimit: string
    result: string
    unit: string
    status: 'PASS' | 'FAIL'
}

export interface PrintableCoaPayload {
    coaNo: string
    issuedAt: string
    status: string
    company: {
        name: string
        subtitle: string
        address: string
        email?: string
    }
    customer: {
        code: string
        name: string
        taxId: string | null
        contactName: string | null
        phone: string | null
        email: string | null
        address: string | null
    }
    product: {
        sku: string
        name: string
        description: string | null
    }
    references: {
        deliveryNo: string | null
        soNumber: string | null
        customerPoRef: string | null
        deliveryDate: string | null
        dispatchedAt: string | null
        vehicleNo: string | null
        clLotNo: string | null
        ckLotNo: string | null
        clLotNos: string[]
        ckLotNos: string[]
        batchNos: string[]
        packageNos: string[]
        totalNetKg: number | null
        mfgDate?: string | null
        bbfDate?: string | null
        testDate?: string | null
    }
    spec: {
        specCode: string
        specVersion: number
        stage: QaStage
        maxFfaPct: number | null
        maxMcPct: number | null
        maxMoisturePct: number | null
    }
    testRows: CoaTestResultRow[]
    overallResult: 'PASS' | 'FAIL'
    signOff: {
        issuedByName: string
        issuedByEmail: string | null
        inspectorTitle: string
        approvedByName?: string
        qaManagerTitle: string
        signatureUrl?: string
    }
}

function addMonthsIso(sourceDate: Date, months: number): string {
    const bangkokMs = sourceDate.getTime() + 7 * 60 * 60 * 1000
    const d = new Date(bangkokMs)
    const year = d.getUTCFullYear()
    const targetMonth = d.getUTCMonth() + months
    const day = d.getUTCDate()
    const shifted = new Date(Date.UTC(year, targetMonth, 1, 5, 0, 0))
    const lastDayOfTargetMonth = new Date(
        Date.UTC(
            shifted.getUTCFullYear(),
            shifted.getUTCMonth() + 1,
            0,
        ),
    ).getUTCDate()
    shifted.setUTCDate(Math.min(day, lastDayOfTargetMonth))
    return shifted.toISOString()
}

function formatSpecLimit(value: number): string {
    const rounded = Math.round(value * 100) / 100
    const oneDec = Math.round(value * 10) / 10
    const text =
        Math.abs(rounded - oneDec) < 0.001
            ? rounded.toFixed(1)
            : rounded.toFixed(2)
    return `≤ ${text}`
}

export function buildCoaPrintPayload(
    coa: Prisma.CoaCertificateGetPayload<{ include: typeof COA_INCLUDE }>,
): PrintableCoaPayload {
    const ffaPct = coa.ffaPct != null ? round2(Number(coa.ffaPct)) : null
    const mcPct = coa.mcPct != null ? round2(Number(coa.mcPct)) : null
    const moisturePct =
        coa.moisturePct != null ? round2(Number(coa.moisturePct)) : null

    const maxFfaPct =
        coa.spec.maxFfaPct != null ? round2(Number(coa.spec.maxFfaPct)) : null
    const maxMcPct =
        coa.spec.maxMcPct != null ? round2(Number(coa.spec.maxMcPct)) : null
    const maxMoisturePct =
        coa.spec.maxMoisturePct != null
            ? round2(Number(coa.spec.maxMoisturePct))
            : null

    const testRows: CoaTestResultRow[] = []

    if (coa.specCode === 'CK-MOIST' || moisturePct !== null) {
        const pass =
            moisturePct !== null &&
            maxMoisturePct !== null &&
            moisturePct <= maxMoisturePct
        testRows.push(
            {
                parameter: 'Appearance',
                method: 'Visual Inspection',
                specLimit: 'Golden brown crisp crackling',
                result: 'Conforms',
                unit: '-',
                status: 'PASS',
            },
            {
                parameter: 'Odor',
                method: 'Organoleptic Inspection',
                specLimit: 'Characteristic beef crackling odor',
                result: 'Conforms',
                unit: '-',
                status: 'PASS',
            },
            {
                parameter: 'Moisture',
                method: 'AOAC 950.46 (Oven Drying)',
                specLimit:
                    maxMoisturePct !== null
                        ? formatSpecLimit(maxMoisturePct)
                        : 'N/A',
                result: moisturePct !== null ? moisturePct.toFixed(2) : '—',
                unit: '%',
                status: pass ? 'PASS' : 'FAIL',
            },
        )
    } else {
        const ffaPass =
            ffaPct !== null && maxFfaPct !== null && ffaPct <= maxFfaPct
        const mcPass = mcPct !== null && maxMcPct !== null && mcPct <= maxMcPct
        testRows.push(
            {
                parameter: 'Appearance',
                method: 'Visual Inspection',
                specLimit: 'Yellow to light yellow fat/oil',
                result: 'Conforms',
                unit: '-',
                status: 'PASS',
            },
            {
                parameter: 'Odor',
                method: 'Organoleptic Inspection',
                specLimit: 'Characteristic beef tallow odor',
                result: 'Conforms',
                unit: '-',
                status: 'PASS',
            },
            {
                parameter: 'Moisture',
                method: 'AOCS Ca 2c-25 (Gravimetric)',
                specLimit:
                    maxMcPct !== null ? formatSpecLimit(maxMcPct) : 'N/A',
                result: mcPct !== null ? mcPct.toFixed(2) : '—',
                unit: '%',
                status: mcPass ? 'PASS' : 'FAIL',
            },
            {
                parameter: 'Free fatty acid (as oleic acid)',
                method: 'AOCS Ca 5a-40 (Titration)',
                specLimit:
                    maxFfaPct !== null ? formatSpecLimit(maxFfaPct) : 'N/A',
                result: ffaPct !== null ? ffaPct.toFixed(2) : '—',
                unit: '%',
                status: ffaPass ? 'PASS' : 'FAIL',
            },
        )
    }

    const overallResult: 'PASS' | 'FAIL' =
        testRows.length > 0 && testRows.every((r) => r.status === 'PASS')
            ? 'PASS'
            : 'FAIL'

    const deliveryItems = coa.delivery?.items ?? []
    const packageNos = deliveryItems
        .map((it) => it.packageNo)
        .filter((p): p is string => Boolean(p))
    const deliveryClLotNos = Array.from(
        new Set(
            deliveryItems
                .map((it) => it.packaging?.clLotNo)
                .filter((cl): cl is string => Boolean(cl)),
        ),
    )
    const clLotNos =
        deliveryClLotNos.length > 0
            ? deliveryClLotNos
            : coa.clLotNo
              ? [coa.clLotNo]
              : []
    const deliveryCkLotNos = Array.from(
        new Set(
            deliveryItems
                .map((it) => it.ckLotNo)
                .filter((ck): ck is string => Boolean(ck)),
        ),
    )
    const ckLotNos =
        deliveryCkLotNos.length > 0
            ? deliveryCkLotNos
            : coa.ckLotNo
              ? [coa.ckLotNo]
              : []
    const toBatchNo = (lotNo: string) => lotNo.trim().replace(/^FG-/i, '')
    const deliveryBatchNos: string[] = []
    for (const it of deliveryItems) {
        for (const src of it.packaging?.consolidation?.sources ?? []) {
            const bt = toBatchNo(src.lotNo)
            if (bt) deliveryBatchNos.push(bt)
        }
        for (const src of it.cracklingLot?.sources ?? []) {
            const bt = src.batchNo.trim()
            if (bt) deliveryBatchNos.push(bt)
        }
    }
    const fallbackBatchNos: string[] = []
    if (deliveryBatchNos.length === 0) {
        for (const src of coa.consolidation?.sources ?? []) {
            const bt = toBatchNo(src.lotNo)
            if (bt) fallbackBatchNos.push(bt)
        }
        for (const src of coa.cracklingLot?.sources ?? []) {
            const bt = src.batchNo.trim()
            if (bt) fallbackBatchNos.push(bt)
        }
    }
    const batchNos = Array.from(
        new Set(
            deliveryBatchNos.length > 0 ? deliveryBatchNos : fallbackBatchNos,
        ),
    )
    const totalNetKg =
        deliveryItems.length > 0
            ? Number(
                  deliveryItems
                      .reduce((sum, it) => sum + Number(it.kg ?? 0), 0)
                      .toFixed(3),
              )
            : coa.consolidation
              ? Number(coa.consolidation.outputKg)
              : coa.cracklingLot
                ? Number(coa.cracklingLot.remainingKg)
                : null

    const mfgSourceDate = coa.consolidation?.consolidatedAt
        ? new Date(coa.consolidation.consolidatedAt)
        : coa.cracklingLot?.collectedAt
          ? new Date(coa.cracklingLot.collectedAt)
          : new Date(coa.issuedAt)
    const issuedAtDate = new Date(coa.issuedAt)

    return {
        coaNo: coa.coaNo,
        issuedAt: issuedAtDate.toISOString(),
        status: coa.status,
        company: {
            name: 'MOTO FOODS CO.,LTD.',
            subtitle: 'E-Mail : admin@moto-food.com',
            address:
                '225/1 Moo 3 Nong Bua Sala, Mueang Nakhon Ratchasima, Nakhon Ratchasima 30000',
            email: 'admin@moto-food.com',
        },
        customer: {
            code: coa.customer.code,
            name: coa.customer.name,
            taxId: coa.customer.taxId ?? null,
            contactName: coa.customer.contactName ?? null,
            phone: coa.customer.phone ?? null,
            email: coa.customer.email ?? null,
            address: coa.customer.address ?? null,
        },
        product: {
            sku: coa.product.sku,
            name: coa.product.name,
            description: coa.product.description ?? null,
        },
        references: {
            deliveryNo: coa.deliveryNo ?? null,
            soNumber: coa.delivery?.soNumber ?? null,
            customerPoRef: coa.delivery?.salesOrder?.customerPoRef ?? null,
            deliveryDate: coa.delivery?.deliveryDate
                ? new Date(coa.delivery.deliveryDate).toISOString()
                : null,
            dispatchedAt: coa.delivery?.dispatchedAt
                ? new Date(coa.delivery.dispatchedAt).toISOString()
                : null,
            vehicleNo: coa.delivery?.vehicleNo ?? null,
            clLotNo: coa.clLotNo ?? clLotNos[0] ?? null,
            ckLotNo: coa.ckLotNo ?? ckLotNos[0] ?? null,
            clLotNos,
            ckLotNos,
            batchNos,
            packageNos,
            totalNetKg,
            mfgDate: mfgSourceDate.toISOString(),
            bbfDate: addMonthsIso(mfgSourceDate, 6),
            testDate: issuedAtDate.toISOString(),
        },
        spec: {
            specCode: coa.spec.specCode,
            specVersion: coa.spec.specVersion,
            stage: coa.spec.stage,
            maxFfaPct,
            maxMcPct,
            maxMoisturePct,
        },
        testRows,
        overallResult,
        signOff: {
            issuedByName: coa.issuer?.fullName ?? 'QA Inspector',
            issuedByEmail: coa.issuer?.email ?? null,
            inspectorTitle: 'Issued / Tested By (QA Inspector)',
            approvedByName: '(Miss Phornthip Saetan)',
            qaManagerTitle: 'QA/QC Manager',
            signatureUrl: '/img/coa/signature-qa-manager.png',
        },
    }
}
