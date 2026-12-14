import ExcelJS from 'exceljs'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
    getSharedIntegrationPrisma,
    resetSharedIntegrationHarness,
    WORKBOOK_PATH,
} from './helpers/in-memory-prisma'
import { round3 } from '@/lib/domain/fifo'
import {
    AUDIT_REPORT_SHEETS,
    exportAuditReportWorkbook,
    exportHistoryReplayWorkbook,
    HISTORY_REPLAY_SHEETS,
    replayHistoryWorkbookTx,
} from '@/lib/excel/exporter'
import {
    parseAuditWorkbook,
    parseAuditWorkbookBuffer,
} from '@/lib/excel/seed-parser'

vi.mock('@/lib/db', async () => {
    const { getSharedIntegrationPrisma } = await import('./helpers/in-memory-prisma')
    return { prisma: getSharedIntegrationPrisma() }
})

function sumBy<T>(rows: T[], pick: (row: T) => number): number {
    return round3(rows.reduce((sum, r) => sum + pick(r), 0))
}

describe('Integration: 26-Sheet Excel Round-Trip & Zero Weight Drift', () => {
    beforeEach(async () => {
        await resetSharedIntegrationHarness()
    })

    it('exports all 26 sheets from seeded DB and re-parses with exact row counts and zero weight drift vs Mockup_Audit_FIFO.xlsx', async () => {
        const prisma = getSharedIntegrationPrisma()
        const original = await parseAuditWorkbook(WORKBOOK_PATH)

        const exportedBuffer = await exportHistoryReplayWorkbook(prisma)
        expect(exportedBuffer.byteLength).toBeGreaterThan(10_000)

        const wb = new ExcelJS.Workbook()
        await wb.xlsx.load(new Uint8Array(exportedBuffer).buffer)
        expect(wb.worksheets.map((ws) => ws.name)).toEqual([...HISTORY_REPLAY_SHEETS])

        const reparsed = await parseAuditWorkbookBuffer(exportedBuffer)

        // Exact 26-sheet row counts
        expect(reparsed.suppliers.length).toBe(original.suppliers.length)
        expect(reparsed.customers.length).toBe(original.customers.length)
        expect(reparsed.rawMaterials.length).toBe(original.rawMaterials.length)
        expect(reparsed.products.length).toBe(original.products.length)
        expect(reparsed.tanks.length).toBe(original.tanks.length)
        expect(reparsed.packagingTypes.length).toBe(original.packagingTypes.length)
        expect(reparsed.coldCabinets.length).toBe(original.coldCabinets.length)
        expect(reparsed.receivings.length).toBe(original.receivings.length)
        expect(reparsed.receivingSuppliers.length).toBe(original.receivingSuppliers.length)
        expect(reparsed.coldPutAways.length).toBe(original.coldPutAways.length)
        expect(reparsed.requisitions.length).toBe(original.requisitions.length)
        expect(reparsed.requisitionIssues.length).toBe(original.requisitionIssues.length)
        expect(reparsed.requisitionReturns.length).toBe(original.requisitionReturns.length)
        expect(reparsed.batches.length).toBe(original.batches.length)
        expect(reparsed.finishGoods.length).toBe(original.finishGoods.length)
        expect(reparsed.cracklingLots.length).toBe(original.cracklingLots.length)
        expect(reparsed.cracklingSources.length).toBe(original.cracklingSources.length)
        expect(reparsed.qaInspections.length).toBe(original.qaInspections.length)
        expect(reparsed.tankPutAways.length).toBe(original.tankPutAways.length)
        expect(reparsed.consolidations.length).toBe(original.consolidations.length)
        expect(reparsed.consolidationSources.length).toBe(original.consolidationSources.length)
        expect(reparsed.packaging.length).toBe(original.packaging.length)
        expect(reparsed.salesOrders.length).toBe(original.salesOrders.length)
        expect(reparsed.salesOrderLines.length).toBe(original.salesOrderLines.length)
        expect(reparsed.deliveries.length).toBe(original.deliveries.length)
        expect(reparsed.deliveryItems.length).toBe(original.deliveryItems.length)

        // Zero weight drift across key operational sheets
        expect(sumBy(reparsed.receivings, (r) => r.netKg)).toBe(
            sumBy(original.receivings, (r) => r.netKg),
        )
        expect(sumBy(reparsed.receivings, (r) => r.remainingKg)).toBe(
            sumBy(original.receivings, (r) => r.remainingKg),
        )
        expect(sumBy(reparsed.requisitionIssues, (i) => i.kg)).toBe(
            sumBy(original.requisitionIssues, (i) => i.kg),
        )
        expect(sumBy(reparsed.finishGoods, (f) => f.oilKg)).toBe(
            sumBy(original.finishGoods, (f) => f.oilKg),
        )
        expect(sumBy(reparsed.finishGoods, (f) => f.cracklingKg)).toBe(
            sumBy(original.finishGoods, (f) => f.cracklingKg),
        )
        expect(sumBy(reparsed.consolidations, (c) => c.outputKg)).toBe(
            sumBy(original.consolidations, (c) => c.outputKg),
        )
        expect(sumBy(reparsed.consolidations, (c) => c.remainingKg)).toBe(
            sumBy(original.consolidations, (c) => c.remainingKg),
        )
        expect(sumBy(reparsed.packaging, (p) => p.netKg)).toBe(
            sumBy(original.packaging, (p) => p.netKg),
        )
        expect(sumBy(reparsed.deliveryItems, (d) => d.kg)).toBe(
            sumBy(original.deliveryItems, (d) => d.kg),
        )

        // Re-verify QA retest linkage count matches source workbook
        const origRetestCount = original.qaInspections.filter(
            (q) => q.retestOfIndex !== null,
        ).length
        const reparsedRetestCount = reparsed.qaInspections.filter(
            (q) => q.retestOfIndex !== null,
        ).length
        expect(reparsedRetestCount).toBe(origRetestCount)

        // Also verify replayHistoryWorkbookTx round-trips back into the DB cleanly
        const replayCounts = await prisma.$transaction((tx) =>
            replayHistoryWorkbookTx(tx, reparsed),
        )
        expect(replayCounts.receivings).toBe(145)
        expect(replayCounts.batches).toBe(78)
        expect(replayCounts.deliveries).toBe(20)
        expect(replayCounts.deliveryItems).toBe(46)

        // And verify the 7-sheet Audit Report workbook builds cleanly
        const auditBuf = await exportAuditReportWorkbook(prisma)
        const auditWb = new ExcelJS.Workbook()
        await auditWb.xlsx.load(new Uint8Array(auditBuf).buffer)
        expect(auditWb.worksheets.map((ws) => ws.name)).toEqual([
            ...AUDIT_REPORT_SHEETS,
        ])
    })
})
