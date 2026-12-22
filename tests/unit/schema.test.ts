import fs from 'node:fs'
import path from 'node:path'
import { describe, it, expect } from 'vitest'

const ROOT_DIR = path.resolve(__dirname, '../..')
const SCHEMA_PATH = path.join(ROOT_DIR, 'prisma', 'schema.prisma')
const DB_PATH = path.join(ROOT_DIR, 'src', 'lib', 'db.ts')

const EXPECTED_MODELS = [
  // System (4)
  'User',
  'PasswordResetRequest',
  'AuditLog',
  'DocumentSequence',
  // Master (8)
  'Supplier',
  'Customer',
  'RawMaterial',
  'Product',
  'Tank',
  'PackagingType',
  'ColdCabinet',
  'QaSpec',
  // Planning (3)
  'ProductionPlan',
  'ProductionPlanItem',
  'RmProcurementPlan',
  // Operations & FIFO Traceability (20)
  'Receiving',
  'ReceivingSupplier',
  'ColdPutAway',
  'Requisition',
  'RequisitionIssue',
  'RequisitionReturn',
  'Batch',
  'FinishGood',
  'CracklingLot',
  'CracklingSource',
  'QaInspection',
  'CoaCertificate',
  'TankPutAway',
  'Consolidation',
  'ConsolidationSource',
  'Packaging',
  'SalesOrder',
  'SalesOrderLine',
  'Delivery',
  'DeliveryItem',
  // Maintenance & Calibration (2)
  'CalibrationInstrument',
  'CalibrationLog',
] as const

const EXPECTED_ENUMS: Record<string, string[]> = {
  Role: [
    'SUPER_ADMIN',
    'EXECUTIVE',
    'PLANNER',
    'PURCHASE',
    'STORE',
    'PRODUCTION',
    'QA',
  ],
  UserStatus: ['ACTIVE', 'INACTIVE', 'DELETED'],
  AuditAction: [
    'CREATE',
    'UPDATE',
    'DELETE',
    'RESET_PASSWORD',
    'CHANGE_PASSWORD',
    'LOGIN',
  ],
  BatchType: ['NORMAL', 'BOMB'],
  BatchOilSource: [
    'HISTORICAL',
    'UNFILTERED_BATCH',
    'LOT',
    'PURCHASED_OIL',
    'UNKNOWN',
  ],
  QaStage: ['POST_PRODUCTION', 'POST_CONSOLIDATION', 'CRACKLING'],
  QaResult: ['PASS', 'FAIL'],
  PackagingTypeCode: ['DRUM', 'IBC', 'TANK_CAR'],
  CalibrationScheduleType: ['DATE', 'TEXT'],
}

function extractBlock(schema: string, kind: 'model' | 'enum', name: string): string {
  const regex = new RegExp(`${kind}\\s+${name}\\s*\\{([\\s\\S]*?)\\n\\}`, 'm')
  const match = schema.match(regex)
  return match ? match[1] : ''
}

describe('MySQL Prisma Schema Contract', () => {
  it('exists at prisma/schema.prisma with mysql datasource', () => {
    expect(fs.existsSync(SCHEMA_PATH)).toBe(true)
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8')
    expect(schema).toMatch(/provider\s*=\s*"mysql"/)
  })

  it('declares all required models', () => {
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8')
    const declaredModels = [...schema.matchAll(/^model\s+(\w+)\s*\{/gm)].map(
      (m) => m[1]
    )

    for (const model of EXPECTED_MODELS) {
      expect(declaredModels).toContain(model)
    }
    expect(declaredModels.length).toBe(EXPECTED_MODELS.length)
  })

  it('declares all required enums and values', () => {
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8')

    for (const [enumName, values] of Object.entries(EXPECTED_ENUMS)) {
      const block = extractBlock(schema, 'enum', enumName)
      expect(block, `enum ${enumName} missing`).not.toBe('')
      for (const value of values) {
        expect(block).toMatch(new RegExp(`\\b${value}\\b`))
      }
    }
  })

  it('enforces FIFO indexes, unique constraints, and critical column mappings', () => {
    const schema = fs.readFileSync(SCHEMA_PATH, 'utf8')

    const receivingBlock = extractBlock(schema, 'model', 'Receiving')
    expect(receivingBlock).toMatch(
      /@@index\(\[rawMaterialSku,\s*receivedAt,\s*lotNo\]\)/
    )

    const consolidationBlock = extractBlock(schema, 'model', 'Consolidation')
    expect(consolidationBlock).toMatch(
      /@@index\(\[consolidatedAt,\s*clLotNo\]\)/
    )

    const reqIssueBlock = extractBlock(schema, 'model', 'RequisitionIssue')
    expect(reqIssueBlock).toMatch(/@@unique\(\[requisitionNo,\s*round\]\)/)

    const consolidationSourceBlock = extractBlock(
      schema,
      'model',
      'ConsolidationSource'
    )
    expect(consolidationSourceBlock).toMatch(/@@unique\(\[clLotNo,\s*lotNo\]\)/)
    expect(consolidationSourceBlock).toMatch(/lotNo\s+String\s+@unique/)

    const deliveryItemBlock = extractBlock(schema, 'model', 'DeliveryItem')
    expect(deliveryItemBlock).toMatch(/packageNo\s+String\?\s+@unique/)

    const qaSpecBlock = extractBlock(schema, 'model', 'QaSpec')
    expect(qaSpecBlock).toMatch(/@@unique\(\[specCode,\s*specVersion\]\)/)

    const batchBlock = extractBlock(schema, 'model', 'Batch')
    expect(batchBlock).toMatch(
      /initialOilKg\s+Decimal[\s\S]*@map\("initial_oil_kg"\)/
    )

    const qaInspectionBlock = extractBlock(schema, 'model', 'QaInspection')
    expect(qaInspectionBlock).toMatch(
      /retestOfId\s+Int\?[\s\S]*@map\("retest_of_id"\)/
    )
    expect(qaInspectionBlock).toMatch(/@relation\("QaRetest"/)

    // Precision & DateTime(0) standards
    expect(schema).toContain('@db.Decimal(12, 3)')
    expect(schema).toContain('@db.Decimal(12, 4)')
    expect(schema).toContain('@db.Decimal(5, 2)')
    expect(schema).toContain('@db.DateTime(0)')
  })

  it('exports prisma singleton and DbTx type from src/lib/db.ts', async () => {
    expect(fs.existsSync(DB_PATH)).toBe(true)
    const dbSource = fs.readFileSync(DB_PATH, 'utf8')
    expect(dbSource).toMatch(/export\s+type\s+DbTx\s*=\s*Prisma\.TransactionClient/)
    expect(dbSource).toMatch(/export\s+const\s+prisma/)

    const dbModule = await import('@/lib/db')
    expect(dbModule.prisma).toBeDefined()
    expect(typeof dbModule.prisma.$transaction).toBe('function')
    expect(dbModule.prisma.receiving).toBeDefined()
    expect(dbModule.prisma.batch).toBeDefined()
    expect(dbModule.prisma.qaInspection).toBeDefined()
    expect(dbModule.prisma.consolidation).toBeDefined()
    expect(dbModule.prisma.coaCertificate).toBeDefined()
    expect(dbModule.prisma.documentSequence).toBeDefined()
  })
})
