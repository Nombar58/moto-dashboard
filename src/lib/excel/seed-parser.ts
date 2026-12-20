import ExcelJS from 'exceljs'
import {
  BatchOilSource,
  BatchType,
  PackagingTypeCode,
  QaResult,
  QaStage,
} from '@prisma/client'
import { resolveCabinetZoneCount } from '@/lib/domain/cold-zones'

export interface ParsedSupplier {
  code: string
  name: string
  taxId: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  province: string | null
  buyerName: string | null
  status: string
  aliases: string | null
}

export interface ParsedCustomer {
  code: string
  name: string
  taxId: string | null
  contactName: string | null
  phone: string | null
  email: string | null
  address: string | null
  status: string
}

export interface ParsedRawMaterial {
  sku: string
  name: string
  description: string | null
  category: string
  status: string
}

export interface ParsedProduct {
  sku: string
  name: string
  description: string | null
  status: string
}

export interface ParsedTank {
  code: string
  name: string
  capacityKg: number
  active: boolean
}

export interface ParsedPackagingType {
  code: PackagingTypeCode
  name: string
  unit: string
  active: boolean
}

export interface ParsedColdCabinet {
  code: string
  name: string
  room: string
  minTempC: number
  maxTempC: number
  zoneCount?: number
  status: string
}

export interface ParsedReceiving {
  receivingNo: string
  lotNo: string
  receivedAt: Date
  rawMaterialSku: string
  vehicleNo: string | null
  grossKg: number
  tareKg: number
  netKg: number
  remainingKg: number
  note: string | null
}

export interface ParsedReceivingSupplier {
  lotNo: string
  supplierCode: string
  billedKg: number
  unitPrice: number
}

export interface ParsedColdPutAway {
  at: Date
  lotNo: string
  cabinetCode: string
  kg: number
}

export interface ParsedRequisition {
  requisitionNo: string
  requestedAt: Date
  neededAt: Date
  rawMaterialSku: string
  kg: number
  note: string | null
}

export interface ParsedRequisitionIssue {
  requisitionNo: string
  round: number
  issuedAt: Date
  lotNo: string
  cabinetCode: string
  kg: number
}

export interface ParsedRequisitionReturn {
  requisitionNo: string
  at: Date
  lotNo: string
  cabinetCode: string
  kg: number
}

export interface ParsedBatch {
  batchNo: string
  batchDate: Date
  batchType: BatchType
  requisitionNo: string
  hotOilTempC: number | null
  renderingTempC: number | null
  source: BatchOilSource
  ref: string | null
  tankCode: string | null
  initialOilKg: number
  startedAt: Date | null
  endedAt: Date | null
  note: string | null
}

export interface ParsedFinishGood {
  batchNo: string
  startedAt: Date
  endedAt: Date
  oilKg: number
  cracklingKg: number
}

export interface ParsedCracklingLot {
  ckLotNo: string
  collectedAt: Date
  productSku: string
  remainingKg: number
}

export interface ParsedCracklingSource {
  ckLotNo: string
  batchNo: string
  kg: number
}

export interface ParsedQaInspection {
  sheetRow: number
  lotNo: string
  stage: QaStage
  inspectedAt: Date
  specCode: string
  specVersion: number
  ffaPct: number | null
  mcPct: number | null
  moisturePct: number | null
  result: QaResult
  retestOfRow: number | null
  retestOfIndex: number | null
}

export interface ParsedTankPutAway {
  at: Date
  lotNo: string
  tankCode: string
  kg: number
}

export interface ParsedConsolidation {
  clLotNo: string
  consolidatedAt: Date
  destTankCode: string
  outputKg: number
  remainingKg: number
}

export interface ParsedConsolidationSource {
  clLotNo: string
  lotNo: string
  tankCode: string
  kg: number
}

export interface ParsedPackaging {
  packagedAt: Date
  clLotNo: string
  tankCode: string
  packageNo: string
  packagingTypeCode: PackagingTypeCode
  containerNo: string | null
  grossKg: number
  tareKg: number
  netKg: number
}

export interface ParsedSalesOrder {
  soNumber: string
  customerCode: string
  orderDate: Date
  targetDeliveryDate: Date | null
  customerPoRef: string | null
  status: string
}

export interface ParsedSalesOrderLine {
  soNumber: string
  productSku: string
  kg: number
  unitPrice: number
}

export interface ParsedDelivery {
  deliveryNo: string
  soNumber: string | null
  customerCode: string
  deliveryDate: Date
  dispatchedAt: Date | null
  vehicleNo: string | null
}

export interface ParsedDeliveryItem {
  deliveryNo: string
  packageNo: string | null
  ckLotNo: string | null
  kg: number
}

