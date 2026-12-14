import ExcelJS from 'exceljs'
import { QaStage, type PrismaClient, type Role } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import { round3, simulateTankChronology } from '@/lib/domain/fifo'
import { round2 } from '@/lib/domain/coa'
import type { ParsedAuditWorkbook } from '@/lib/excel/seed-parser'

export const HISTORY_REPLAY_SHEETS = [
    'Suppliers',
    'Customers',
    'RawMaterials',
    'Products',
    'Tanks',
    'PackagingTypes',
    'ColdCabinets',
    'Receivings',
    'ReceivingSuppliers',
    'ColdPutAways',
    'Requisitions',
    'RequisitionIssues',
    'RequisitionReturns',
    'Batches',
    'FinishGoods',
    'CracklingLots',
    'CracklingSources',
    'QaInspections',
    'TankPutAways',
    'Consolidations',
    'ConsolidationSources',
    'Packaging',
    'SalesOrders',
    'SalesOrderLines',
    'Deliveries',
    'DeliveryItems',
] as const

export const AUDIT_REPORT_SHEETS = [
    'FIFO_Audit',
    'Tank_Balance_Audit',
    'Yield_Summary',
    'QA_Summary',
    'SO_Variance',
    'Open_Stock',
    'Trace_Links',
] as const

const BANGKOK_DATETIME_FMT = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Bangkok',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
})

function formatBangkokDateTime(value: Date | string | null | undefined): string | null {
    if (!value) {
        return null
    }
    const date = value instanceof Date ? value : new Date(value)
    if (Number.isNaN(date.getTime())) {
        return null
    }
    const parts = BANGKOK_DATETIME_FMT.formatToParts(date)
    const get = (type: string) =>
        parts.find((p) => p.type === type)?.value ?? '00'
    const hour = get('hour') === '24' ? '00' : get('hour')
    return `${get('year')}-${get('month')}-${get('day')} ${hour}:${get('minute')}:${get('second')}`
}

function toNum(value: unknown): number | null {
    if (value === null || value === undefined || value === '') {
        return null
    }
    const n = Number(value)
    return Number.isFinite(n) ? n : null
}

function appendSheet(
    wb: ExcelJS.Workbook,
    name: string,
    headers: readonly string[],
    rows: unknown[][],
): void {
    const ws = wb.addWorksheet(name)
    const headerRow = ws.addRow([...headers])
    headerRow.font = { bold: true }
    for (const row of rows) {
        ws.addRow(row)
    }
}

async function workbookToBuffer(wb: ExcelJS.Workbook): Promise<Buffer> {
    const raw = await wb.xlsx.writeBuffer()
    return Buffer.isBuffer(raw) ? raw : Buffer.from(raw)
}

/**
 * Generates a 26-sheet `.xlsx` Buffer whose worksheet names and column headers
 * match `Mockup_Audit_FIFO.xlsx` exactly for History Replay & Seed round-tripping.
 */
