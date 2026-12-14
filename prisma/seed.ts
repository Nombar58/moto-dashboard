import path from 'node:path'
import bcrypt from 'bcryptjs'
import { QaStage, Role, UserStatus } from '@prisma/client'
import { prisma, type DbTx } from '../src/lib/db'
import {
  parseAuditWorkbook,
  type ParsedAuditWorkbook,
} from '../src/lib/excel/seed-parser'

const DEFAULT_XLSX_PATH = path.resolve(
  process.cwd(),
  '../Mockup_Audit_FIFO.xlsx'
)
const SEED_ADMIN_EMAIL = 'admin@motofood.local'
const BCRYPT_COST = 12

async function createManyIfNonEmpty<T>(
  rows: T[],
  insert: (batch: T[]) => Promise<unknown>
): Promise<void> {
  if (rows.length > 0) {
    await insert(rows)
  }
}

async function seedQaSpecs(tx: DbTx): Promise<void> {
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
}

async function seedSuperAdmin(tx: DbTx, passwordHash: string): Promise<void> {
  await tx.user.upsert({
    where: { email: SEED_ADMIN_EMAIL },
    update: {},
    create: {
      email: SEED_ADMIN_EMAIL,
      passwordHash,
      fullName: 'System Administrator',
      role: Role.SUPER_ADMIN,
      department: 'IT',
      status: UserStatus.ACTIVE,
      mustChangePassword: true,
    },
  })
}

async function seedWorkbookData(
  tx: DbTx,
  data: ParsedAuditWorkbook
): Promise<void> {
  // 1. Master Data
  await createManyIfNonEmpty(data.suppliers, (rows) =>
    tx.supplier.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.customers, (rows) =>
    tx.customer.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.rawMaterials, (rows) =>
    tx.rawMaterial.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.products, (rows) =>
    tx.product.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.tanks, (rows) =>
    tx.tank.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.packagingTypes, (rows) =>
    tx.packagingType.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.coldCabinets, (rows) =>
    tx.coldCabinet.createMany({ data: rows })
  )

  // 2. Receiving & Cold Storage
  await createManyIfNonEmpty(data.receivings, (rows) =>
    tx.receiving.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.receivingSuppliers, (rows) =>
    tx.receivingSupplier.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.coldPutAways, (rows) =>
    tx.coldPutAway.createMany({ data: rows })
  )

  // 3. Requisitions
  await createManyIfNonEmpty(data.requisitions, (rows) =>
    tx.requisition.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.requisitionIssues, (rows) =>
    tx.requisitionIssue.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.requisitionReturns, (rows) =>
    tx.requisitionReturn.createMany({ data: rows })
  )

  // 4. Production & Crackling
  await createManyIfNonEmpty(data.batches, (rows) =>
    tx.batch.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.finishGoods, (rows) =>
    tx.finishGood.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.cracklingLots, (rows) =>
    tx.cracklingLot.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.cracklingSources, (rows) =>
    tx.cracklingSource.createMany({ data: rows })
  )

  // 5. Tank Put-Away, Consolidations & Packaging
  await createManyIfNonEmpty(data.tankPutAways, (rows) =>
    tx.tankPutAway.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.consolidations, (rows) =>
    tx.consolidation.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.consolidationSources, (rows) =>
    tx.consolidationSource.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.packaging, (rows) =>
    tx.packaging.createMany({ data: rows })
  )

  // 6. QA Inspections (sequential to map 1-based retestOfRow -> created retestOfId)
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

  // 7. Sales Orders & Deliveries
  await createManyIfNonEmpty(data.salesOrders, (rows) =>
    tx.salesOrder.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.salesOrderLines, (rows) =>
    tx.salesOrderLine.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.deliveries, (rows) =>
    tx.delivery.createMany({ data: rows })
  )
  await createManyIfNonEmpty(data.deliveryItems, (rows) =>
    tx.deliveryItem.createMany({ data: rows })
  )
}

async function main(): Promise<void> {
  const existingReceivings = await prisma.receiving.count()
  if (existingReceivings > 0) {
    console.log(
      `[seed] Receivings already populated (${existingReceivings} rows); skipping seed.`
    )
    return
  }

  const xlsxPath = process.env.SEED_XLSX_PATH ?? DEFAULT_XLSX_PATH
  const parsed = await parseAuditWorkbook(xlsxPath)
  const initialPassword = process.env.SEED_ADMIN_PASSWORD ?? 'ChangeMe123!'
  const passwordHash = await bcrypt.hash(initialPassword, BCRYPT_COST)

  await prisma.$transaction(
    async (tx) => {
      await seedQaSpecs(tx)
      await seedSuperAdmin(tx, passwordHash)
      await seedWorkbookData(tx, parsed)
    },
    { maxWait: 10_000, timeout: 60_000 }
  )

  console.log(
    `[seed] Seeded ${parsed.receivings.length} receivings, ${parsed.batches.length} batches, ${parsed.qaInspections.length} QA inspections, and ${parsed.deliveries.length} deliveries from ${xlsxPath}.`
  )
}

main()
  .catch((error) => {
    console.error('[seed] Failed to seed database:', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
