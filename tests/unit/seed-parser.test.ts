import path from 'node:path'
import ExcelJS from 'exceljs'
import { describe, it, expect } from 'vitest'
import { parseAuditWorkbook } from '@/lib/excel/seed-parser'

const REAL_WORKBOOK_PATH = path.resolve(
  process.cwd(),
  '../Mockup_Audit_FIFO.xlsx'
)

describe('parseAuditWorkbook', () => {
  it('parses all 26 sheets with exact row counts from Mockup_Audit_FIFO.xlsx', async () => {
    const data = await parseAuditWorkbook(REAL_WORKBOOK_PATH)

    expect(data.suppliers).toHaveLength(20)
    expect(data.customers).toHaveLength(6)
    expect(data.rawMaterials).toHaveLength(3)
    expect(data.products).toHaveLength(4)
    expect(data.tanks).toHaveLength(4)
    expect(data.packagingTypes).toHaveLength(3)
    expect(data.coldCabinets).toHaveLength(3)
    expect(data.receivings).toHaveLength(145)
    expect(data.receivingSuppliers).toHaveLength(145)
    expect(data.coldPutAways).toHaveLength(145)
    expect(data.requisitions).toHaveLength(78)
    expect(data.requisitionIssues).toHaveLength(220)
    expect(data.requisitionReturns).toHaveLength(0)
    expect(data.batches).toHaveLength(78)
    expect(data.finishGoods).toHaveLength(78)
    expect(data.cracklingLots).toHaveLength(35)
    expect(data.cracklingSources).toHaveLength(78)
    expect(data.qaInspections).toHaveLength(113)
    expect(data.tankPutAways).toHaveLength(78)
    expect(data.consolidations).toHaveLength(35)
    expect(data.consolidationSources).toHaveLength(78)
    expect(data.packaging).toHaveLength(46)
    expect(data.salesOrders).toHaveLength(13)
    expect(data.salesOrderLines).toHaveLength(13)
    expect(data.deliveries).toHaveLength(20)
    expect(data.deliveryItems).toHaveLength(46)
  })

  it('maps Batches.kg to initialOilKg and parses boolean active flags', async () => {
    const data = await parseAuditWorkbook(REAL_WORKBOOK_PATH)

    expect(data.batches[0].batchNo).toBe('BT-260610-01')
    expect(data.batches[0].initialOilKg).toBe(500)
    expect(data.batches[0].batchType).toBe('NORMAL')
    expect(data.batches[0].source).toBe('HISTORICAL')

    expect(data.tanks.every((t) => typeof t.active === 'boolean')).toBe(true)
    expect(data.tanks[0].active).toBe(true)
    expect(data.packagingTypes[0].active).toBe(true)
  })

  it('converts both string dates and Excel serial Date cells as Asia/Bangkok (+07:00)', async () => {
    const data = await parseAuditWorkbook(REAL_WORKBOOK_PATH)

    // Row 2 of QaInspections is string "2026-06-10 11:30" (Bangkok) -> 04:30:00Z
    expect(data.qaInspections[0].lotNo).toBe('FG-BT-260610-01')
    expect(data.qaInspections[0].inspectedAt.toISOString()).toBe(
      '2026-06-10T04:30:00.000Z'
    )

    // Row 96 (index 94) of QaInspections is an Excel Date cell 2026-11-21T11:30:00.000Z (UTC-naive Bangkok)
    const nov21 = data.qaInspections.find((q) => q.lotNo === 'FG-BT-261121-01')
    expect(nov21).toBeDefined()
    expect(nov21!.inspectedAt.toISOString()).toBe('2026-11-21T04:30:00.000Z')
  })

  it('computes non-negative remainingKg for Receivings, Consolidations, and CracklingLots', async () => {
    const data = await parseAuditWorkbook(REAL_WORKBOOK_PATH)

    for (const r of data.receivings) {
      expect(r.netKg).toBeCloseTo(r.grossKg - r.tareKg, 3)
      expect(r.remainingKg).toBeGreaterThanOrEqual(0)
    }

    for (const c of data.consolidations) {
      expect(c.remainingKg).toBeGreaterThanOrEqual(0)
    }

    for (const ck of data.cracklingLots) {
      expect(ck.remainingKg).toBeGreaterThanOrEqual(0)
    }

    // Overall seeded oil yield: sum(finishGoods.oilKg) / sum(requisitionIssues.kg) ~ 0.6979
    const totalOilKg = data.finishGoods.reduce((sum, fg) => sum + fg.oilKg, 0)
    const totalIssuedKg = data.requisitionIssues.reduce(
      (sum, iss) => sum + iss.kg,
      0
    )
    expect(totalOilKg / totalIssuedKg).toBeCloseTo(0.6979, 4)
  })

  it('evaluates QA PASS/FAIL and resolves 1-based retestOfRow to target inspection index', async () => {
    const real = await parseAuditWorkbook(REAL_WORKBOOK_PATH)
    expect(real.qaInspections[0].result).toBe('PASS') // ffa 1.7 <= 5.00 and mc <= 2.00
    const failedOil = real.qaInspections.find(
      (q) => q.specCode === 'FG-OIL' && (q.ffaPct ?? 0) > 5.0
    )
    expect(failedOil?.result).toBe('FAIL')
    expect(real.qaInspections[0].retestOfIndex).toBeNull()

    const ckPass = real.qaInspections.find((q) => q.specCode === 'CK-MOIST')
    expect(ckPass).toBeDefined()
    expect(ckPass!.result).toBe(
      (ckPass!.moisturePct ?? 999) <= 10 ? 'PASS' : 'FAIL'
    )

    // Synthetic workbook verifying retestOfRow (1-based Excel sheet row) resolution + returnedKg math
    const wb = new ExcelJS.Workbook()
    const sheetDefs: Array<[string, string[], unknown[][]]> = [
      ['Suppliers', ['code', 'name', 'status'], [['SUP-1', 'S1', 'ACTIVE']]],
      ['Customers', ['code', 'name', 'status'], [['CUS-1', 'C1', 'ACTIVE']]],
      ['RawMaterials', ['sku', 'name', 'category', 'status'], [['BEEF-FAT', 'Fat', 'RAW_FAT', 'ACTIVE']]],
      ['Products', ['sku', 'name', 'status'], [['CRACKLING', 'CK', 'ACTIVE']]],
      ['Tanks', ['code', 'name', 'capacityKg', 'active'], [['TANK-01', 'T1', 5000, 'TRUE']]],
      ['PackagingTypes', ['code', 'name', 'unit', 'active'], [['DRUM', 'Drum', 'DRUM', 'TRUE']]],
      ['ColdCabinets', ['code', 'name', 'room', 'minTempC', 'maxTempC', 'status'], [['CS-001', 'C1', 'Room', -20, -15, 'ACTIVE']]],
      ['Receivings', ['receivingNo', 'lotNo', 'receivedAt', 'rawMaterialSku', 'vehicleNo', 'grossKg', 'tareKg', 'note'], [['RCV-1', 'RM-1', '2026-06-10 08:00', 'BEEF-FAT', 'V1', 1000, 50, null]]],
      ['ReceivingSuppliers', ['lotNo', 'supplierCode', 'billedKg', 'unitPrice'], [['RM-1', 'SUP-1', 950, 20]]],
      ['ColdPutAways', ['at', 'lotNo', 'cabinetCode', 'kg'], [['2026-06-10 08:30', 'RM-1', 'CS-001', 950]]],
      ['Requisitions', ['requisitionNo', 'requestedAt', 'neededAt', 'rawMaterialSku', 'kg', 'note'], [['RQ-1', '2026-06-10 09:00', '2026-06-10 10:00', 'BEEF-FAT', 500, null]]],
      ['RequisitionIssues', ['requisitionNo', 'round', 'issuedAt', 'lotNo', 'cabinetCode', 'kg'], [['RQ-1', 1, '2026-06-10 09:30', 'RM-1', 'CS-001', 500]]],
      ['RequisitionReturns', ['requisitionNo', 'at', 'lotNo', 'cabinetCode', 'kg'], [['RQ-1', '2026-06-10 11:00', 'RM-1', 'CS-001', 25.5]]],
      ['Batches', ['batchNo', 'batchDate', 'batchType', 'requisitionNo', 'hotOilTempC', 'renderingTempC', 'source', 'ref', 'tankCode', 'kg', 'startedAt', 'endedAt', 'note'], [['BT-1', '2026-06-10 00:00', 'NORMAL', 'RQ-1', 220, 100, 'HISTORICAL', null, 'TANK-01', 100, '2026-06-10 10:00', '2026-06-10 12:00', null]]],
      ['FinishGoods', ['batchNo', 'startedAt', 'endedAt', 'oilKg', 'cracklingKg'], [['BT-1', '2026-06-10 10:00', '2026-06-10 12:00', 350, 120]]],
      ['CracklingLots', ['ckLotNo', 'collectedAt', 'productSku'], [['CK-1', '2026-06-10 13:00', 'CRACKLING']]],
      ['CracklingSources', ['ckLotNo', 'batchNo', 'kg'], [['CK-1', 'BT-1', 120]]],
      [
        'QaInspections',
        ['lotNo', 'stage', 'inspectedAt', 'specCode', 'ffaPct', 'mcPct', 'moisturePct', 'retestOfRow'],
        [
          ['FG-BT-1', 'POST_PRODUCTION', '2026-06-10 12:30', 'FG-OIL', 5.85, 0.25, null, null],
          ['FG-BT-1', 'POST_PRODUCTION', '2026-06-10 13:30', 'FG-OIL', 0.40, 0.15, null, 2],
        ],
      ],
      ['TankPutAways', ['at', 'lotNo', 'tankCode', 'kg'], [['2026-06-10 12:30', 'FG-BT-1', 'TANK-01', 350]]],
      ['Consolidations', ['clLotNo', 'consolidatedAt', 'destTankCode', 'outputKg'], [['CL-1', '2026-06-10 14:00', 'TANK-01', 350]]],
      ['ConsolidationSources', ['clLotNo', 'lotNo', 'tankCode', 'kg'], [['CL-1', 'FG-BT-1', 'TANK-01', 350]]],
      ['Packaging', ['packagedAt', 'clLotNo', 'tankCode', 'packageNo', 'packagingTypeCode', 'containerNo', 'grossKg', 'tareKg'], [['2026-06-10 15:00', 'CL-1', 'TANK-01', 'PK-1', 'DRUM', 'D1', 215, 15]]],
      ['SalesOrders', ['soNumber', 'customerCode', 'orderDate', 'customerPoRef'], [['SO-1', 'CUS-1', '2026-06-10 00:00', 'PO-1']]],
      ['SalesOrderLines', ['soNumber', 'productSku', 'kg', 'unitPrice'], [['SO-1', 'CRACKLING', 50, 20]]],
      ['Deliveries', ['deliveryNo', 'soNumber', 'customerCode', 'deliveryDate', 'dispatchedAt', 'vehicleNo'], [['DN-1', 'SO-1', 'CUS-1', '2026-06-10 16:00', '2026-06-10 16:00', 'V1']]],
      ['DeliveryItems', ['deliveryNo', 'packageNo', 'ckLotNo', 'kg'], [['DN-1', null, 'CK-1', 40]]],
    ]
    for (const [name, headers, rows] of sheetDefs) {
      const ws = wb.addWorksheet(name)
      ws.addRow(headers)
      for (const r of rows) ws.addRow(r)
    }

    const os = await import('node:os')
    const fs = await import('node:fs/promises')
    const tmpPath = path.join(os.tmpdir(), `seed-parser-test-${Date.now()}.xlsx`)
    await wb.xlsx.writeFile(tmpPath)

    try {
      const parsed = await parseAuditWorkbook(tmpPath)
      expect(parsed.receivings[0].netKg).toBe(950)
      expect(parsed.receivings[0].remainingKg).toBe(475.5) // 950 - 500 + 25.5
      expect(parsed.consolidations[0].remainingKg).toBe(150) // 350 - (215 - 15)
      expect(parsed.cracklingLots[0].remainingKg).toBe(80) // 120 - 40
      expect(parsed.qaInspections[0].result).toBe('FAIL')
      expect(parsed.qaInspections[0].sheetRow).toBe(2)
      expect(parsed.qaInspections[0].retestOfIndex).toBeNull()
      expect(parsed.qaInspections[1].result).toBe('PASS')
      expect(parsed.qaInspections[1].retestOfRow).toBe(2)
      expect(parsed.qaInspections[1].retestOfIndex).toBe(0)
    } finally {
      await fs.unlink(tmpPath).catch(() => {})
    }
  })
})