export interface ParsedAuditWorkbook {
  suppliers: ParsedSupplier[]
  customers: ParsedCustomer[]
  rawMaterials: ParsedRawMaterial[]
  products: ParsedProduct[]
  tanks: ParsedTank[]
  packagingTypes: ParsedPackagingType[]
  coldCabinets: ParsedColdCabinet[]
  receivings: ParsedReceiving[]
  receivingSuppliers: ParsedReceivingSupplier[]
  coldPutAways: ParsedColdPutAway[]
  requisitions: ParsedRequisition[]
  requisitionIssues: ParsedRequisitionIssue[]
  requisitionReturns: ParsedRequisitionReturn[]
  batches: ParsedBatch[]
  finishGoods: ParsedFinishGood[]
  cracklingLots: ParsedCracklingLot[]
  cracklingSources: ParsedCracklingSource[]
  qaInspections: ParsedQaInspection[]
  tankPutAways: ParsedTankPutAway[]
  consolidations: ParsedConsolidation[]
  consolidationSources: ParsedConsolidationSource[]
  packaging: ParsedPackaging[]
  salesOrders: ParsedSalesOrder[]
  salesOrderLines: ParsedSalesOrderLine[]
  deliveries: ParsedDelivery[]
  deliveryItems: ParsedDeliveryItem[]
}

const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000
const EXCEL_EPOCH_UNIX_DAYS = 25569
const DAY_MS = 86_400_000

const PACKAGING_TYPE_CODES = new Set<string>(Object.values(PackagingTypeCode))
const BATCH_TYPES = new Set<string>(Object.values(BatchType))
const BATCH_OIL_SOURCES = new Set<string>(Object.values(BatchOilSource))
const QA_STAGES = new Set<string>(Object.values(QaStage))

function round3(value: number): number {
  const rounded = Math.round((value + Number.EPSILON) * 1000) / 1000
  return rounded === 0 ? 0 : rounded
}

function unwrapCellValue(value: ExcelJS.CellValue): unknown {
  if (value === null || value === undefined) return null
  if (value instanceof Date) return value
  if (typeof value === 'object') {
    if ('error' in value) {
      throw new Error(`Excel cell formula error: ${String(value.error)}`)
    }
    if ('result' in value) {
      return unwrapCellValue(value.result as ExcelJS.CellValue)
    }
    if ('richText' in value && Array.isArray(value.richText)) {
      return value.richText.map((part) => part.text).join('')
    }
    if ('text' in value) {
      return value.text
    }
  }
  return value
}

function toOptionalString(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null
  const str = String(raw).trim()
  return str === '' ? null : str
}

function toRequiredString(raw: unknown, context: string): string {
  const str = toOptionalString(raw)
  if (str === null) {
    throw new Error(`Missing required string value for ${context}`)
  }
  return str
}

function toOptionalNumber(raw: unknown, context: string): number | null {
  if (raw === null || raw === undefined || raw === '') return null
  const num = typeof raw === 'number' ? raw : Number(String(raw).trim())
  if (!Number.isFinite(num)) {
    throw new Error(`Invalid numeric value "${String(raw)}" for ${context}`)
  }
  return num
}

function toRequiredNumber(raw: unknown, context: string): number {
  const num = toOptionalNumber(raw, context)
  if (num === null) {
    throw new Error(`Missing required numeric value for ${context}`)
  }
  return num
}

function toBoolean(raw: unknown, context: string): boolean {
  if (typeof raw === 'boolean') return raw
  if (typeof raw === 'number') return raw !== 0
  if (typeof raw === 'string') {
    const normalized = raw.trim().toUpperCase()
    if (normalized === 'TRUE' || normalized === '1' || normalized === 'YES') {
      return true
    }
    if (normalized === 'FALSE' || normalized === '0' || normalized === 'NO') {
      return false
    }
  }
  throw new Error(`Invalid boolean value "${String(raw)}" for ${context}`)
}

function toEnum<T extends string>(
  raw: unknown,
  allowed: Set<string>,
  context: string
): T {
  const str = toRequiredString(raw, context)
  if (!allowed.has(str)) {
    throw new Error(`Invalid enum value "${str}" for ${context}`)
  }
  return str as T
}