export async function exportHistoryReplayWorkbook(
    prisma: PrismaClient,
): Promise<Buffer> {
    const [
        suppliers,
        customers,
        rawMaterials,
        products,
        tanks,
        packagingTypes,
        coldCabinets,
        receivings,
        receivingSuppliers,
        coldPutAways,
        requisitions,
        requisitionIssues,
        requisitionReturns,
        batches,
        finishGoods,
        cracklingLots,
        cracklingSources,
        qaInspections,
        tankPutAways,
        consolidations,
        consolidationSources,
        packaging,
        salesOrders,
        salesOrderLines,
        deliveries,
        deliveryItems,
    ] = await Promise.all([
        prisma.supplier.findMany({ orderBy: { code: 'asc' } }),
        prisma.customer.findMany({ orderBy: { code: 'asc' } }),
        prisma.rawMaterial.findMany({ orderBy: { sku: 'asc' } }),
        prisma.product.findMany({ orderBy: { sku: 'asc' } }),
        prisma.tank.findMany({ orderBy: { code: 'asc' } }),
        prisma.packagingType.findMany({ orderBy: { code: 'asc' } }),
        prisma.coldCabinet.findMany({ orderBy: { code: 'asc' } }),
        prisma.receiving.findMany({
            orderBy: [{ receivedAt: 'asc' }, { lotNo: 'asc' }],
        }),
        prisma.receivingSupplier.findMany({ orderBy: { id: 'asc' } }),
        prisma.coldPutAway.findMany({ orderBy: [{ at: 'asc' }, { id: 'asc' }] }),
        prisma.requisition.findMany({
            orderBy: [{ requestedAt: 'asc' }, { requisitionNo: 'asc' }],
        }),
        prisma.requisitionIssue.findMany({
            orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.requisitionReturn.findMany({
            orderBy: [{ at: 'asc' }, { id: 'asc' }],
        }),
        prisma.batch.findMany({
            orderBy: [{ batchDate: 'asc' }, { batchNo: 'asc' }],
        }),
        prisma.finishGood.findMany({ orderBy: { batchNo: 'asc' } }),
        prisma.cracklingLot.findMany({
            orderBy: [{ collectedAt: 'asc' }, { ckLotNo: 'asc' }],
        }),
        prisma.cracklingSource.findMany({ orderBy: { id: 'asc' } }),
        prisma.qaInspection.findMany({
            orderBy: [{ inspectedAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.tankPutAway.findMany({
            orderBy: [{ at: 'asc' }, { lotNo: 'asc' }],
        }),
        prisma.consolidation.findMany({
            orderBy: [{ consolidatedAt: 'asc' }, { clLotNo: 'asc' }],
        }),
        prisma.consolidationSource.findMany({ orderBy: { id: 'asc' } }),
        prisma.packaging.findMany({
            orderBy: [{ packagedAt: 'asc' }, { packageNo: 'asc' }],
        }),
        prisma.salesOrder.findMany({
            orderBy: [{ orderDate: 'asc' }, { soNumber: 'asc' }],
        }),
        prisma.salesOrderLine.findMany({ orderBy: { id: 'asc' } }),
        prisma.delivery.findMany({
            orderBy: [{ deliveryDate: 'asc' }, { deliveryNo: 'asc' }],
        }),
        prisma.deliveryItem.findMany({ orderBy: { id: 'asc' } }),
    ])

    const qaIdToRow = new Map<number, number>()
    qaInspections.forEach((qa, idx) => {
        qaIdToRow.set(qa.id, idx + 2) // 1-based Excel row (header is row 1)
    })

    const wb = new ExcelJS.Workbook()

    appendSheet(
        wb,
        'Suppliers',
        [
            'code',
            'name',
            'taxId',
            'contactName',
            'phone',
            'email',
            'address',
            'province',
            'buyerName',
            'status',
            'aliases',
        ],
        suppliers.map((s) => [
            s.code,
            s.name,
            s.taxId,
            s.contactName,
            s.phone,
            s.email,
            s.address,
            s.province,
            s.buyerName,
            s.status,
            s.aliases,
        ]),
    )

    appendSheet(
        wb,
        'Customers',
        [
            'code',
            'name',
            'taxId',
            'contactName',
            'phone',
            'email',
            'address',
            'status',
        ],
        customers.map((c) => [
            c.code,
            c.name,
            c.taxId,
            c.contactName,
            c.phone,
            c.email,
            c.address,
            c.status,
        ]),
    )

    appendSheet(
        wb,
        'RawMaterials',
        ['sku', 'name', 'description', 'category', 'status'],
        rawMaterials.map((rm) => [
            rm.sku,
            rm.name,
            rm.description,
            rm.category,
            rm.status,
        ]),
    )

    appendSheet(
        wb,
        'Products',
        ['sku', 'name', 'description', 'status'],
        products.map((p) => [p.sku, p.name, p.description, p.status]),
    )

    appendSheet(
        wb,
        'Tanks',
        ['code', 'name', 'capacityKg', 'active'],
        tanks.map((t) => [t.code, t.name, toNum(t.capacityKg), t.active]),
    )

    appendSheet(
        wb,
        'PackagingTypes',
        ['code', 'name', 'unit', 'active'],
        packagingTypes.map((pt) => [pt.code, pt.name, pt.unit, pt.active]),
    )

    appendSheet(
        wb,
        'ColdCabinets',
        ['code', 'name', 'room', 'minTempC', 'maxTempC', 'status'],
        coldCabinets.map((cc) => [
            cc.code,
            cc.name,
            cc.room,
            toNum(cc.minTempC),
            toNum(cc.maxTempC),
            cc.status,
        ]),
    )

    appendSheet(
        wb,
        'Receivings',
        [
            'receivingNo',
            'lotNo',
            'receivedAt',
            'rawMaterialSku',
            'vehicleNo',
            'grossKg',
            'tareKg',
            'note',
        ],
        receivings.map((r) => [
            r.receivingNo,
            r.lotNo,
            formatBangkokDateTime(r.receivedAt),
            r.rawMaterialSku,
            r.vehicleNo,
            toNum(r.grossKg),
            toNum(r.tareKg),
            r.note,
        ]),
    )

    appendSheet(
        wb,
        'ReceivingSuppliers',
        ['lotNo', 'supplierCode', 'billedKg', 'unitPrice'],
        receivingSuppliers.map((rs) => [
            rs.lotNo,
            rs.supplierCode,
            toNum(rs.billedKg),
            toNum(rs.unitPrice),
        ]),
    )

    appendSheet(
        wb,
        'ColdPutAways',
        ['at', 'lotNo', 'cabinetCode', 'kg'],
        coldPutAways.map((cp) => [
            formatBangkokDateTime(cp.at),
            cp.lotNo,
            cp.cabinetCode,
            toNum(cp.kg),
        ]),
    )

    appendSheet(
        wb,
        'Requisitions',
        [
            'requisitionNo',
            'requestedAt',
            'neededAt',
            'rawMaterialSku',
            'kg',
            'note',
        ],
        requisitions.map((rq) => [
            rq.requisitionNo,
            formatBangkokDateTime(rq.requestedAt),
            formatBangkokDateTime(rq.neededAt),
            rq.rawMaterialSku,
            toNum(rq.kg),
            rq.note,
        ]),
    )

    appendSheet(
        wb,
        'RequisitionIssues',
        ['requisitionNo', 'round', 'issuedAt', 'lotNo', 'cabinetCode', 'kg'],
        requisitionIssues.map((ri) => [
            ri.requisitionNo,
            ri.round,
            formatBangkokDateTime(ri.issuedAt),
            ri.lotNo,
            ri.cabinetCode,
            toNum(ri.kg),
        ]),
    )

    appendSheet(
        wb,
        'RequisitionReturns',
        ['requisitionNo', 'at', 'lotNo', 'cabinetCode', 'kg'],
        requisitionReturns.map((rr) => [
            rr.requisitionNo,
            formatBangkokDateTime(rr.at),
            rr.lotNo,
            rr.cabinetCode,
            toNum(rr.kg),
        ]),
    )

    appendSheet(
        wb,
        'Batches',
        [
            'batchNo',
            'batchDate',
            'batchType',
            'requisitionNo',
            'hotOilTempC',
            'renderingTempC',
            'source',
            'ref',
            'tankCode',
            'kg',
            'startedAt',
            'endedAt',
            'note',
        ],
        batches.map((b) => [
            b.batchNo,
            formatBangkokDateTime(b.batchDate),
            b.batchType,
            b.requisitionNo,
            toNum(b.hotOilTempC),
            toNum(b.renderingTempC),
            b.source,
            b.ref,
            b.tankCode,
            toNum(b.initialOilKg),
            formatBangkokDateTime(b.startedAt),
            formatBangkokDateTime(b.endedAt),
            b.note,
        ]),
    )

    appendSheet(
        wb,
        'FinishGoods',
        ['batchNo', 'startedAt', 'endedAt', 'oilKg', 'cracklingKg'],
        finishGoods.map((fg) => [
            fg.batchNo,
            formatBangkokDateTime(fg.startedAt),
            formatBangkokDateTime(fg.endedAt),
            toNum(fg.oilKg),
            toNum(fg.cracklingKg),
        ]),
    )

    appendSheet(
        wb,
        'CracklingLots',
        ['ckLotNo', 'collectedAt', 'productSku'],
        cracklingLots.map((ck) => [
            ck.ckLotNo,
            formatBangkokDateTime(ck.collectedAt),
            ck.productSku,
        ]),
    )

    appendSheet(
        wb,
        'CracklingSources',
        ['ckLotNo', 'batchNo', 'kg'],
        cracklingSources.map((cs) => [cs.ckLotNo, cs.batchNo, toNum(cs.kg)]),
    )

    appendSheet(
        wb,
        'QaInspections',
        [
            'lotNo',
            'stage',
            'inspectedAt',
            'specCode',
            'ffaPct',
            'mcPct',
            'moisturePct',
            'retestOfRow',
        ],
        qaInspections.map((qa) => [
            qa.lotNo,
            qa.stage,
            formatBangkokDateTime(qa.inspectedAt),
            qa.specCode,
            toNum(qa.ffaPct),
            toNum(qa.mcPct),
            toNum(qa.moisturePct),
            qa.retestOfId !== null ? (qaIdToRow.get(qa.retestOfId) ?? null) : null,
        ]),
    )

    appendSheet(
        wb,
        'TankPutAways',
        ['at', 'lotNo', 'tankCode', 'kg'],
        tankPutAways.map((tp) => [
            formatBangkokDateTime(tp.at),
            tp.lotNo,
            tp.tankCode,
            toNum(tp.kg),
        ]),
    )

    appendSheet(
        wb,
        'Consolidations',
        ['clLotNo', 'consolidatedAt', 'destTankCode', 'outputKg'],
        consolidations.map((cl) => [
            cl.clLotNo,
            formatBangkokDateTime(cl.consolidatedAt),
            cl.destTankCode,
            toNum(cl.outputKg),
        ]),
    )

    appendSheet(
        wb,
        'ConsolidationSources',
        ['clLotNo', 'lotNo', 'tankCode', 'kg'],
        consolidationSources.map((cs) => [
            cs.clLotNo,
            cs.lotNo,
            cs.tankCode,
            toNum(cs.kg),
        ]),
    )

    appendSheet(
        wb,
        'Packaging',
        [
            'packagedAt',
            'clLotNo',
            'tankCode',
            'packageNo',
            'packagingTypeCode',
            'containerNo',
            'grossKg',
            'tareKg',
        ],
        packaging.map((pk) => [
            formatBangkokDateTime(pk.packagedAt),
            pk.clLotNo,
            pk.tankCode,
            pk.packageNo,
            pk.packagingTypeCode,
            pk.containerNo,
            toNum(pk.grossKg),
            toNum(pk.tareKg),
        ]),
    )

    appendSheet(
        wb,
        'SalesOrders',
        ['soNumber', 'customerCode', 'orderDate', 'customerPoRef'],
        salesOrders.map((so) => [
            so.soNumber,
            so.customerCode,
            formatBangkokDateTime(so.orderDate),
            so.customerPoRef,
        ]),
    )

    appendSheet(
        wb,
        'SalesOrderLines',
        ['soNumber', 'productSku', 'kg', 'unitPrice'],
        salesOrderLines.map((sol) => [
            sol.soNumber,
            sol.productSku,
            toNum(sol.kg),
            toNum(sol.unitPrice),
        ]),
    )

    appendSheet(
        wb,
        'Deliveries',
        [
            'deliveryNo',
            'soNumber',
            'customerCode',
            'deliveryDate',
            'dispatchedAt',
            'vehicleNo',
        ],
        deliveries.map((d) => [
            d.deliveryNo,
            d.soNumber,
            d.customerCode,
            formatBangkokDateTime(d.deliveryDate),
            formatBangkokDateTime(d.dispatchedAt),
            d.vehicleNo,
        ]),
    )

    appendSheet(
        wb,
        'DeliveryItems',
        ['deliveryNo', 'packageNo', 'ckLotNo', 'kg'],
        deliveryItems.map((di) => [
            di.deliveryNo,
            di.packageNo,
            di.ckLotNo,
            toNum(di.kg),
        ]),
    )

    return workbookToBuffer(wb)
}

/**
 * Generates the 7-sheet Audit Report `.xlsx` Buffer (`FIFO_Audit`, `Tank_Balance_Audit`,
 * `Yield_Summary`, `QA_Summary`, `SO_Variance`, `Open_Stock`, `Trace_Links`).
 * Respects role scoping (`PURCHASE` sees RM-SO data without internal Production/QA metrics).
 */
export async function exportAuditReportWorkbook(
    prisma: PrismaClient,
    options: { role?: Role } = {},
): Promise<Buffer> {
    const purchaseOnly = options.role === 'PURCHASE'

    const [
        suppliers,
        customers,
        tanks,
        receivings,
        receivingSuppliers,
        coldPutAways,
        requisitionIssues,
        batches,
        finishGoods,
        cracklingLots,
        cracklingSources,
        qaInspections,
        tankPutAways,
        consolidations,
        consolidationSources,
        packaging,
        salesOrders,
        salesOrderLines,
        deliveries,
        deliveryItems,
    ] = await Promise.all([
        prisma.supplier.findMany(),
        prisma.customer.findMany(),
        prisma.tank.findMany({ orderBy: { code: 'asc' } }),
        prisma.receiving.findMany({
            orderBy: [{ receivedAt: 'asc' }, { lotNo: 'asc' }],
        }),
        prisma.receivingSupplier.findMany(),
        prisma.coldPutAway.findMany(),
        prisma.requisitionIssue.findMany({
            orderBy: [{ issuedAt: 'asc' }, { id: 'asc' }],
        }),
        prisma.batch.findMany({
            orderBy: [{ batchDate: 'asc' }, { batchNo: 'asc' }],
        }),
        prisma.finishGood.findMany(),
        prisma.cracklingLot.findMany({
            orderBy: [{ collectedAt: 'asc' }, { ckLotNo: 'asc' }],
        }),
        prisma.cracklingSource.findMany(),
        prisma.qaInspection.findMany({
            orderBy: [{ inspectedAt: 'desc' }, { id: 'desc' }],
        }),
        prisma.tankPutAway.findMany(),
        prisma.consolidation.findMany({
            orderBy: [{ consolidatedAt: 'asc' }, { clLotNo: 'asc' }],
        }),
        prisma.consolidationSource.findMany(),
        prisma.packaging.findMany(),
        prisma.salesOrder.findMany({
            orderBy: [{ orderDate: 'asc' }, { soNumber: 'asc' }],
        }),
        prisma.salesOrderLine.findMany(),
        prisma.delivery.findMany({
            orderBy: [{ deliveryDate: 'asc' }, { deliveryNo: 'asc' }],
        }),
        prisma.deliveryItem.findMany(),
    ])

    const wb = new ExcelJS.Workbook()

    // 1. FIFO_Audit
    const coldByLot = new Map(coldPutAways.map((c) => [c.lotNo, c.cabinetCode]))
    const issuedByLot = new Map<string, typeof requisitionIssues>()
    for (const iss of requisitionIssues) {
        const list = issuedByLot.get(iss.lotNo) ?? []
        list.push(iss)
        issuedByLot.set(iss.lotNo, list)
    }

    const fifoRows: unknown[][] = []
    receivings.forEach((rm, idx) => {
        const issList = issuedByLot.get(rm.lotNo) ?? []
        const usedKg = round3(
            issList.reduce((sum, i) => sum + Number(i.kg), 0),
        )
        const remainingKg = round3(Number(rm.remainingKg))
        fifoRows.push([
            'RM',
            idx + 1,
            rm.lotNo,
            formatBangkokDateTime(rm.receivedAt),
            coldByLot.get(rm.lotNo) ?? null,
            round3(Number(rm.netKg)),
            usedKg,
            remainingKg,
            issList.map((i) => `${i.requisitionNo} (${Number(i.kg)})`).join(', '),
            remainingKg >= 0 ? 'PASS' : 'FAIL',
        ])
    })

    if (!purchaseOnly) {
        const pkgByCl = new Map<string, typeof packaging>()
        for (const p of packaging) {
            const list = pkgByCl.get(p.clLotNo) ?? []
            list.push(p)
            pkgByCl.set(p.clLotNo, list)
        }
        consolidations.forEach((cl, idx) => {
            const pkgs = pkgByCl.get(cl.clLotNo) ?? []
            const usedKg = round3(
                pkgs.reduce((sum, p) => sum + Number(p.netKg), 0),
            )
            const remainingKg = round3(Number(cl.remainingKg))
            fifoRows.push([
                'OIL',
                idx + 1,
                cl.clLotNo,
                formatBangkokDateTime(cl.consolidatedAt),
                cl.destTankCode,
                round3(Number(cl.outputKg)),
                usedKg,
                remainingKg,
                pkgs.map((p) => `${p.packageNo} (${Number(p.netKg)})`).join(', '),
                remainingKg >= 0 ? 'PASS' : 'FAIL',
            ])
        })
    }

    appendSheet(
        wb,
        'FIFO_Audit',
        [
            'ledgerType',
            'fifoSeq',
            'lotNo',
            'timestamp',
            'locationCode',
            'inputKg',
            'usedKg',
            'remainingKg',
            'linkedDocs',
            'fifoOrderOk',
        ],
        fifoRows,
    )

    // 2. Tank_Balance_Audit
    const clByNo = new Map(consolidations.map((c) => [c.clLotNo, c]))
    const tankRows: unknown[][] = []
    if (!purchaseOnly) {
        for (const tank of tanks) {
            const tpa = tankPutAways.filter((t) => t.tankCode === tank.code)
            const cs = consolidationSources.filter(
                (s) => s.tankCode === tank.code,
            )
            const cls = consolidations.filter(
                (c) => c.destTankCode === tank.code,
            )
            const pks = packaging.filter((p) => p.tankCode === tank.code)

            const events = [
                ...tpa.map((r) => ({
                    at: r.at,
                    deltaKg: Number(r.kg),
                    ref: `TankPutAway:${r.lotNo}`,
                    stageOrder: 1,
                })),
                ...cs.map((r) => ({
                    at:
                        clByNo.get(r.clLotNo)?.consolidatedAt ??
                        new Date(0),
                    deltaKg: -Number(r.kg),
                    ref: `ConsolidationSource:${r.clLotNo}:${r.lotNo}`,
                    stageOrder: 2,
                })),
                ...cls.map((r) => ({
                    at: r.consolidatedAt,
                    deltaKg: Number(r.outputKg),
                    ref: `Consolidation:${r.clLotNo}`,
                    stageOrder: 3,
                })),
                ...pks.map((r) => ({
                    at: r.packagedAt,
                    deltaKg: -Number(r.netKg),
                    ref: `Packaging:${r.packageNo}`,
                    stageOrder: 4,
                })),
            ]
            const sim = simulateTankChronology(Number(tank.capacityKg), events)
            const inflow = round3(
                events
                    .filter((e) => e.deltaKg > 0)
                    .reduce((s, e) => s + e.deltaKg, 0),
            )
            const outflow = round3(
                events
                    .filter((e) => e.deltaKg < 0)
                    .reduce((s, e) => s + Math.abs(e.deltaKg), 0),
            )
            tankRows.push([
                tank.code,
                tank.name,
                round3(Number(tank.capacityKg)),
                inflow,
                outflow,
                round3(inflow - outflow),
                sim.minKg,
                sim.maxKg,
                sim.valid ? 'PASS' : 'FAIL',
                sim.violationRef ?? null,
            ])
        }
    }

    appendSheet(
        wb,
        'Tank_Balance_Audit',
        [
            'tankCode',
            'tankName',
            'capacityKg',
            'totalInflowKg',
            'totalOutflowKg',
            'endingBalanceKg',
            'minSimulatedKg',
            'maxSimulatedKg',
            'chronologyValid',
            'violationRef',
        ],
        tankRows,
    )

    // 3. Yield_Summary
    const issuedByReq = new Map<string, number>()
    for (const iss of requisitionIssues) {
        issuedByReq.set(
            iss.requisitionNo,
            round3((issuedByReq.get(iss.requisitionNo) ?? 0) + Number(iss.kg)),
        )
    }
    const fgByBatch = new Map(finishGoods.map((f) => [f.batchNo, f]))
    const yieldRows: unknown[][] = []
    if (!purchaseOnly) {
        for (const b of batches) {
            const rmIssuedKg = issuedByReq.get(b.requisitionNo) ?? 0
            const fg = fgByBatch.get(b.batchNo)
            const oilKg = fg ? round3(Number(fg.oilKg)) : 0
            const cracklingKg = fg ? round3(Number(fg.cracklingKg)) : 0
            const oilYieldPct =
                rmIssuedKg > 0 ? round2((oilKg / rmIssuedKg) * 100) : 0
            const ckYieldPct =
                rmIssuedKg > 0 ? round2((cracklingKg / rmIssuedKg) * 100) : 0
            const totalYieldPct = round2(oilYieldPct + ckYieldPct)
            const yieldStatus =
                rmIssuedKg > 0 && (oilYieldPct < 55 || oilYieldPct > 85)
                    ? 'ABNORMAL'
                    : 'NORMAL'

            yieldRows.push([
                b.batchNo,
                formatBangkokDateTime(b.batchDate),
                b.batchType,
                rmIssuedKg,
                oilKg,
                cracklingKg,
                oilYieldPct,
                ckYieldPct,
                totalYieldPct,
                yieldStatus,
                b.isBackdated,
            ])
        }
    }

    appendSheet(
        wb,
        'Yield_Summary',
        [
            'batchNo',
            'batchDate',
            'batchType',
            'rmIssuedKg',
            'oilKg',
            'cracklingKg',
            'oilYieldPct',
            'cracklingYieldPct',
            'totalYieldPct',
            'yieldStatus',
            'isBackdated',
        ],
        yieldRows,
    )

    // 4. QA_Summary
    const qaRows: unknown[][] = purchaseOnly
        ? []
        : qaInspections.map((q) => [
              q.id,
              q.lotNo,
              q.stage,
              formatBangkokDateTime(q.inspectedAt),
              q.specCode,
              q.specVersion,
              toNum(q.ffaPct),
              toNum(q.mcPct),
              toNum(q.moisturePct),
              q.result,
              q.retestOfId,
          ])

    appendSheet(
        wb,
        'QA_Summary',
        [
            'inspectionId',
            'lotNo',
            'stage',
            'inspectedAt',
            'specCode',
            'specVersion',
            'ffaPct',
            'mcPct',
            'moisturePct',
            'result',
            'retestOfId',
        ],
        qaRows,
    )

    // 5. SO_Variance
    const custByCode = new Map(customers.map((c) => [c.code, c]))
    const orderedBySo = new Map<string, number>()
    for (const line of salesOrderLines) {
        orderedBySo.set(
            line.soNumber,
            round3((orderedBySo.get(line.soNumber) ?? 0) + Number(line.kg)),
        )
    }
    const itemsByDn = new Map<string, typeof deliveryItems>()
    for (const item of deliveryItems) {
        const list = itemsByDn.get(item.deliveryNo) ?? []
        list.push(item)
        itemsByDn.set(item.deliveryNo, list)
    }
    const deliveredBySo = new Map<string, number>()
    for (const d of deliveries) {
        if (!d.soNumber) continue
        const dnKg = (itemsByDn.get(d.deliveryNo) ?? []).reduce(
            (s, i) => s + Number(i.kg),
            0,
        )
        deliveredBySo.set(
            d.soNumber,
            round3((deliveredBySo.get(d.soNumber) ?? 0) + dnKg),
        )
    }

    const soRows = salesOrders.map((so) => {
        const orderedKg = orderedBySo.get(so.soNumber) ?? 0
        const deliveredKg = deliveredBySo.get(so.soNumber) ?? 0
        return [
            so.soNumber,
            so.customerCode,
            custByCode.get(so.customerCode)?.name ?? so.customerCode,
            formatBangkokDateTime(so.orderDate),
            so.status,
            orderedKg,
            deliveredKg,
            round3(orderedKg - deliveredKg),
        ]
    })

    appendSheet(
        wb,
        'SO_Variance',
        [
            'soNumber',
            'customerCode',
            'customerName',
            'orderDate',
            'status',
            'orderedKg',
            'deliveredKg',
            'varianceKg',
        ],
        soRows,
    )

    // 6. Open_Stock
    const openStockRows: unknown[][] = []
    for (const rm of receivings) {
        const rem = round3(Number(rm.remainingKg))
        if (rem > 0) {
            openStockRows.push([
                'RAW_MATERIAL',
                rm.lotNo,
                coldByLot.get(rm.lotNo) ?? null,
                rm.rawMaterialSku,
                formatBangkokDateTime(rm.receivedAt),
                round3(Number(rm.netKg)),
                rem,
            ])
        }
    }
    if (!purchaseOnly) {
        for (const cl of consolidations) {
            const rem = round3(Number(cl.remainingKg))
            if (rem > 0) {
                openStockRows.push([
                    'CONSOLIDATED_OIL',
                    cl.clLotNo,
                    cl.destTankCode,
                    'TALLOW',
                    formatBangkokDateTime(cl.consolidatedAt),
                    round3(Number(cl.outputKg)),
                    rem,
                ])
            }
        }
        for (const ck of cracklingLots) {
            const rem = round3(Number(ck.remainingKg))
            if (rem > 0) {
                openStockRows.push([
                    'CRACKLING',
                    ck.ckLotNo,
                    'WAREHOUSE',
                    ck.productSku,
                    formatBangkokDateTime(ck.collectedAt),
                    null,
                    rem,
                ])
            }
        }
    }

    appendSheet(
        wb,
        'Open_Stock',
        [
            'stockType',
            'code',
            'locationCode',
            'skuOrProduct',
            'receivedOrCollectedAt',
            'initialKg',
            'remainingKg',
        ],
        openStockRows,
    )

    // 7. Trace_Links
    const pkgByNo = new Map(packaging.map((p) => [p.packageNo, p]))
    const batchByNo = new Map(batches.map((b) => [b.batchNo, b]))
    const issuesByReq = new Map<string, typeof requisitionIssues>()
    for (const iss of requisitionIssues) {
        const list = issuesByReq.get(iss.requisitionNo) ?? []
        list.push(iss)
        issuesByReq.set(iss.requisitionNo, list)
    }
    const clSourcesByCl = new Map<string, typeof consolidationSources>()
    for (const cs of consolidationSources) {
        const list = clSourcesByCl.get(cs.clLotNo) ?? []
        list.push(cs)
        clSourcesByCl.set(cs.clLotNo, list)
    }
    const ckSourcesByCk = new Map<string, typeof cracklingSources>()
    for (const cs of cracklingSources) {
        const list = ckSourcesByCk.get(cs.ckLotNo) ?? []
        list.push(cs)
        ckSourcesByCk.set(cs.ckLotNo, list)
    }
    const supByRm = new Map<string, string[]>()
    for (const rs of receivingSuppliers) {
        const list = supByRm.get(rs.lotNo) ?? []
        list.push(rs.supplierCode)
        supByRm.set(rs.lotNo, list)
    }
    const rmByLot = new Map(receivings.map((r) => [r.lotNo, r]))
    void suppliers

    const traceRows = deliveries.map((d) => {
        const dItems = itemsByDn.get(d.deliveryNo) ?? []
        const deliveredKg = round3(
            dItems.reduce((sum, i) => sum + Number(i.kg), 0),
        )
        const pkgOrCk = new Set<string>()
        const clSet = new Set<string>()
        const btSet = new Set<string>()
        const rmSet = new Set<string>()
        const supSet = new Set<string>()

        for (const item of dItems) {
            if (item.packageNo) {
                pkgOrCk.add(item.packageNo)
                const pk = pkgByNo.get(item.packageNo)
                if (pk) {
                    clSet.add(pk.clLotNo)
                    for (const cs of clSourcesByCl.get(pk.clLotNo) ?? []) {
                        const batchNo = cs.lotNo.startsWith('FG-')
                            ? cs.lotNo.slice(3)
                            : cs.lotNo
                        btSet.add(batchNo)
                    }
                }
            }
            if (item.ckLotNo) {
                pkgOrCk.add(item.ckLotNo)
                for (const cks of ckSourcesByCk.get(item.ckLotNo) ?? []) {
                    btSet.add(cks.batchNo)
                }
            }
        }

        for (const batchNo of btSet) {
            const b = batchByNo.get(batchNo)
            if (b) {
                for (const iss of issuesByReq.get(b.requisitionNo) ?? []) {
                    rmSet.add(iss.lotNo)
                    for (const sc of supByRm.get(iss.lotNo) ?? []) {
                        supSet.add(sc)
                    }
                }
            }
        }

        let earliestRmMs = Infinity
        for (const rmLot of rmSet) {
            const rm = rmByLot.get(rmLot)
            if (rm) {
                earliestRmMs = Math.min(earliestRmMs, rm.receivedAt.getTime())
            }
        }
        const dnMs = (d.dispatchedAt ?? d.deliveryDate).getTime()
        const timeValid =
            earliestRmMs === Infinity ? true : earliestRmMs <= dnMs

        return [
            d.deliveryNo,
            formatBangkokDateTime(d.deliveryDate),
            d.soNumber,
            d.customerCode,
            custByCode.get(d.customerCode)?.name ?? d.customerCode,
            deliveredKg,
            purchaseOnly ? null : Array.from(pkgOrCk).sort().join(', '),
            purchaseOnly ? null : Array.from(clSet).sort().join(', '),
            purchaseOnly ? null : Array.from(btSet).sort().join(', '),
            Array.from(rmSet).sort().join(', '),
            Array.from(supSet).sort().join(', '),
            purchaseOnly ? null : timeValid,
        ]
    })

    appendSheet(
        wb,
        'Trace_Links',
        [
            'deliveryNo',
            'deliveryDate',
            'soNumber',
            'customerCode',
            'customerName',
            'deliveredKg',
            'packageOrCkList',
            'clLotList',
            'batchList',
            'rmLotList',
            'supplierCodes',
            'timeValid',
        ],
        traceRows,
    )

    return workbookToBuffer(wb)
}

/**
 * Replays a parsed 26-sheet workbook inside a transaction, clearing operational/master
 * tables in reverse FK order and inserting all sheets in dependency order.
 */
export async function replayHistoryWorkbookTx(
    tx: DbTx,
    data: ParsedAuditWorkbook,
): Promise<Record<string, number>> {
    await tx.qaSpec.upsert({
        where: {
            specCode_specVersion: { specCode: 'FG-OIL', specVersion: 1 },
        },
        update: {},
        create: {
            specCode: 'FG-OIL',
            specVersion: 1,
            stage: QaStage.POST_PRODUCTION,
            maxFfaPct: 5.0,
            maxMcPct: 2.0,
            maxMoisturePct: null,
            active: true,
        },
    })

    await tx.qaSpec.upsert({
        where: {
            specCode_specVersion: { specCode: 'CK-MOIST', specVersion: 1 },
        },
        update: {},
        create: {
            specCode: 'CK-MOIST',
            specVersion: 1,
            stage: QaStage.CRACKLING,
            maxFfaPct: null,
            maxMcPct: null,
            maxMoisturePct: 10.0,
            active: true,
        },
    })

    // Clear in reverse dependency order
    await tx.productionPlanItem.deleteMany()
    await tx.rmProcurementPlan.deleteMany()
    await tx.productionPlan.deleteMany()
    await tx.coaCertificate.deleteMany()
    await tx.deliveryItem.deleteMany()
    await tx.delivery.deleteMany()
    await tx.salesOrderLine.deleteMany()
    await tx.salesOrder.deleteMany()
    await tx.packaging.deleteMany()
    await tx.consolidationSource.deleteMany()
    await tx.consolidation.deleteMany()
    await tx.tankPutAway.deleteMany()
    await tx.qaInspection.deleteMany()
    await tx.cracklingSource.deleteMany()
    await tx.cracklingLot.deleteMany()
    await tx.finishGood.deleteMany()
    await tx.batch.deleteMany()
    await tx.requisitionReturn.deleteMany()
    await tx.requisitionIssue.deleteMany()
    await tx.requisition.deleteMany()
    await tx.coldPutAway.deleteMany()
    await tx.receivingSupplier.deleteMany()
    await tx.receiving.deleteMany()
    await tx.coldCabinet.deleteMany()
    await tx.packagingType.deleteMany()
    await tx.tank.deleteMany()
    await tx.product.deleteMany()
    await tx.rawMaterial.deleteMany()
    await tx.customer.deleteMany()
    await tx.supplier.deleteMany()

    const insertIfAny = async <T>(
        rows: T[],
        fn: (batch: T[]) => Promise<unknown>,
    ) => {
        if (rows.length > 0) {
            await fn(rows)
        }
    }

    await insertIfAny(data.suppliers, (rows) =>
        tx.supplier.createMany({ data: rows }),
    )
    await insertIfAny(data.customers, (rows) =>
        tx.customer.createMany({ data: rows }),
    )
    await insertIfAny(data.rawMaterials, (rows) =>
        tx.rawMaterial.createMany({ data: rows }),
    )
    await insertIfAny(data.products, (rows) =>
        tx.product.createMany({ data: rows }),
    )
    await insertIfAny(data.tanks, (rows) => tx.tank.createMany({ data: rows }))
    await insertIfAny(data.packagingTypes, (rows) =>
        tx.packagingType.createMany({ data: rows }),
    )
    await insertIfAny(data.coldCabinets, (rows) =>
        tx.coldCabinet.createMany({ data: rows }),
    )
    await insertIfAny(data.receivings, (rows) =>
        tx.receiving.createMany({ data: rows }),
    )
    await insertIfAny(data.receivingSuppliers, (rows) =>
        tx.receivingSupplier.createMany({ data: rows }),
    )
    await insertIfAny(data.coldPutAways, (rows) =>
        tx.coldPutAway.createMany({ data: rows }),
    )
    await insertIfAny(data.requisitions, (rows) =>
        tx.requisition.createMany({ data: rows }),
    )
    await insertIfAny(data.requisitionIssues, (rows) =>
        tx.requisitionIssue.createMany({ data: rows }),
    )
    await insertIfAny(data.requisitionReturns, (rows) =>
        tx.requisitionReturn.createMany({ data: rows }),
    )
    await insertIfAny(data.batches, (rows) =>
        tx.batch.createMany({ data: rows }),
    )
    await insertIfAny(data.finishGoods, (rows) =>
        tx.finishGood.createMany({ data: rows }),
    )
    await insertIfAny(data.cracklingLots, (rows) =>
        tx.cracklingLot.createMany({ data: rows }),
    )
    await insertIfAny(data.cracklingSources, (rows) =>
        tx.cracklingSource.createMany({ data: rows }),
    )
    await insertIfAny(data.tankPutAways, (rows) =>
        tx.tankPutAway.createMany({ data: rows }),
    )
    await insertIfAny(data.consolidations, (rows) =>
        tx.consolidation.createMany({ data: rows }),
    )
    await insertIfAny(data.consolidationSources, (rows) =>
        tx.consolidationSource.createMany({ data: rows }),
    )
    await insertIfAny(data.packaging, (rows) =>
        tx.packaging.createMany({ data: rows }),
    )

    const createdQaIds: number[] = []
    const deferredRetests: Array<{ index: number; targetIndex: number }> = []

    for (let i = 0; i < data.qaInspections.length; i++) {
        const item = data.qaInspections[i]
        const hasPriorRetest =
            item.retestOfIndex !== null && item.retestOfIndex < i
        const created = await tx.qaInspection.create({
            data: {
                lotNo: item.lotNo,
                stage: item.stage,
                inspectedAt: item.inspectedAt,
                specCode: item.specCode,
                specVersion: item.specVersion,
                ffaPct: item.ffaPct,
                mcPct: item.mcPct,
                moisturePct: item.moisturePct,
                result: item.result,
                retestOfId: hasPriorRetest
                    ? createdQaIds[item.retestOfIndex as number]
                    : null,
            },
            select: { id: true },
        })
        createdQaIds[i] = created.id
        if (item.retestOfIndex !== null && item.retestOfIndex >= i) {
            deferredRetests.push({ index: i, targetIndex: item.retestOfIndex })
        }
    }

    for (const { index, targetIndex } of deferredRetests) {
        await tx.qaInspection.update({
            where: { id: createdQaIds[index] },
            data: { retestOfId: createdQaIds[targetIndex] },
        })
    }

    await insertIfAny(data.salesOrders, (rows) =>
        tx.salesOrder.createMany({ data: rows }),
    )
    await insertIfAny(data.salesOrderLines, (rows) =>
        tx.salesOrderLine.createMany({ data: rows }),
    )
    await insertIfAny(data.deliveries, (rows) =>
        tx.delivery.createMany({ data: rows }),
    )
    await insertIfAny(data.deliveryItems, (rows) =>
        tx.deliveryItem.createMany({ data: rows }),
    )

    return {
        suppliers: data.suppliers.length,
        customers: data.customers.length,
        rawMaterials: data.rawMaterials.length,
        products: data.products.length,
        tanks: data.tanks.length,
        packagingTypes: data.packagingTypes.length,
        coldCabinets: data.coldCabinets.length,
        receivings: data.receivings.length,
        receivingSuppliers: data.receivingSuppliers.length,
        coldPutAways: data.coldPutAways.length,
        requisitions: data.requisitions.length,
        requisitionIssues: data.requisitionIssues.length,
        requisitionReturns: data.requisitionReturns.length,
        batches: data.batches.length,
        finishGoods: data.finishGoods.length,
        cracklingLots: data.cracklingLots.length,
        cracklingSources: data.cracklingSources.length,
        qaInspections: data.qaInspections.length,
        tankPutAways: data.tankPutAways.length,
        consolidations: data.consolidations.length,
        consolidationSources: data.consolidationSources.length,
        packaging: data.packaging.length,
        salesOrders: data.salesOrders.length,
        salesOrderLines: data.salesOrderLines.length,
        deliveries: data.deliveries.length,
        deliveryItems: data.deliveryItems.length,
    }
}