function parseOptionalBangkokDate(raw: unknown, context: string): Date | null {
  if (raw === null || raw === undefined || raw === '') return null

  if (raw instanceof Date) {
    if (Number.isNaN(raw.getTime())) {
      throw new Error(`Invalid Date cell for ${context}`)
    }
    // ExcelJS converts Excel serial dates into UTC-naive Date objects holding wall-clock time.
    const wholeSec = Math.round(
      raw.getUTCSeconds() + raw.getUTCMilliseconds() / 1000
    )
    const utcNaiveMs = Date.UTC(
      raw.getUTCFullYear(),
      raw.getUTCMonth(),
      raw.getUTCDate(),
      raw.getUTCHours(),
      raw.getUTCMinutes(),
      wholeSec
    )
    return new Date(utcNaiveMs - BANGKOK_OFFSET_MS)
  }

  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) {
      throw new Error(`Invalid Excel serial date ${raw} for ${context}`)
    }
    const utcNaiveMs = Math.round((raw - EXCEL_EPOCH_UNIX_DAYS) * DAY_MS)
    return new Date(utcNaiveMs - BANGKOK_OFFSET_MS)
  }

  if (typeof raw === 'string') {
    const str = raw.trim()
    if (!str) return null
    if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
      const parsed = new Date(str)
      if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid ISO date "${str}" for ${context}`)
      }
      return parsed
    }

    const match = str.match(
      /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?$/
    )
    if (!match) {
      throw new Error(`Unrecognized date format "${str}" for ${context}`)
    }
    const [, y, m, d, hh = '0', mm = '0', ss = '0'] = match
    const utcNaiveMs = Date.UTC(
      Number(y),
      Number(m) - 1,
      Number(d),
      Number(hh),
      Number(mm),
      Number(ss)
    )
    return new Date(utcNaiveMs - BANGKOK_OFFSET_MS)
  }

  throw new Error(`Unsupported date value type for ${context}`)
}

function parseRequiredBangkokDate(raw: unknown, context: string): Date {
  const date = parseOptionalBangkokDate(raw, context)
  if (!date) {
    throw new Error(`Missing required date value for ${context}`)
  }
  return date
}

interface SheetRow {
  sheetRow: number
  values: Record<string, unknown>
}

function readSheetRows(wb: ExcelJS.Workbook, sheetName: string): SheetRow[] {
  const ws = wb.getWorksheet(sheetName)
  if (!ws) {
    throw new Error(`Missing required worksheet "${sheetName}"`)
  }

  const headers: string[] = []
  ws.getRow(1).eachCell({ includeEmpty: false }, (cell, colNumber) => {
    const header = toOptionalString(unwrapCellValue(cell.value))
    if (header) {
      headers[colNumber] = header
    }
  })

  const rows: SheetRow[] = []
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r)
    const values: Record<string, unknown> = {}
    let hasData = false

    for (let col = 1; col < headers.length; col++) {
      const key = headers[col]
      if (!key) continue
      const val = unwrapCellValue(row.getCell(col).value)
      if (val !== null && val !== '') {
        hasData = true
      }
      values[key] = val
    }

    if (hasData) {
      rows.push({ sheetRow: r, values })
    }
  }

  return rows
}

function evaluateQaResult(
  specCode: string,
  ffaPct: number | null,
  mcPct: number | null,
  moisturePct: number | null,
  context: string
): QaResult {
  if (specCode === 'FG-OIL') {
    if (ffaPct === null || mcPct === null) {
      throw new Error(`${context}: FG-OIL inspection requires ffaPct and mcPct`)
    }
    return ffaPct <= 5.0 && mcPct <= 2.0 ? QaResult.PASS : QaResult.FAIL
  }
  if (specCode === 'CK-MOIST') {
    if (moisturePct === null) {
      throw new Error(`${context}: CK-MOIST inspection requires moisturePct`)
    }
    return moisturePct <= 10 ? QaResult.PASS : QaResult.FAIL
  }
  throw new Error(`${context}: Unsupported QA specCode "${specCode}"`)
}

function sumByKey<T>(
  items: T[],
  keyFn: (item: T) => string | null,
  valFn: (item: T) => number
): Map<string, number> {
  const totals = new Map<string, number>()
  for (const item of items) {
    const key = keyFn(item)
    if (!key) continue
    totals.set(key, (totals.get(key) ?? 0) + valFn(item))
  }
  return totals
}

export async function parseAuditWorkbook(
  filePath: string
): Promise<ParsedAuditWorkbook> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.readFile(filePath)
  return parseAuditWorkbookFromWorkbook(wb)
}

export async function parseAuditWorkbookBuffer(
  data: Buffer | Uint8Array | ArrayBuffer
): Promise<ParsedAuditWorkbook> {
  const wb = new ExcelJS.Workbook()
  const input =
    data instanceof ArrayBuffer
      ? data
      : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)
  await wb.xlsx.load(input as ArrayBuffer)
  return parseAuditWorkbookFromWorkbook(wb)
}

function parseAuditWorkbookFromWorkbook(
  wb: ExcelJS.Workbook
): ParsedAuditWorkbook {

  const suppliers: ParsedSupplier[] = readSheetRows(wb, 'Suppliers').map(
    ({ sheetRow, values }) => ({
      code: toRequiredString(values.code, `Suppliers[${sheetRow}].code`),
      name: toRequiredString(values.name, `Suppliers[${sheetRow}].name`),
      taxId: toOptionalString(values.taxId),
      contactName: toOptionalString(values.contactName),
      phone: toOptionalString(values.phone),
      email: toOptionalString(values.email),
      address: toOptionalString(values.address),
      province: toOptionalString(values.province),
      buyerName: toOptionalString(values.buyerName),
      status: toOptionalString(values.status) ?? 'ACTIVE',
      aliases: toOptionalString(values.aliases),
    })
  )

  const customers: ParsedCustomer[] = readSheetRows(wb, 'Customers').map(
    ({ sheetRow, values }) => ({
      code: toRequiredString(values.code, `Customers[${sheetRow}].code`),
      name: toRequiredString(values.name, `Customers[${sheetRow}].name`),
      taxId: toOptionalString(values.taxId),
      contactName: toOptionalString(values.contactName),
      phone: toOptionalString(values.phone),
      email: toOptionalString(values.email),
      address: toOptionalString(values.address),
      status: toOptionalString(values.status) ?? 'ACTIVE',
    })
  )

  const rawMaterials: ParsedRawMaterial[] = readSheetRows(
    wb,
    'RawMaterials'
  ).map(({ sheetRow, values }) => ({
    sku: toRequiredString(values.sku, `RawMaterials[${sheetRow}].sku`),
    name: toRequiredString(values.name, `RawMaterials[${sheetRow}].name`),
    description: toOptionalString(values.description),
    category: toRequiredString(
      values.category,
      `RawMaterials[${sheetRow}].category`
    ),
    status: toOptionalString(values.status) ?? 'ACTIVE',
  }))

  const products: ParsedProduct[] = readSheetRows(wb, 'Products').map(
    ({ sheetRow, values }) => ({
      sku: toRequiredString(values.sku, `Products[${sheetRow}].sku`),
      name: toRequiredString(values.name, `Products[${sheetRow}].name`),
      description: toOptionalString(values.description),
      status: toOptionalString(values.status) ?? 'ACTIVE',
    })
  )

  const tanks: ParsedTank[] = readSheetRows(wb, 'Tanks').map(
    ({ sheetRow, values }) => ({
      code: toRequiredString(values.code, `Tanks[${sheetRow}].code`),
      name: toRequiredString(values.name, `Tanks[${sheetRow}].name`),
      capacityKg: round3(
        toRequiredNumber(values.capacityKg, `Tanks[${sheetRow}].capacityKg`)
      ),
      active: toBoolean(values.active, `Tanks[${sheetRow}].active`),
    })
  )

  const packagingTypes: ParsedPackagingType[] = readSheetRows(
    wb,
    'PackagingTypes'
  ).map(({ sheetRow, values }) => ({
    code: toEnum<PackagingTypeCode>(
      values.code,
      PACKAGING_TYPE_CODES,
      `PackagingTypes[${sheetRow}].code`
    ),
    name: toRequiredString(values.name, `PackagingTypes[${sheetRow}].name`),
    unit: toRequiredString(values.unit, `PackagingTypes[${sheetRow}].unit`),
    active: toBoolean(values.active, `PackagingTypes[${sheetRow}].active`),
  }))

  const coldCabinets: ParsedColdCabinet[] = readSheetRows(
    wb,
    'ColdCabinets'
  ).map(({ sheetRow, values }) => {
    const code = toRequiredString(values.code, `ColdCabinets[${sheetRow}].code`)
    return {
      code,
      name: toRequiredString(values.name, `ColdCabinets[${sheetRow}].name`),
      room: toRequiredString(values.room, `ColdCabinets[${sheetRow}].room`),
      minTempC: toRequiredNumber(
        values.minTempC,
        `ColdCabinets[${sheetRow}].minTempC`
      ),
      maxTempC: toRequiredNumber(
        values.maxTempC,
        `ColdCabinets[${sheetRow}].maxTempC`
      ),
      zoneCount: resolveCabinetZoneCount(
        code,
        toOptionalNumber(values.zoneCount, `ColdCabinets[${sheetRow}].zoneCount`)
      ),
      status: toOptionalString(values.status) ?? 'ACTIVE',
    }
  })

  const receivingSuppliers: ParsedReceivingSupplier[] = readSheetRows(
    wb,
    'ReceivingSuppliers'
  ).map(({ sheetRow, values }) => ({
    lotNo: toRequiredString(
      values.lotNo,
      `ReceivingSuppliers[${sheetRow}].lotNo`
    ),
    supplierCode: toRequiredString(
      values.supplierCode,
      `ReceivingSuppliers[${sheetRow}].supplierCode`
    ),
    billedKg: round3(
      toRequiredNumber(
        values.billedKg,
        `ReceivingSuppliers[${sheetRow}].billedKg`
      )
    ),
    unitPrice: toRequiredNumber(
      values.unitPrice,
      `ReceivingSuppliers[${sheetRow}].unitPrice`
    ),
  }))

  const coldPutAways: ParsedColdPutAway[] = readSheetRows(
    wb,
    'ColdPutAways'
  ).map(({ sheetRow, values }) => ({
    at: parseRequiredBangkokDate(values.at, `ColdPutAways[${sheetRow}].at`),
    lotNo: toRequiredString(values.lotNo, `ColdPutAways[${sheetRow}].lotNo`),
    cabinetCode: toRequiredString(
      values.cabinetCode,
      `ColdPutAways[${sheetRow}].cabinetCode`
    ),
    kg: round3(toRequiredNumber(values.kg, `ColdPutAways[${sheetRow}].kg`)),
  }))

  const requisitions: ParsedRequisition[] = readSheetRows(
    wb,
    'Requisitions'
  ).map(({ sheetRow, values }) => ({
    requisitionNo: toRequiredString(
      values.requisitionNo,
      `Requisitions[${sheetRow}].requisitionNo`
    ),
    requestedAt: parseRequiredBangkokDate(
      values.requestedAt,
      `Requisitions[${sheetRow}].requestedAt`
    ),
    neededAt: parseRequiredBangkokDate(
      values.neededAt,
      `Requisitions[${sheetRow}].neededAt`
    ),
    rawMaterialSku: toRequiredString(
      values.rawMaterialSku,
      `Requisitions[${sheetRow}].rawMaterialSku`
    ),
    kg: round3(toRequiredNumber(values.kg, `Requisitions[${sheetRow}].kg`)),
    note: toOptionalString(values.note),
  }))

  const requisitionIssues: ParsedRequisitionIssue[] = readSheetRows(
    wb,
    'RequisitionIssues'
  ).map(({ sheetRow, values }) => ({
    requisitionNo: toRequiredString(
      values.requisitionNo,
      `RequisitionIssues[${sheetRow}].requisitionNo`
    ),
    round: Math.trunc(
      toRequiredNumber(values.round, `RequisitionIssues[${sheetRow}].round`)
    ),
    issuedAt: parseRequiredBangkokDate(
      values.issuedAt,
      `RequisitionIssues[${sheetRow}].issuedAt`
    ),
    lotNo: toRequiredString(
      values.lotNo,
      `RequisitionIssues[${sheetRow}].lotNo`
    ),
    cabinetCode: toRequiredString(
      values.cabinetCode,
      `RequisitionIssues[${sheetRow}].cabinetCode`
    ),
    kg: round3(
      toRequiredNumber(values.kg, `RequisitionIssues[${sheetRow}].kg`)
    ),
  }))

  const requisitionReturns: ParsedRequisitionReturn[] = readSheetRows(
    wb,
    'RequisitionReturns'
  ).map(({ sheetRow, values }) => ({
    requisitionNo: toRequiredString(
      values.requisitionNo,
      `RequisitionReturns[${sheetRow}].requisitionNo`
    ),
    at: parseRequiredBangkokDate(
      values.at,
      `RequisitionReturns[${sheetRow}].at`
    ),
    lotNo: toRequiredString(
      values.lotNo,
      `RequisitionReturns[${sheetRow}].lotNo`
    ),
    cabinetCode: toRequiredString(
      values.cabinetCode,
      `RequisitionReturns[${sheetRow}].cabinetCode`
    ),
    kg: round3(
      toRequiredNumber(values.kg, `RequisitionReturns[${sheetRow}].kg`)
    ),
  }))

  const issuedByLot = sumByKey(
    requisitionIssues,
    (r) => r.lotNo,
    (r) => r.kg
  )
  const returnedByLot = sumByKey(
    requisitionReturns,
    (r) => r.lotNo,
    (r) => r.kg
  )

  const receivings: ParsedReceiving[] = readSheetRows(wb, 'Receivings').map(
    ({ sheetRow, values }) => {
      const lotNo = toRequiredString(
        values.lotNo,
        `Receivings[${sheetRow}].lotNo`
      )
      const grossKg = round3(
        toRequiredNumber(values.grossKg, `Receivings[${sheetRow}].grossKg`)
      )
      const tareKg = round3(
        toOptionalNumber(values.tareKg, `Receivings[${sheetRow}].tareKg`) ?? 0
      )
      const netKg = round3(grossKg - tareKg)
      const remainingKg = round3(
        netKg - (issuedByLot.get(lotNo) ?? 0) + (returnedByLot.get(lotNo) ?? 0)
      )
      return {
        receivingNo: toRequiredString(
          values.receivingNo,
          `Receivings[${sheetRow}].receivingNo`
        ),
        lotNo,
        receivedAt: parseRequiredBangkokDate(
          values.receivedAt,
          `Receivings[${sheetRow}].receivedAt`
        ),
        rawMaterialSku: toRequiredString(
          values.rawMaterialSku,
          `Receivings[${sheetRow}].rawMaterialSku`
        ),
        vehicleNo: toOptionalString(values.vehicleNo),
        grossKg,
        tareKg,
        netKg,
        remainingKg,
        note: toOptionalString(values.note),
      }
    }
  )

  const batches: ParsedBatch[] = readSheetRows(wb, 'Batches').map(
    ({ sheetRow, values }) => ({
      batchNo: toRequiredString(values.batchNo, `Batches[${sheetRow}].batchNo`),
      batchDate: parseRequiredBangkokDate(
        values.batchDate,
        `Batches[${sheetRow}].batchDate`
      ),
      batchType: toEnum<BatchType>(
        values.batchType ?? BatchType.NORMAL,
        BATCH_TYPES,
        `Batches[${sheetRow}].batchType`
      ),
      requisitionNo: toRequiredString(
        values.requisitionNo,
        `Batches[${sheetRow}].requisitionNo`
      ),
      hotOilTempC: toOptionalNumber(
        values.hotOilTempC,
        `Batches[${sheetRow}].hotOilTempC`
      ),
      renderingTempC: toOptionalNumber(
        values.renderingTempC,
        `Batches[${sheetRow}].renderingTempC`
      ),
      source: toEnum<BatchOilSource>(
        values.source,
        BATCH_OIL_SOURCES,
        `Batches[${sheetRow}].source`
      ),
      ref: toOptionalString(values.ref),
      tankCode: toOptionalString(values.tankCode),
      initialOilKg: round3(
        toOptionalNumber(values.kg, `Batches[${sheetRow}].kg`) ?? 0
      ),
      startedAt: parseOptionalBangkokDate(
        values.startedAt,
        `Batches[${sheetRow}].startedAt`
      ),
      endedAt: parseOptionalBangkokDate(
        values.endedAt,
        `Batches[${sheetRow}].endedAt`
      ),
      note: toOptionalString(values.note),
    })
  )

  const finishGoods: ParsedFinishGood[] = readSheetRows(wb, 'FinishGoods').map(
    ({ sheetRow, values }) => ({
      batchNo: toRequiredString(
        values.batchNo,
        `FinishGoods[${sheetRow}].batchNo`
      ),
      startedAt: parseRequiredBangkokDate(
        values.startedAt,
        `FinishGoods[${sheetRow}].startedAt`
      ),
      endedAt: parseRequiredBangkokDate(
        values.endedAt,
        `FinishGoods[${sheetRow}].endedAt`
      ),
      oilKg: round3(
        toRequiredNumber(values.oilKg, `FinishGoods[${sheetRow}].oilKg`)
      ),
      cracklingKg: round3(
        toRequiredNumber(
          values.cracklingKg,
          `FinishGoods[${sheetRow}].cracklingKg`
        )
      ),
    })
  )

  const cracklingSources: ParsedCracklingSource[] = readSheetRows(
    wb,
    'CracklingSources'
  ).map(({ sheetRow, values }) => ({
    ckLotNo: toRequiredString(
      values.ckLotNo,
      `CracklingSources[${sheetRow}].ckLotNo`
    ),
    batchNo: toRequiredString(
      values.batchNo,
      `CracklingSources[${sheetRow}].batchNo`
    ),
    kg: round3(
      toRequiredNumber(values.kg, `CracklingSources[${sheetRow}].kg`)
    ),
  }))

  const rawQaRows = readSheetRows(wb, 'QaInspections')
  const qaRowToIndex = new Map<number, number>()
  rawQaRows.forEach((row, idx) => {
    qaRowToIndex.set(row.sheetRow, idx)
  })

  const qaInspections: ParsedQaInspection[] = rawQaRows.map(
    ({ sheetRow, values }) => {
      const specCode = toRequiredString(
        values.specCode,
        `QaInspections[${sheetRow}].specCode`
      )
      const ffaPct = toOptionalNumber(
        values.ffaPct,
        `QaInspections[${sheetRow}].ffaPct`
      )
      const mcPct = toOptionalNumber(
        values.mcPct,
        `QaInspections[${sheetRow}].mcPct`
      )
      const moisturePct = toOptionalNumber(
        values.moisturePct,
        `QaInspections[${sheetRow}].moisturePct`
      )
      const retestRaw = toOptionalNumber(
        values.retestOfRow,
        `QaInspections[${sheetRow}].retestOfRow`
      )
      const retestOfRow = retestRaw !== null ? Math.trunc(retestRaw) : null
      let retestOfIndex: number | null = null
      if (retestOfRow !== null) {
        const resolved = qaRowToIndex.get(retestOfRow)
        if (resolved === undefined) {
          throw new Error(
            `QaInspections[${sheetRow}].retestOfRow ${retestOfRow} does not resolve to an inspection row`
          )
        }
        retestOfIndex = resolved
      }

      return {
        sheetRow,
        lotNo: toRequiredString(
          values.lotNo,
          `QaInspections[${sheetRow}].lotNo`
        ),
        stage: toEnum<QaStage>(
          values.stage,
          QA_STAGES,
          `QaInspections[${sheetRow}].stage`
        ),
        inspectedAt: parseRequiredBangkokDate(
          values.inspectedAt,
          `QaInspections[${sheetRow}].inspectedAt`
        ),
        specCode,
        specVersion: 1,
        ffaPct,
        mcPct,
        moisturePct,
        result: evaluateQaResult(
          specCode,
          ffaPct,
          mcPct,
          moisturePct,
          `QaInspections[${sheetRow}]`
        ),
        retestOfRow,
        retestOfIndex,
      }
    }
  )

  const tankPutAways: ParsedTankPutAway[] = readSheetRows(
    wb,
    'TankPutAways'
  ).map(({ sheetRow, values }) => ({
    at: parseRequiredBangkokDate(values.at, `TankPutAways[${sheetRow}].at`),
    lotNo: toRequiredString(values.lotNo, `TankPutAways[${sheetRow}].lotNo`),
    tankCode: toRequiredString(
      values.tankCode,
      `TankPutAways[${sheetRow}].tankCode`
    ),
    kg: round3(toRequiredNumber(values.kg, `TankPutAways[${sheetRow}].kg`)),
  }))

  const packaging: ParsedPackaging[] = readSheetRows(wb, 'Packaging').map(
    ({ sheetRow, values }) => {
      const grossKg = round3(
        toRequiredNumber(values.grossKg, `Packaging[${sheetRow}].grossKg`)
      )
      const tareKg = round3(
        toOptionalNumber(values.tareKg, `Packaging[${sheetRow}].tareKg`) ?? 0
      )
      return {
        packagedAt: parseRequiredBangkokDate(
          values.packagedAt,
          `Packaging[${sheetRow}].packagedAt`
        ),
        clLotNo: toRequiredString(
          values.clLotNo,
          `Packaging[${sheetRow}].clLotNo`
        ),
        tankCode: toRequiredString(
          values.tankCode,
          `Packaging[${sheetRow}].tankCode`
        ),
        packageNo: toRequiredString(
          values.packageNo,
          `Packaging[${sheetRow}].packageNo`
        ),
        packagingTypeCode: toEnum<PackagingTypeCode>(
          values.packagingTypeCode,
          PACKAGING_TYPE_CODES,
          `Packaging[${sheetRow}].packagingTypeCode`
        ),
        containerNo: toOptionalString(values.containerNo),
        grossKg,
        tareKg,
        netKg: round3(grossKg - tareKg),
      }
    }
  )

  const packagedByCl = sumByKey(
    packaging,
    (p) => p.clLotNo,
    (p) => p.netKg
  )

  const consolidations: ParsedConsolidation[] = readSheetRows(
    wb,
    'Consolidations'
  ).map(({ sheetRow, values }) => {
    const clLotNo = toRequiredString(
      values.clLotNo,
      `Consolidations[${sheetRow}].clLotNo`
    )
    const outputKg = round3(
      toRequiredNumber(values.outputKg, `Consolidations[${sheetRow}].outputKg`)
    )
    return {
      clLotNo,
      consolidatedAt: parseRequiredBangkokDate(
        values.consolidatedAt,
        `Consolidations[${sheetRow}].consolidatedAt`
      ),
      destTankCode: toRequiredString(
        values.destTankCode,
        `Consolidations[${sheetRow}].destTankCode`
      ),
      outputKg,
      remainingKg: round3(outputKg - (packagedByCl.get(clLotNo) ?? 0)),
    }
  })

  const consolidationSources: ParsedConsolidationSource[] = readSheetRows(
    wb,
    'ConsolidationSources'
  ).map(({ sheetRow, values }) => ({
    clLotNo: toRequiredString(
      values.clLotNo,
      `ConsolidationSources[${sheetRow}].clLotNo`
    ),
    lotNo: toRequiredString(
      values.lotNo,
      `ConsolidationSources[${sheetRow}].lotNo`
    ),
    tankCode: toRequiredString(
      values.tankCode,
      `ConsolidationSources[${sheetRow}].tankCode`
    ),
    kg: round3(
      toRequiredNumber(values.kg, `ConsolidationSources[${sheetRow}].kg`)
    ),
  }))

  const salesOrders: ParsedSalesOrder[] = readSheetRows(wb, 'SalesOrders').map(
    ({ sheetRow, values }) => ({
      soNumber: toRequiredString(
        values.soNumber,
        `SalesOrders[${sheetRow}].soNumber`
      ),
      customerCode: toRequiredString(
        values.customerCode,
        `SalesOrders[${sheetRow}].customerCode`
      ),
      orderDate: parseRequiredBangkokDate(
        values.orderDate,
        `SalesOrders[${sheetRow}].orderDate`
      ),
      targetDeliveryDate: parseOptionalBangkokDate(
        values.targetDeliveryDate,
        `SalesOrders[${sheetRow}].targetDeliveryDate`
      ),
      customerPoRef: toOptionalString(values.customerPoRef),
      status: toOptionalString(values.status) ?? 'OPEN',
    })
  )

  const salesOrderLines: ParsedSalesOrderLine[] = readSheetRows(
    wb,
    'SalesOrderLines'
  ).map(({ sheetRow, values }) => ({
    soNumber: toRequiredString(
      values.soNumber,
      `SalesOrderLines[${sheetRow}].soNumber`
    ),
    productSku: toRequiredString(
      values.productSku,
      `SalesOrderLines[${sheetRow}].productSku`
    ),
    kg: round3(
      toRequiredNumber(values.kg, `SalesOrderLines[${sheetRow}].kg`)
    ),
    unitPrice: toRequiredNumber(
      values.unitPrice,
      `SalesOrderLines[${sheetRow}].unitPrice`
    ),
  }))

  const deliveries: ParsedDelivery[] = readSheetRows(wb, 'Deliveries').map(
    ({ sheetRow, values }) => ({
      deliveryNo: toRequiredString(
        values.deliveryNo,
        `Deliveries[${sheetRow}].deliveryNo`
      ),
      soNumber: toOptionalString(values.soNumber),
      customerCode: toRequiredString(
        values.customerCode,
        `Deliveries[${sheetRow}].customerCode`
      ),
      deliveryDate: parseRequiredBangkokDate(
        values.deliveryDate,
        `Deliveries[${sheetRow}].deliveryDate`
      ),
      dispatchedAt: parseOptionalBangkokDate(
        values.dispatchedAt,
        `Deliveries[${sheetRow}].dispatchedAt`
      ),
      vehicleNo: toOptionalString(values.vehicleNo),
    })
  )

  const deliveryItems: ParsedDeliveryItem[] = readSheetRows(
    wb,
    'DeliveryItems'
  ).map(({ sheetRow, values }) => ({
    deliveryNo: toRequiredString(
      values.deliveryNo,
      `DeliveryItems[${sheetRow}].deliveryNo`
    ),
    packageNo: toOptionalString(values.packageNo),
    ckLotNo: toOptionalString(values.ckLotNo),
    kg: round3(
      toRequiredNumber(values.kg, `DeliveryItems[${sheetRow}].kg`)
    ),
  }))

  const sourcedByCk = sumByKey(
    cracklingSources,
    (s) => s.ckLotNo,
    (s) => s.kg
  )
  const deliveredByCk = sumByKey(
    deliveryItems,
    (d) => d.ckLotNo,
    (d) => d.kg
  )

  const cracklingLots: ParsedCracklingLot[] = readSheetRows(
    wb,
    'CracklingLots'
  ).map(({ sheetRow, values }) => {
    const ckLotNo = toRequiredString(
      values.ckLotNo,
      `CracklingLots[${sheetRow}].ckLotNo`
    )
    return {
      ckLotNo,
      collectedAt: parseRequiredBangkokDate(
        values.collectedAt,
        `CracklingLots[${sheetRow}].collectedAt`
      ),
      productSku: toRequiredString(
        values.productSku,
        `CracklingLots[${sheetRow}].productSku`
      ),
      remainingKg: round3(
        (sourcedByCk.get(ckLotNo) ?? 0) - (deliveredByCk.get(ckLotNo) ?? 0)
      ),
    }
  })

  return {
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
  }
}
