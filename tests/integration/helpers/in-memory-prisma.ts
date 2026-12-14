import path from 'node:path'
import bcrypt from 'bcryptjs'
import { Prisma, PrismaClient, QaStage, Role, UserStatus } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import { signSessionJwt } from '@/lib/auth/jwt'
import { replayHistoryWorkbookTx } from '@/lib/excel/exporter'
import {
    parseAuditWorkbook,
    type ParsedAuditWorkbook,
} from '@/lib/excel/seed-parser'

export const WORKBOOK_PATH = path.resolve(
    process.cwd(),
    '../Mockup_Audit_FIFO.xlsx',
)

export const TEST_USER_PASSWORD = 'MotoTest#2026!'

export interface SeededUserRecord {
    id: number
    email: string
    passwordHash: string
    fullName: string
    phone: string | null
    avatarUrl: string | null
    role: Role
    department: string
    status: UserStatus
    mustChangePassword: boolean
    tokenVersion: number
    lastLoginAt: Date | null
    createdBy: number | null
    createdAt: Date
    updatedAt: Date
    deletedAt: Date | null
}

type ModelName =
    | 'user'
    | 'passwordResetRequest'
    | 'auditLog'
    | 'documentSequence'
    | 'supplier'
    | 'customer'
    | 'rawMaterial'
    | 'product'
    | 'tank'
    | 'packagingType'
    | 'coldCabinet'
    | 'qaSpec'
    | 'productionPlan'
    | 'productionPlanItem'
    | 'rmProcurementPlan'
    | 'receiving'
    | 'receivingSupplier'
    | 'coldPutAway'
    | 'requisition'
    | 'requisitionIssue'
    | 'requisitionReturn'
    | 'batch'
    | 'finishGood'
    | 'cracklingLot'
    | 'cracklingSource'
    | 'qaInspection'
    | 'coaCertificate'
    | 'tankPutAway'
    | 'consolidation'
    | 'consolidationSource'
    | 'packaging'
    | 'salesOrder'
    | 'salesOrderLine'
    | 'delivery'
    | 'deliveryItem'

type Row = Record<string, any>

interface RelationSpec {
    type: 'one' | 'many'
    target: ModelName
    localFields: string[]
    foreignFields: string[]
}

interface ModelSpec {
    pk: string
    autoIncrement?: boolean
    uniqueKeys?: Record<string, string[]>
    defaults?: () => Row
    relations: Record<string, RelationSpec>
}

const MODEL_SPECS: Record<ModelName, ModelSpec> = {
    user: {
        pk: 'id',
        autoIncrement: true,
        uniqueKeys: { email: ['email'] },
        defaults: () => ({
            phone: null,
            avatarUrl: null,
            status: UserStatus.ACTIVE,
            mustChangePassword: true,
            tokenVersion: 1,
            lastLoginAt: null,
            createdBy: null,
            createdAt: new Date(),
            updatedAt: new Date(),
            deletedAt: null,
        }),
        relations: {
            creator: { type: 'one', target: 'user', localFields: ['createdBy'], foreignFields: ['id'] },
            createdUsers: { type: 'many', target: 'user', localFields: ['id'], foreignFields: ['createdBy'] },
            passwordResetRequests: { type: 'many', target: 'passwordResetRequest', localFields: ['id'], foreignFields: ['userId'] },
            resolvedPasswordResets: { type: 'many', target: 'passwordResetRequest', localFields: ['id'], foreignFields: ['resolvedBy'] },
            auditLogs: { type: 'many', target: 'auditLog', localFields: ['id'], foreignFields: ['userId'] },
            productionPlans: { type: 'many', target: 'productionPlan', localFields: ['id'], foreignFields: ['createdBy'] },
            receivings: { type: 'many', target: 'receiving', localFields: ['id'], foreignFields: ['createdBy'] },
            requisitions: { type: 'many', target: 'requisition', localFields: ['id'], foreignFields: ['createdBy'] },
            batches: { type: 'many', target: 'batch', localFields: ['id'], foreignFields: ['createdBy'] },
            qaInspections: { type: 'many', target: 'qaInspection', localFields: ['id'], foreignFields: ['inspectorId'] },
            coaCertificates: { type: 'many', target: 'coaCertificate', localFields: ['id'], foreignFields: ['issuedBy'] },
        },
    },
    passwordResetRequest: {
        pk: 'id',
        autoIncrement: true,
        defaults: () => ({
            status: 'PENDING',
            resolvedBy: null,
            resolvedAt: null,
            createdAt: new Date(),
        }),
        relations: {
            user: { type: 'one', target: 'user', localFields: ['userId'], foreignFields: ['id'] },
            resolver: { type: 'one', target: 'user', localFields: ['resolvedBy'], foreignFields: ['id'] },
        },
    },
    auditLog: {
        pk: 'id',
        autoIncrement: true,
        defaults: () => ({
            userId: null,
            beforeJson: null,
            afterJson: null,
            reason: null,
            ipAddress: null,
            createdAt: new Date(),
        }),
        relations: {
            user: { type: 'one', target: 'user', localFields: ['userId'], foreignFields: ['id'] },
        },
    },
    documentSequence: {
        pk: 'prefixDate',
        defaults: () => ({ lastSeq: 0 }),
        relations: {},
    },
    supplier: {
        pk: 'code',
        defaults: () => ({
            taxId: null,
            contactName: null,
            phone: null,
            email: null,
            address: null,
            province: null,
            buyerName: null,
            status: 'ACTIVE',
            aliases: null,
        }),
        relations: {
            receivingSuppliers: { type: 'many', target: 'receivingSupplier', localFields: ['code'], foreignFields: ['supplierCode'] },
            rmProcurementPlans: { type: 'many', target: 'rmProcurementPlan', localFields: ['code'], foreignFields: ['supplierCode'] },
        },
    },
    customer: {
        pk: 'code',
        defaults: () => ({
            taxId: null,
            contactName: null,
            phone: null,
            email: null,
            address: null,
            status: 'ACTIVE',
        }),
        relations: {
            salesOrders: { type: 'many', target: 'salesOrder', localFields: ['code'], foreignFields: ['customerCode'] },
            deliveries: { type: 'many', target: 'delivery', localFields: ['code'], foreignFields: ['customerCode'] },
            coaCertificates: { type: 'many', target: 'coaCertificate', localFields: ['code'], foreignFields: ['customerCode'] },
        },
    },
    rawMaterial: {
        pk: 'sku',
        defaults: () => ({ description: null, status: 'ACTIVE' }),
        relations: {
            receivings: { type: 'many', target: 'receiving', localFields: ['sku'], foreignFields: ['rawMaterialSku'] },
            requisitions: { type: 'many', target: 'requisition', localFields: ['sku'], foreignFields: ['rawMaterialSku'] },
            rmProcurementPlans: { type: 'many', target: 'rmProcurementPlan', localFields: ['sku'], foreignFields: ['rawMaterialSku'] },
        },
    },
    product: {
        pk: 'sku',
        defaults: () => ({ description: null, status: 'ACTIVE' }),
        relations: {
            salesOrderLines: { type: 'many', target: 'salesOrderLine', localFields: ['sku'], foreignFields: ['productSku'] },
            cracklingLots: { type: 'many', target: 'cracklingLot', localFields: ['sku'], foreignFields: ['productSku'] },
            coaCertificates: { type: 'many', target: 'coaCertificate', localFields: ['sku'], foreignFields: ['productSku'] },
        },
    },
    tank: {
        pk: 'code',
        defaults: () => ({ active: true }),
        relations: {
            batches: { type: 'many', target: 'batch', localFields: ['code'], foreignFields: ['tankCode'] },
            tankPutAways: { type: 'many', target: 'tankPutAway', localFields: ['code'], foreignFields: ['tankCode'] },
            consolidations: { type: 'many', target: 'consolidation', localFields: ['code'], foreignFields: ['destTankCode'] },
            consolidationSources: { type: 'many', target: 'consolidationSource', localFields: ['code'], foreignFields: ['tankCode'] },
            packaging: { type: 'many', target: 'packaging', localFields: ['code'], foreignFields: ['tankCode'] },
        },
    },
    packagingType: {
        pk: 'code',
        defaults: () => ({ active: true }),
        relations: {
            packaging: { type: 'many', target: 'packaging', localFields: ['code'], foreignFields: ['packagingTypeCode'] },
        },
    },
    coldCabinet: {
        pk: 'code',
        defaults: () => ({ status: 'ACTIVE' }),
        relations: {
            coldPutAways: { type: 'many', target: 'coldPutAway', localFields: ['code'], foreignFields: ['cabinetCode'] },
            requisitionIssues: { type: 'many', target: 'requisitionIssue', localFields: ['code'], foreignFields: ['cabinetCode'] },
            requisitionReturns: { type: 'many', target: 'requisitionReturn', localFields: ['code'], foreignFields: ['cabinetCode'] },
        },
    },
    qaSpec: {
        pk: 'id',
        autoIncrement: true,
        uniqueKeys: { specCode_specVersion: ['specCode', 'specVersion'] },
        defaults: () => ({
            maxFfaPct: null,
            maxMcPct: null,
            maxMoisturePct: null,
            active: true,
        }),
        relations: {
            qaInspections: { type: 'many', target: 'qaInspection', localFields: ['specCode', 'specVersion'], foreignFields: ['specCode', 'specVersion'] },
            coaCertificates: { type: 'many', target: 'coaCertificate', localFields: ['specCode', 'specVersion'], foreignFields: ['specCode', 'specVersion'] },
        },
    },
    productionPlan: {
        pk: 'planNo',
        defaults: () => ({
            status: 'DRAFT',
            note: null,
            createdBy: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        }),
        relations: {
            creator: { type: 'one', target: 'user', localFields: ['createdBy'], foreignFields: ['id'] },
            items: { type: 'many', target: 'productionPlanItem', localFields: ['planNo'], foreignFields: ['planNo'] },
            procurementPlans: { type: 'many', target: 'rmProcurementPlan', localFields: ['planNo'], foreignFields: ['planNo'] },
        },
    },
    productionPlanItem: {
        pk: 'id',
        autoIncrement: true,
        defaults: () => ({
            linkedBatchNo: null,
            status: 'PLANNED',
        }),
        relations: {
            plan: { type: 'one', target: 'productionPlan', localFields: ['planNo'], foreignFields: ['planNo'] },
            salesOrder: { type: 'one', target: 'salesOrder', localFields: ['soNumber'], foreignFields: ['soNumber'] },
            linkedBatch: { type: 'one', target: 'batch', localFields: ['linkedBatchNo'], foreignFields: ['batchNo'] },
        },
    },
    rmProcurementPlan: {
        pk: 'id',
        autoIncrement: true,
        defaults: () => ({
            supplierCode: null,
            status: 'PLANNED',
            linkedReceivingNo: null,
        }),
        relations: {
            plan: { type: 'one', target: 'productionPlan', localFields: ['planNo'], foreignFields: ['planNo'] },
            rawMaterial: { type: 'one', target: 'rawMaterial', localFields: ['rawMaterialSku'], foreignFields: ['sku'] },
            supplier: { type: 'one', target: 'supplier', localFields: ['supplierCode'], foreignFields: ['code'] },
        },
    },
    receiving: {
        pk: 'lotNo',
        defaults: () => ({
            vehicleNo: null,
            tareKg: 0,
            note: null,
            createdBy: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        }),
        relations: {
            rawMaterial: { type: 'one', target: 'rawMaterial', localFields: ['rawMaterialSku'], foreignFields: ['sku'] },
            creator: { type: 'one', target: 'user', localFields: ['createdBy'], foreignFields: ['id'] },
            suppliers: { type: 'many', target: 'receivingSupplier', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            coldPutAways: { type: 'many', target: 'coldPutAway', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            requisitionIssues: { type: 'many', target: 'requisitionIssue', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            requisitionReturns: { type: 'many', target: 'requisitionReturn', localFields: ['lotNo'], foreignFields: ['lotNo'] },
        },
    },
    receivingSupplier: {
        pk: 'id',
        autoIncrement: true,
        relations: {
            receiving: { type: 'one', target: 'receiving', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            supplier: { type: 'one', target: 'supplier', localFields: ['supplierCode'], foreignFields: ['code'] },
        },
    },
    coldPutAway: {
        pk: 'id',
        autoIncrement: true,
        relations: {
            receiving: { type: 'one', target: 'receiving', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            cabinet: { type: 'one', target: 'coldCabinet', localFields: ['cabinetCode'], foreignFields: ['code'] },
        },
    },
    requisition: {
        pk: 'requisitionNo',
        defaults: () => ({
            note: null,
            createdBy: null,
            createdAt: new Date(),
            updatedAt: new Date(),
        }),
        relations: {
            rawMaterial: { type: 'one', target: 'rawMaterial', localFields: ['rawMaterialSku'], foreignFields: ['sku'] },
            creator: { type: 'one', target: 'user', localFields: ['createdBy'], foreignFields: ['id'] },
            issues: { type: 'many', target: 'requisitionIssue', localFields: ['requisitionNo'], foreignFields: ['requisitionNo'] },
            returns: { type: 'many', target: 'requisitionReturn', localFields: ['requisitionNo'], foreignFields: ['requisitionNo'] },
            batch: { type: 'one', target: 'batch', localFields: ['requisitionNo'], foreignFields: ['requisitionNo'] },
        },
    },
    requisitionIssue: {
        pk: 'id',
        autoIncrement: true,
        uniqueKeys: { requisitionNo_round: ['requisitionNo', 'round'] },
        relations: {
            requisition: { type: 'one', target: 'requisition', localFields: ['requisitionNo'], foreignFields: ['requisitionNo'] },
            receiving: { type: 'one', target: 'receiving', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            cabinet: { type: 'one', target: 'coldCabinet', localFields: ['cabinetCode'], foreignFields: ['code'] },
        },
    },
    requisitionReturn: {
        pk: 'id',
        autoIncrement: true,
        relations: {
            requisition: { type: 'one', target: 'requisition', localFields: ['requisitionNo'], foreignFields: ['requisitionNo'] },
            receiving: { type: 'one', target: 'receiving', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            cabinet: { type: 'one', target: 'coldCabinet', localFields: ['cabinetCode'], foreignFields: ['code'] },
        },
    },
    batch: {
        pk: 'batchNo',
        uniqueKeys: { requisitionNo: ['requisitionNo'] },
        defaults: () => ({
            batchType: 'NORMAL',
            hotOilTempC: null,
            renderingTempC: null,
            ref: null,
            tankCode: null,
            initialOilKg: 0,
            startedAt: null,
            endedAt: null,
            isBackdated: false,
            recordedAt: new Date(),
            note: null,
            createdBy: null,
        }),
        relations: {
            requisition: { type: 'one', target: 'requisition', localFields: ['requisitionNo'], foreignFields: ['requisitionNo'] },
            tank: { type: 'one', target: 'tank', localFields: ['tankCode'], foreignFields: ['code'] },
            creator: { type: 'one', target: 'user', localFields: ['createdBy'], foreignFields: ['id'] },
            finishGood: { type: 'one', target: 'finishGood', localFields: ['batchNo'], foreignFields: ['batchNo'] },
            cracklingSources: { type: 'many', target: 'cracklingSource', localFields: ['batchNo'], foreignFields: ['batchNo'] },
            planItems: { type: 'many', target: 'productionPlanItem', localFields: ['batchNo'], foreignFields: ['linkedBatchNo'] },
        },
    },
    finishGood: {
        pk: 'batchNo',
        relations: {
            batch: { type: 'one', target: 'batch', localFields: ['batchNo'], foreignFields: ['batchNo'] },
        },
    },
    cracklingLot: {
        pk: 'ckLotNo',
        relations: {
            product: { type: 'one', target: 'product', localFields: ['productSku'], foreignFields: ['sku'] },
            sources: { type: 'many', target: 'cracklingSource', localFields: ['ckLotNo'], foreignFields: ['ckLotNo'] },
            deliveryItems: { type: 'many', target: 'deliveryItem', localFields: ['ckLotNo'], foreignFields: ['ckLotNo'] },
            coaCertificates: { type: 'many', target: 'coaCertificate', localFields: ['ckLotNo'], foreignFields: ['ckLotNo'] },
        },
    },
    cracklingSource: {
        pk: 'id',
        autoIncrement: true,
        relations: {
            cracklingLot: { type: 'one', target: 'cracklingLot', localFields: ['ckLotNo'], foreignFields: ['ckLotNo'] },
            batch: { type: 'one', target: 'batch', localFields: ['batchNo'], foreignFields: ['batchNo'] },
        },
    },
    qaInspection: {
        pk: 'id',
        autoIncrement: true,
        defaults: () => ({
            specVersion: 1,
            ffaPct: null,
            mcPct: null,
            moisturePct: null,
            retestOfId: null,
            inspectorId: null,
        }),
        relations: {
            spec: { type: 'one', target: 'qaSpec', localFields: ['specCode', 'specVersion'], foreignFields: ['specCode', 'specVersion'] },
            retestOf: { type: 'one', target: 'qaInspection', localFields: ['retestOfId'], foreignFields: ['id'] },
            retests: { type: 'many', target: 'qaInspection', localFields: ['id'], foreignFields: ['retestOfId'] },
            inspector: { type: 'one', target: 'user', localFields: ['inspectorId'], foreignFields: ['id'] },
        },
    },
    coaCertificate: {
        pk: 'coaNo',
        defaults: () => ({
            deliveryNo: null,
            clLotNo: null,
            ckLotNo: null,
            ffaPct: null,
            mcPct: null,
            moisturePct: null,
            specVersion: 1,
            status: 'ISSUED',
            issuedBy: null,
        }),
        relations: {
            delivery: { type: 'one', target: 'delivery', localFields: ['deliveryNo'], foreignFields: ['deliveryNo'] },
            consolidation: { type: 'one', target: 'consolidation', localFields: ['clLotNo'], foreignFields: ['clLotNo'] },
            cracklingLot: { type: 'one', target: 'cracklingLot', localFields: ['ckLotNo'], foreignFields: ['ckLotNo'] },
            customer: { type: 'one', target: 'customer', localFields: ['customerCode'], foreignFields: ['code'] },
            product: { type: 'one', target: 'product', localFields: ['productSku'], foreignFields: ['sku'] },
            spec: { type: 'one', target: 'qaSpec', localFields: ['specCode', 'specVersion'], foreignFields: ['specCode', 'specVersion'] },
            issuer: { type: 'one', target: 'user', localFields: ['issuedBy'], foreignFields: ['id'] },
        },
    },
    tankPutAway: {
        pk: 'lotNo',
        relations: {
            tank: { type: 'one', target: 'tank', localFields: ['tankCode'], foreignFields: ['code'] },
            consolidationSource: { type: 'one', target: 'consolidationSource', localFields: ['lotNo'], foreignFields: ['lotNo'] },
        },
    },
    consolidation: {
        pk: 'clLotNo',
        relations: {
            destTank: { type: 'one', target: 'tank', localFields: ['destTankCode'], foreignFields: ['code'] },
            sources: { type: 'many', target: 'consolidationSource', localFields: ['clLotNo'], foreignFields: ['clLotNo'] },
            packaging: { type: 'many', target: 'packaging', localFields: ['clLotNo'], foreignFields: ['clLotNo'] },
            coaCertificates: { type: 'many', target: 'coaCertificate', localFields: ['clLotNo'], foreignFields: ['clLotNo'] },
        },
    },
    consolidationSource: {
        pk: 'id',
        autoIncrement: true,
        uniqueKeys: {
            lotNo: ['lotNo'],
            clLotNo_lotNo: ['clLotNo', 'lotNo'],
        },
        relations: {
            consolidation: { type: 'one', target: 'consolidation', localFields: ['clLotNo'], foreignFields: ['clLotNo'] },
            tankPutAway: { type: 'one', target: 'tankPutAway', localFields: ['lotNo'], foreignFields: ['lotNo'] },
            tank: { type: 'one', target: 'tank', localFields: ['tankCode'], foreignFields: ['code'] },
        },
    },
    packaging: {
        pk: 'packageNo',
        defaults: () => ({ containerNo: null, tareKg: 0 }),
        relations: {
            consolidation: { type: 'one', target: 'consolidation', localFields: ['clLotNo'], foreignFields: ['clLotNo'] },
            tank: { type: 'one', target: 'tank', localFields: ['tankCode'], foreignFields: ['code'] },
            packagingType: { type: 'one', target: 'packagingType', localFields: ['packagingTypeCode'], foreignFields: ['code'] },
            deliveryItem: { type: 'one', target: 'deliveryItem', localFields: ['packageNo'], foreignFields: ['packageNo'] },
        },
    },
    salesOrder: {
        pk: 'soNumber',
        defaults: () => ({
            targetDeliveryDate: null,
            customerPoRef: null,
            status: 'OPEN',
        }),
        relations: {
            customer: { type: 'one', target: 'customer', localFields: ['customerCode'], foreignFields: ['code'] },
            lines: { type: 'many', target: 'salesOrderLine', localFields: ['soNumber'], foreignFields: ['soNumber'] },
            deliveries: { type: 'many', target: 'delivery', localFields: ['soNumber'], foreignFields: ['soNumber'] },
            planItems: { type: 'many', target: 'productionPlanItem', localFields: ['soNumber'], foreignFields: ['soNumber'] },
        },
    },
    salesOrderLine: {
        pk: 'id',
        autoIncrement: true,
        relations: {
            salesOrder: { type: 'one', target: 'salesOrder', localFields: ['soNumber'], foreignFields: ['soNumber'] },
            product: { type: 'one', target: 'product', localFields: ['productSku'], foreignFields: ['sku'] },
        },
    },
    delivery: {
        pk: 'deliveryNo',
        defaults: () => ({
            soNumber: null,
            dispatchedAt: null,
            vehicleNo: null,
        }),
        relations: {
            salesOrder: { type: 'one', target: 'salesOrder', localFields: ['soNumber'], foreignFields: ['soNumber'] },
            customer: { type: 'one', target: 'customer', localFields: ['customerCode'], foreignFields: ['code'] },
            items: { type: 'many', target: 'deliveryItem', localFields: ['deliveryNo'], foreignFields: ['deliveryNo'] },
            coaCertificates: { type: 'many', target: 'coaCertificate', localFields: ['deliveryNo'], foreignFields: ['deliveryNo'] },
        },
    },
    deliveryItem: {
        pk: 'id',
        autoIncrement: true,
        uniqueKeys: { packageNo: ['packageNo'] },
        defaults: () => ({
            packageNo: null,
            ckLotNo: null,
        }),
        relations: {
            delivery: { type: 'one', target: 'delivery', localFields: ['deliveryNo'], foreignFields: ['deliveryNo'] },
            packaging: { type: 'one', target: 'packaging', localFields: ['packageNo'], foreignFields: ['packageNo'] },
            cracklingLot: { type: 'one', target: 'cracklingLot', localFields: ['ckLotNo'], foreignFields: ['ckLotNo'] },
        },
    },
}

const ALL_MODELS = Object.keys(MODEL_SPECS) as ModelName[]

function cloneValue<T>(val: T): T {
    if (val === null || val === undefined || typeof val !== 'object') {
        return val
    }
    if (val instanceof Date) {
        return new Date(val.getTime()) as T
    }
    if (Prisma.Decimal.isDecimal(val)) {
        return new Prisma.Decimal(val.toString()) as T
    }
    if (Array.isArray(val)) {
        return val.map((item) => cloneValue(item)) as T
    }
    const copy: Row = {}
    for (const [k, v] of Object.entries(val)) {
        copy[k] = cloneValue(v)
    }
    return copy as T
}

function normalizeScalar(val: unknown): unknown {
    if (val === Prisma.DbNull || val === Prisma.JsonNull) {
        return null
    }
    if (Prisma.Decimal.isDecimal(val)) {
        return Number(val.toString())
    }
    return val
}

function compareValues(a: unknown, b: unknown): number {
    if (a === b) return 0
    if (a === null || a === undefined) return -1
    if (b === null || b === undefined) return 1
    if (a instanceof Date || b instanceof Date) {
        const ta = a instanceof Date ? a.getTime() : new Date(String(a)).getTime()
        const tb = b instanceof Date ? b.getTime() : new Date(String(b)).getTime()
        return ta - tb
    }
    const na = normalizeScalar(a)
    const nb = normalizeScalar(b)
    if (typeof na === 'number' && typeof nb === 'number') {
        return na - nb
    }
    if (typeof na === 'boolean' && typeof nb === 'boolean') {
        return Number(na) - Number(nb)
    }
    const sa = String(na)
    const sb = String(nb)
    return sa < sb ? -1 : sa > sb ? 1 : 0
}

function isPlainObject(val: unknown): val is Record<string, any> {
    return (
        val !== null &&
        typeof val === 'object' &&
        !(val instanceof Date) &&
        !Array.isArray(val) &&
        !Prisma.Decimal.isDecimal(val)
    )
}

interface LockEntry {
    holderTxId: string
    queue: Array<{ txId: string; resolve: () => void }>
}

export interface InMemoryPrismaHarness {
    prisma: PrismaClient
    reset: () => Promise<void>
    seedFromWorkbook: () => Promise<ParsedAuditWorkbook>
    getUsers: () => Record<Role, SeededUserRecord>
    signCookieForUser: (
        user: Pick<
            SeededUserRecord,
            'id' | 'email' | 'fullName' | 'role' | 'department' | 'mustChangePassword' | 'tokenVersion'
        >,
        overrides?: Partial<{
            mustChangePassword: boolean
            tokenVersion: number
            role: Role
            department: string
        }>,
    ) => Promise<string>
}

let cachedWorkbook: ParsedAuditWorkbook | null = null
let cachedPasswordHash: string | null = null

async function loadCachedWorkbook(): Promise<ParsedAuditWorkbook> {
    if (!cachedWorkbook) {
        cachedWorkbook = await parseAuditWorkbook(WORKBOOK_PATH)
    }
    return cachedWorkbook
}

async function getCachedPasswordHash(): Promise<string> {
    if (!cachedPasswordHash) {
        cachedPasswordHash = await bcrypt.hash(TEST_USER_PASSWORD, 4)
    }
    return cachedPasswordHash
}

/**
 * Creates an isolated stateful in-memory PrismaClient with transactional rollback,
 * async `FOR UPDATE` mutex lock queue, relation hydration, and workbook seeding.
 */
export function createInMemoryPrismaHarness(): InMemoryPrismaHarness {
    const tables = new Map<ModelName, Map<string | number, Row>>()
    const autoInc = new Map<ModelName, number>()
    const locks = new Map<string, LockEntry>()
    let txCounter = 0

    for (const model of ALL_MODELS) {
        tables.set(model, new Map())
        autoInc.set(model, 0)
    }

    async function acquireLock(
        txId: string,
        key: string,
        heldLocks: Set<string>,
    ): Promise<void> {
        const entry = locks.get(key)
        if (!entry) {
            locks.set(key, { holderTxId: txId, queue: [] })
            heldLocks.add(key)
            return
        }
        if (entry.holderTxId === txId) {
            heldLocks.add(key)
            return
        }
        await new Promise<void>((resolve) => {
            entry.queue.push({ txId, resolve })
        })
        heldLocks.add(key)
    }

    function releaseLocks(txId: string, heldLocks: Set<string>): void {
        for (const key of heldLocks) {
            const entry = locks.get(key)
            if (entry && entry.holderTxId === txId) {
                const next = entry.queue.shift()
                if (next) {
                    entry.holderTxId = next.txId
                    next.resolve()
                } else {
                    locks.delete(key)
                }
            }
        }
        heldLocks.clear()
    }

    function getRows(model: ModelName): Row[] {
        return Array.from(tables.get(model)!.values())
    }

    function findRelatedRows(
        sourceModel: ModelName,
        sourceRow: Row,
        rel: RelationSpec,
    ): Row[] {
        for (const lf of rel.localFields) {
            if (sourceRow[lf] === null || sourceRow[lf] === undefined) {
                return []
            }
        }
        const candidates = getRows(rel.target)
        return candidates.filter((targetRow) =>
            rel.localFields.every((lf, idx) => {
                const ff = rel.foreignFields[idx]
                return (
                    normalizeScalar(targetRow[ff]) ===
                    normalizeScalar(sourceRow[lf])
                )
            }),
        )
    }

    function matchesFieldFilter(value: unknown, filter: unknown): boolean {
        if (filter === undefined) return true
        if (filter === null) return value === null || value === undefined

        if (!isPlainObject(filter)) {
            return compareValues(value, filter) === 0
        }

        const scalarFilterKeys = [
            'equals',
            'in',
            'notIn',
            'not',
            'contains',
            'startsWith',
            'endsWith',
            'gt',
            'gte',
            'lt',
            'lte',
            'mode',
        ]
        const keys = Object.keys(filter)
        const isScalarOp = keys.some((k) => scalarFilterKeys.includes(k))
        if (!isScalarOp) {
            return compareValues(value, filter) === 0
        }

        if ('equals' in filter && compareValues(value, filter.equals) !== 0) {
            return false
        }
        if ('in' in filter && Array.isArray(filter.in)) {
            if (!filter.in.some((item: unknown) => compareValues(value, item) === 0)) {
                return false
            }
        }
        if ('notIn' in filter && Array.isArray(filter.notIn)) {
            if (filter.notIn.some((item: unknown) => compareValues(value, item) === 0)) {
                return false
            }
        }
        if ('not' in filter) {
            if (isPlainObject(filter.not)) {
                if (matchesFieldFilter(value, filter.not)) return false
            } else if (compareValues(value, filter.not) === 0) {
                return false
            }
        }
        if ('contains' in filter) {
            if (value === null || value === undefined) return false
            const hay = String(value).toLowerCase()
            const needle = String(filter.contains).toLowerCase()
            if (!hay.includes(needle)) return false
        }
        if ('startsWith' in filter) {
            if (value === null || value === undefined) return false
            const hay = String(value).toLowerCase()
            const needle = String(filter.startsWith).toLowerCase()
            if (!hay.startsWith(needle)) return false
        }
        if ('endsWith' in filter) {
            if (value === null || value === undefined) return false
            const hay = String(value).toLowerCase()
            const needle = String(filter.endsWith).toLowerCase()
            if (!hay.endsWith(needle)) return false
        }
        if ('gt' in filter) {
            if (value === null || value === undefined) return false
            if (!(compareValues(value, filter.gt) > 0)) return false
        }
        if ('gte' in filter) {
            if (value === null || value === undefined) return false
            if (!(compareValues(value, filter.gte) >= 0)) return false
        }
        if ('lt' in filter) {
            if (value === null || value === undefined) return false
            if (!(compareValues(value, filter.lt) < 0)) return false
        }
        if ('lte' in filter) {
            if (value === null || value === undefined) return false
            if (!(compareValues(value, filter.lte) <= 0)) return false
        }

        return true
    }

    function matchesWhere(model: ModelName, row: Row, where: Row | undefined): boolean {
        if (!where) return true
        const spec = MODEL_SPECS[model]

        for (const [key, cond] of Object.entries(where)) {
            if (cond === undefined) continue

            if (key === 'AND') {
                const list = Array.isArray(cond) ? cond : [cond]
                if (!list.every((sub) => matchesWhere(model, row, sub))) {
                    return false
                }
                continue
            }
            if (key === 'OR') {
                const list = Array.isArray(cond) ? cond : [cond]
                if (!list.some((sub) => matchesWhere(model, row, sub))) {
                    return false
                }
                continue
            }
            if (key === 'NOT') {
                const list = Array.isArray(cond) ? cond : [cond]
                if (list.some((sub) => matchesWhere(model, row, sub))) {
                    return false
                }
                continue
            }

            if (
                spec.uniqueKeys &&
                spec.uniqueKeys[key] &&
                spec.uniqueKeys[key].length > 1 &&
                isPlainObject(cond)
            ) {
                const fields = spec.uniqueKeys[key]
                const matched = fields.every(
                    (f) => compareValues(row[f], cond[f]) === 0,
                )
                if (!matched) return false
                continue
            }

            const rel = spec.relations[key]
            if (rel) {
                const related = findRelatedRows(model, row, rel)
                if (rel.type === 'one') {
                    if (cond === null) {
                        if (related.length > 0) return false
                    } else if (isPlainObject(cond)) {
                        if (cond.is === null) {
                            if (related.length > 0) return false
                        } else if (cond.is !== undefined) {
                            if (
                                related.length === 0 ||
                                !matchesWhere(rel.target, related[0], cond.is)
                            ) {
                                return false
                            }
                        } else if (cond.isNot === null) {
                            if (related.length === 0) return false
                        } else if (
                            related.length === 0 ||
                            !matchesWhere(rel.target, related[0], cond)
                        ) {
                            return false
                        }
                    }
                } else {
                    if (isPlainObject(cond)) {
                        if ('some' in cond) {
                            if (
                                !related.some((r) =>
                                    matchesWhere(rel.target, r, cond.some),
                                )
                            ) {
                                return false
                            }
                        }
                        if ('none' in cond) {
                            if (
                                related.some((r) =>
                                    matchesWhere(rel.target, r, cond.none),
                                )
                            ) {
                                return false
                            }
                        }
                        if ('every' in cond) {
                            if (
                                !related.every((r) =>
                                    matchesWhere(rel.target, r, cond.every),
                                )
                            ) {
                                return false
                            }
                        }
                    }
                }
                continue
            }

            if (!matchesFieldFilter(row[key], cond)) {
                return false
            }
        }

        return true
    }

    function applyOrderBy(rows: Row[], orderBy: any): Row[] {
        if (!orderBy) return rows
        const orders: Row[] = Array.isArray(orderBy) ? orderBy : [orderBy]
        return [...rows].sort((a, b) => {
            for (const ord of orders) {
                for (const [field, dir] of Object.entries(ord)) {
                    const cmp = compareValues(a[field], b[field])
                    if (cmp !== 0) {
                        return dir === 'desc' ? -cmp : cmp
                    }
                }
            }
            return 0
        })
    }

    function projectRow(
        model: ModelName,
        row: Row,
        options?: { include?: Row; select?: Row },
    ): Row {
        const spec = MODEL_SPECS[model]
        const include = options?.include
        const select = options?.select

        const out: Row = {}
        if (select) {
            for (const [k, v] of Object.entries(select)) {
                if (!v) continue
                if (k === '_count' && isPlainObject(v) && isPlainObject(v.select)) {
                    const counts: Row = {}
                    for (const [relName, flag] of Object.entries(v.select)) {
                        if (!flag) continue
                        const rel = spec.relations[relName]
                        if (rel) {
                            counts[relName] = findRelatedRows(model, row, rel).length
                        }
                    }
                    out._count = counts
                    continue
                }
                const rel = spec.relations[k]
                if (rel) {
                    out[k] = projectRelation(model, row, rel, v)
                } else {
                    out[k] = cloneValue(row[k])
                }
            }
            return out
        }

        for (const [k, v] of Object.entries(row)) {
            out[k] = cloneValue(v)
        }

        if (include) {
            for (const [k, v] of Object.entries(include)) {
                if (!v) continue
                if (k === '_count' && isPlainObject(v) && isPlainObject(v.select)) {
                    const counts: Row = {}
                    for (const [relName, flag] of Object.entries(v.select)) {
                        if (!flag) continue
                        const rel = spec.relations[relName]
                        if (rel) {
                            counts[relName] = findRelatedRows(model, row, rel).length
                        }
                    }
                    out._count = counts
                    continue
                }
                const rel = spec.relations[k]
                if (rel) {
                    out[k] = projectRelation(model, row, rel, v)
                }
            }
        }

        return out
    }

    function projectRelation(
        sourceModel: ModelName,
        sourceRow: Row,
        rel: RelationSpec,
        specArg: unknown,
    ): unknown {
        let related = findRelatedRows(sourceModel, sourceRow, rel)
        const opts = isPlainObject(specArg) ? specArg : {}
        if (opts.where) {
            related = related.filter((r) =>
                matchesWhere(rel.target, r, opts.where),
            )
        }
        if (opts.orderBy) {
            related = applyOrderBy(related, opts.orderBy)
        }
        if (typeof opts.skip === 'number') {
            related = related.slice(opts.skip)
        }
        if (typeof opts.take === 'number') {
            related = related.slice(0, opts.take)
        }

        const childProjection =
            opts.include || opts.select
                ? { include: opts.include, select: opts.select }
                : undefined

        if (rel.type === 'one') {
            if (related.length === 0) return null
            return projectRow(rel.target, related[0], childProjection)
        }
        return related.map((r) => projectRow(rel.target, r, childProjection))
    }

    function insertRow(
        model: ModelName,
        rawData: Row,
        undoLog?: Array<() => void>,
    ): Row {
        const spec = MODEL_SPECS[model]
        const table = tables.get(model)!
        const defaults = spec.defaults ? spec.defaults() : {}
        const nestedCreates: Array<{ rel: RelationSpec; items: Row[] }> = []
        const row: Row = { ...defaults }

        for (const [k, v] of Object.entries(rawData)) {
            if (v === undefined) continue
            const rel = spec.relations[k]
            if (rel && isPlainObject(v) && ('create' in v || 'createMany' in v)) {
                const items: Row[] = []
                if ('create' in v) {
                    const c = Array.isArray(v.create) ? v.create : [v.create]
                    items.push(...c)
                }
                if ('createMany' in v && Array.isArray(v.createMany?.data)) {
                    items.push(...v.createMany.data)
                }
                nestedCreates.push({ rel, items })
                continue
            }
            row[k] = cloneValue(normalizeScalar(v))
        }

        if (spec.autoIncrement && row[spec.pk] === undefined) {
            const nextId = (autoInc.get(model) ?? 0) + 1
            autoInc.set(model, nextId)
            row[spec.pk] = nextId
        }

        const pkVal = row[spec.pk]
        if (pkVal === undefined || pkVal === null) {
            throw new Error(`Missing primary key ${spec.pk} on ${model}`)
        }
        if (table.has(pkVal)) {
            const err = new Error(`Unique constraint failed on ${model}.${spec.pk}: ${pkVal}`)
            ;(err as any).code = 'P2002'
            throw err
        }

        table.set(pkVal, row)
        if (undoLog) {
            undoLog.push(() => {
                table.delete(pkVal)
            })
        }

        for (const { rel, items } of nestedCreates) {
            for (const item of items) {
                const childData: Row = { ...item }
                rel.localFields.forEach((lf, idx) => {
                    childData[rel.foreignFields[idx]] = row[lf]
                })
                insertRow(rel.target, childData, undoLog)
            }
        }

        return row
    }

    function updateRow(
        model: ModelName,
        existing: Row,
        data: Row,
        undoLog?: Array<() => void>,
    ): Row {
        const spec = MODEL_SPECS[model]
        const table = tables.get(model)!
        const pkVal = existing[spec.pk]
        const snapshot = cloneValue(existing)

        const updated: Row = { ...existing }
        for (const [k, v] of Object.entries(data)) {
            if (v === undefined) continue
            if (isPlainObject(v) && ('increment' in v || 'decrement' in v)) {
                const cur = Number(updated[k] ?? 0)
                const delta =
                    'increment' in v
                        ? Number(v.increment)
                        : -Number(v.decrement)
                updated[k] = cur + delta
                continue
            }
            updated[k] = cloneValue(normalizeScalar(v))
        }
        if ('updatedAt' in updated) {
            updated.updatedAt = new Date()
        }

        table.set(pkVal, updated)
        if (undoLog) {
            undoLog.push(() => {
                table.set(pkVal, snapshot)
            })
        }
        return updated
    }

    function deleteRow(
        model: ModelName,
        existing: Row,
        undoLog?: Array<() => void>,
    ): Row {
        const spec = MODEL_SPECS[model]
        const table = tables.get(model)!
        const pkVal = existing[spec.pk]
        const snapshot = cloneValue(existing)
        table.delete(pkVal)
        if (undoLog) {
            undoLog.push(() => {
                table.set(pkVal, snapshot)
            })
        }
        return snapshot
    }

    function createDelegate(
        model: ModelName,
        undoLog?: Array<() => void>,
    ) {
        return {
            findUnique: async (args: { where: Row; include?: Row; select?: Row }) => {
                const found = getRows(model).find((r) =>
                    matchesWhere(model, r, args.where),
                )
                return found ? projectRow(model, found, args) : null
            },
            findUniqueOrThrow: async (args: { where: Row; include?: Row; select?: Row }) => {
                const found = getRows(model).find((r) =>
                    matchesWhere(model, r, args.where),
                )
                if (!found) {
                    const err = new Error(`Record not found in ${model}`)
                    ;(err as any).code = 'P2025'
                    throw err
                }
                return projectRow(model, found, args)
            },
            findFirst: async (args: { where?: Row; orderBy?: any; skip?: number; include?: Row; select?: Row } = {}) => {
                let rows = getRows(model).filter((r) =>
                    matchesWhere(model, r, args.where),
                )
                rows = applyOrderBy(rows, args.orderBy)
                if (typeof args.skip === 'number') rows = rows.slice(args.skip)
                return rows[0] ? projectRow(model, rows[0], args) : null
            },
            findFirstOrThrow: async (args: { where?: Row; orderBy?: any; skip?: number; include?: Row; select?: Row } = {}) => {
                let rows = getRows(model).filter((r) =>
                    matchesWhere(model, r, args.where),
                )
                rows = applyOrderBy(rows, args.orderBy)
                if (typeof args.skip === 'number') rows = rows.slice(args.skip)
                if (!rows[0]) {
                    const err = new Error(`Record not found in ${model}`)
                    ;(err as any).code = 'P2025'
                    throw err
                }
                return projectRow(model, rows[0], args)
            },
            findMany: async (args: { where?: Row; orderBy?: any; skip?: number; take?: number; include?: Row; select?: Row } = {}) => {
                let rows = getRows(model).filter((r) =>
                    matchesWhere(model, r, args.where),
                )
                rows = applyOrderBy(rows, args.orderBy)
                if (typeof args.skip === 'number') rows = rows.slice(args.skip)
                if (typeof args.take === 'number') rows = rows.slice(0, args.take)
                return rows.map((r) => projectRow(model, r, args))
            },
            count: async (args: { where?: Row } = {}) => {
                return getRows(model).filter((r) =>
                    matchesWhere(model, r, args.where),
                ).length
            },
            create: async (args: { data: Row; include?: Row; select?: Row }) => {
                const inserted = insertRow(model, args.data, undoLog)
                return projectRow(model, inserted, args)
            },
            createMany: async (args: { data: Row[]; skipDuplicates?: boolean }) => {
                let count = 0
                for (const item of args.data) {
                    try {
                        insertRow(model, item, undoLog)
                        count++
                    } catch (err: any) {
                        if (args.skipDuplicates && err?.code === 'P2002') {
                            continue
                        }
                        throw err
                    }
                }
                return { count }
            },
            update: async (args: { where: Row; data: Row; include?: Row; select?: Row }) => {
                const existing = getRows(model).find((r) =>
                    matchesWhere(model, r, args.where),
                )
                if (!existing) {
                    const err = new Error(`Record to update not found in ${model}`)
                    ;(err as any).code = 'P2025'
                    throw err
                }
                const saved = updateRow(model, existing, args.data, undoLog)
                return projectRow(model, saved, args)
            },
            updateMany: async (args: { where?: Row; data: Row }) => {
                const matched = getRows(model).filter((r) =>
                    matchesWhere(model, r, args.where),
                )
                for (const row of matched) {
                    updateRow(model, row, args.data, undoLog)
                }
                return { count: matched.length }
            },
            upsert: async (args: { where: Row; create: Row; update: Row; include?: Row; select?: Row }) => {
                const existing = getRows(model).find((r) =>
                    matchesWhere(model, r, args.where),
                )
                const saved = existing
                    ? updateRow(model, existing, args.update, undoLog)
                    : insertRow(model, args.create, undoLog)
                return projectRow(model, saved, args)
            },
            delete: async (args: { where: Row; include?: Row; select?: Row }) => {
                const existing = getRows(model).find((r) =>
                    matchesWhere(model, r, args.where),
                )
                if (!existing) {
                    const err = new Error(`Record to delete not found in ${model}`)
                    ;(err as any).code = 'P2025'
                    throw err
                }
                const projected = projectRow(model, existing, args)
                deleteRow(model, existing, undoLog)
                return projected
            },
            deleteMany: async (args: { where?: Row } = {}) => {
                const matched = getRows(model).filter((r) =>
                    matchesWhere(model, r, args.where),
                )
                for (const row of matched) {
                    deleteRow(model, row, undoLog)
                }
                return { count: matched.length }
            },
        }
    }

    function extractSqlParts(
        stringsOrSql: TemplateStringsArray | { strings: string[]; values: unknown[] },
        values: unknown[],
    ): { sql: string; params: unknown[] } {
        if ('strings' in stringsOrSql) {
            return {
                sql: stringsOrSql.strings.join(' ? ').replace(/\s+/g, ' ').trim(),
                params: stringsOrSql.values,
            }
        }
        return {
            sql: stringsOrSql.join(' ? ').replace(/\s+/g, ' ').trim(),
            params: values,
        }
    }

    function buildClient(ctx?: {
        txId: string
        undoLog: Array<() => void>
        heldLocks: Set<string>
    }): PrismaClient {
        const client: Record<string, any> = {}
        for (const model of ALL_MODELS) {
            client[model] = createDelegate(model, ctx?.undoLog)
        }

        client.$executeRaw = async (
            stringsOrSql: TemplateStringsArray | { strings: string[]; values: unknown[] },
            ...values: unknown[]
        ): Promise<number> => {
            const { sql, params } = extractSqlParts(stringsOrSql, values)
            const upper = sql.toUpperCase()

            if (upper.includes('INSERT INTO DOCUMENT_SEQUENCES')) {
                const prefixDate = String(params[0])
                if (ctx) {
                    await acquireLock(
                        ctx.txId,
                        `document_sequences:${prefixDate}`,
                        ctx.heldLocks,
                    )
                }
                const seqTable = tables.get('documentSequence')!
                if (!seqTable.has(prefixDate)) {
                    insertRow(
                        'documentSequence',
                        { prefixDate, lastSeq: 0 },
                        ctx?.undoLog,
                    )
                    return 1
                }
                return 0
            }

            return 0
        }

        client.$queryRaw = async (
            stringsOrSql: TemplateStringsArray | { strings: string[]; values: unknown[] },
            ...values: unknown[]
        ): Promise<unknown[]> => {
            const { sql, params } = extractSqlParts(stringsOrSql, values)
            const upper = sql.toUpperCase()
            const hasForUpdate = upper.includes('FOR UPDATE')

            if (upper.includes('FROM DOCUMENT_SEQUENCES')) {
                const prefixDate = String(params[0])
                if (hasForUpdate && ctx) {
                    await acquireLock(
                        ctx.txId,
                        `document_sequences:${prefixDate}`,
                        ctx.heldLocks,
                    )
                }
                const row = tables.get('documentSequence')!.get(prefixDate)
                return row ? [{ last_seq: row.lastSeq }] : []
            }

            if (upper.includes('FROM RECEIVINGS')) {
                if (hasForUpdate && ctx) {
                    await acquireLock(ctx.txId, 'receivings', ctx.heldLocks)
                }
                if (upper.includes('WHERE LOT_NO =')) {
                    const lotNo = String(params[0])
                    const row = tables.get('receiving')!.get(lotNo)
                    return row
                        ? [
                              {
                                  lot_no: row.lotNo,
                                  received_at: new Date(row.receivedAt),
                                  net_kg: Number(row.netKg),
                                  remaining_kg: Number(row.remainingKg),
                              },
                          ]
                        : []
                }
                const sku = String(params[0])
                return getRows('receiving')
                    .filter(
                        (r) =>
                            r.rawMaterialSku === sku && Number(r.remainingKg) > 0,
                    )
                    .sort(
                        (a, b) =>
                            compareValues(a.receivedAt, b.receivedAt) ||
                            compareValues(a.lotNo, b.lotNo),
                    )
                    .map((r) => ({
                        lot_no: r.lotNo,
                        received_at: new Date(r.receivedAt),
                        remaining_kg: Number(r.remainingKg),
                    }))
            }

            if (upper.includes('FROM CONSOLIDATIONS')) {
                if (hasForUpdate && ctx) {
                    await acquireLock(ctx.txId, 'consolidations', ctx.heldLocks)
                }
                if (upper.includes('WHERE CL_LOT_NO =')) {
                    const clLotNo = String(params[0])
                    const row = tables.get('consolidation')!.get(clLotNo)
                    return row
                        ? [
                              {
                                  cl_lot_no: row.clLotNo,
                                  output_kg: Number(row.outputKg),
                                  remaining_kg: Number(row.remainingKg),
                              },
                          ]
                        : []
                }
                return getRows('consolidation')
                    .filter((c) => Number(c.remainingKg) > 0)
                    .sort(
                        (a, b) =>
                            compareValues(a.consolidatedAt, b.consolidatedAt) ||
                            compareValues(a.clLotNo, b.clLotNo),
                    )
                    .map((c) => ({
                        cl_lot_no: c.clLotNo,
                        consolidated_at: new Date(c.consolidatedAt),
                        dest_tank_code: c.destTankCode,
                        remaining_kg: Number(c.remainingKg),
                    }))
            }

            if (upper.includes('FROM TANKS')) {
                const code = String(params[0])
                if (hasForUpdate && ctx) {
                    await acquireLock(ctx.txId, `tanks:${code}`, ctx.heldLocks)
                }
                const row = tables.get('tank')!.get(code)
                return row
                    ? [
                          {
                              code: row.code,
                              capacity_kg: Number(row.capacityKg),
                              active: Boolean(row.active),
                          },
                      ]
                    : []
            }

            if (upper.includes('FROM CRACKLING_LOTS')) {
                const ckLotNo = String(params[0])
                if (hasForUpdate && ctx) {
                    await acquireLock(
                        ctx.txId,
                        `crackling_lots:${ckLotNo}`,
                        ctx.heldLocks,
                    )
                }
                const row = tables.get('cracklingLot')!.get(ckLotNo)
                return row
                    ? [
                          {
                              ck_lot_no: row.ckLotNo,
                              collected_at: new Date(row.collectedAt),
                              remaining_kg: Number(row.remainingKg),
                          },
                      ]
                    : []
            }

            if (upper.includes('FROM PRODUCTION_PLAN_ITEMS')) {
                const itemId = Number(params[0])
                if (hasForUpdate && ctx) {
                    await acquireLock(
                        ctx.txId,
                        `production_plan_items:${itemId}`,
                        ctx.heldLocks,
                    )
                }
                const row = tables.get('productionPlanItem')!.get(itemId)
                return row
                    ? [
                          {
                              id: row.id,
                              plan_no: row.planNo,
                              so_number: row.soNumber,
                              target_delivery_date: new Date(row.targetDeliveryDate),
                              planned_batch_date: new Date(row.plannedBatchDate),
                              needed_oil_kg: Number(row.neededOilKg),
                              planned_rm_kg: Number(row.plannedRmKg),
                              linked_batch_no: row.linkedBatchNo,
                              status: row.status,
                          },
                      ]
                    : []
            }

            throw new Error(`Unsupported $queryRaw SQL in in-memory harness: ${sql}`)
        }

        client.$transaction = async <T>(
            fnOrOps: ((tx: DbTx) => Promise<T>) | Array<Promise<unknown>>,
            _options?: { maxWait?: number; timeout?: number },
        ): Promise<T> => {
            if (Array.isArray(fnOrOps)) {
                return (await Promise.all(fnOrOps)) as unknown as T
            }

            if (ctx) {
                return fnOrOps(client as unknown as DbTx)
            }

            const txId = `tx-${++txCounter}`
            const undoLog: Array<() => void> = []
            const heldLocks = new Set<string>()
            const txClient = buildClient({ txId, undoLog, heldLocks })

            try {
                const result = await fnOrOps(txClient as unknown as DbTx)
                return result
            } catch (err) {
                for (let i = undoLog.length - 1; i >= 0; i--) {
                    undoLog[i]()
                }
                throw err
            } finally {
                releaseLocks(txId, heldLocks)
            }
        }

        client.$disconnect = async () => {}

        return client as PrismaClient
    }

    const prisma = buildClient()
    let seededUsers = {} as Record<Role, SeededUserRecord>

    async function seedAll(): Promise<ParsedAuditWorkbook> {
        for (const model of ALL_MODELS) {
            tables.get(model)!.clear()
            autoInc.set(model, 0)
        }
        locks.clear()

        const [workbook, passwordHash] = await Promise.all([
            loadCachedWorkbook(),
            getCachedPasswordHash(),
        ])

        await prisma.qaSpec.createMany({
            data: [
                {
                    specCode: 'FG-OIL',
                    specVersion: 1,
                    stage: QaStage.POST_PRODUCTION,
                    maxFfaPct: 0.5,
                    maxMcPct: 0.2,
                    maxMoisturePct: null,
                    active: true,
                },
                {
                    specCode: 'CK-MOIST',
                    specVersion: 1,
                    stage: QaStage.CRACKLING,
                    maxFfaPct: null,
                    maxMcPct: null,
                    maxMoisturePct: 10.0,
                    active: true,
                },
            ],
        })

        const usersMap = {} as Record<Role, SeededUserRecord>
        for (const cfg of ROLE_USER_CONFIGS) {
            const created = await prisma.user.create({
                data: {
                    email: cfg.email,
                    passwordHash,
                    fullName: cfg.fullName,
                    role: cfg.role,
                    department: cfg.department,
                    status: UserStatus.ACTIVE,
                    mustChangePassword: false,
                    tokenVersion: 1,
                },
            })
            usersMap[cfg.role] = created as SeededUserRecord
        }
        seededUsers = usersMap

        await prisma.supplier.createMany({ data: workbook.suppliers })
        await prisma.customer.createMany({ data: workbook.customers })
        await prisma.rawMaterial.createMany({ data: workbook.rawMaterials })
        await prisma.product.createMany({ data: workbook.products })
        await prisma.tank.createMany({ data: workbook.tanks })
        await prisma.packagingType.createMany({ data: workbook.packagingTypes })
        await prisma.coldCabinet.createMany({ data: workbook.coldCabinets })

        await prisma.receiving.createMany({ data: workbook.receivings })
        await prisma.receivingSupplier.createMany({ data: workbook.receivingSuppliers })
        await prisma.coldPutAway.createMany({ data: workbook.coldPutAways })

        await prisma.requisition.createMany({ data: workbook.requisitions })
        await prisma.requisitionIssue.createMany({ data: workbook.requisitionIssues })
        await prisma.requisitionReturn.createMany({ data: workbook.requisitionReturns })

        await prisma.batch.createMany({ data: workbook.batches })
        await prisma.finishGood.createMany({ data: workbook.finishGoods })
        await prisma.cracklingLot.createMany({ data: workbook.cracklingLots })
        await prisma.cracklingSource.createMany({ data: workbook.cracklingSources })

        await prisma.tankPutAway.createMany({ data: workbook.tankPutAways })
        await prisma.consolidation.createMany({ data: workbook.consolidations })
        await prisma.consolidationSource.createMany({ data: workbook.consolidationSources })
        await prisma.packaging.createMany({ data: workbook.packaging })

        const createdQaIds: number[] = []
        const deferredRetests: Array<{ index: number; targetIndex: number }> = []
        for (let i = 0; i < workbook.qaInspections.length; i++) {
            const item = workbook.qaInspections[i]
            const hasPriorRetest =
                item.retestOfIndex !== null && item.retestOfIndex < i
            const created = await prisma.qaInspection.create({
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
            await prisma.qaInspection.update({
                where: { id: createdQaIds[index] },
                data: { retestOfId: createdQaIds[targetIndex] },
            })
        }

        await prisma.salesOrder.createMany({ data: workbook.salesOrders })
        await prisma.salesOrderLine.createMany({ data: workbook.salesOrderLines })
        await prisma.delivery.createMany({ data: workbook.deliveries })
        await prisma.deliveryItem.createMany({ data: workbook.deliveryItems })

        return workbook
    }

    async function signCookieForUser(
        user: Pick<
            SeededUserRecord,
            'id' | 'email' | 'fullName' | 'role' | 'department' | 'mustChangePassword' | 'tokenVersion'
        >,
        overrides: Partial<{
            mustChangePassword: boolean
            tokenVersion: number
            role: Role
            department: string
        }> = {},
    ): Promise<string> {
        const token = await signSessionJwt({
            userId: user.id,
            email: user.email,
            fullName: user.fullName,
            role: overrides.role ?? user.role,
            department: overrides.department ?? user.department,
            mustChangePassword:
                overrides.mustChangePassword ?? user.mustChangePassword,
            tokenVersion: overrides.tokenVersion ?? user.tokenVersion,
        })
        return `mf_session=${token}`
    }

    return {
        prisma,
        reset: async () => {
            await seedAll()
        },
        seedFromWorkbook: seedAll,
        getUsers: () => seededUsers,
        signCookieForUser,
    }
}

const ROLE_USER_CONFIGS: ReadonlyArray<{
    role: Role
    email: string
    fullName: string
    department: string
}> = [
    { role: Role.SUPER_ADMIN, email: 'admin@motofood.local', fullName: 'System Admin', department: 'IT' },
    { role: Role.EXECUTIVE, email: 'exec@motofood.local', fullName: 'Executive Director', department: 'executive' },
    { role: Role.PLANNER, email: 'planner@motofood.local', fullName: 'Production Planner', department: 'planning' },
    { role: Role.PURCHASE, email: 'purchase@motofood.local', fullName: 'Purchase Officer', department: 'purchase' },
    { role: Role.STORE, email: 'store@motofood.local', fullName: 'Store Keeper', department: 'store' },
    { role: Role.PRODUCTION, email: 'production@motofood.local', fullName: 'Production Lead', department: 'production' },
    { role: Role.QA, email: 'qa@motofood.local', fullName: 'QA Inspector', department: 'qa' },
]

/**
 * Prevents accidental destructive resets against a non-test MySQL database.
 */
export function assertSafeIntegrationResetEnv(
    env: NodeJS.ProcessEnv = process.env,
): void {
    if (env.ALLOW_INTEGRATION_RESET === '1') {
        return
    }
    const dbUrl = (env.DATABASE_URL ?? '').toLowerCase()
    if (dbUrl.includes('test')) {
        return
    }
    throw new Error(
        'Refusing to reset MySQL database under INTEGRATION_MYSQL=1: DATABASE_URL must include "test" or ALLOW_INTEGRATION_RESET=1 must be set',
    )
}

/**
 * Transactionally resets operational, auth, sequence, and master tables and
 * re-seeds the 26-sheet workbook, FG-OIL/CK-MOIST v1 specs, and 7 active role users.
 */
export async function resetAndSeedTargetPrisma(
    client: PrismaClient,
): Promise<Record<Role, SeededUserRecord>> {
    const [workbook, passwordHash] = await Promise.all([
        loadCachedWorkbook(),
        getCachedPasswordHash(),
    ])

    return client.$transaction(
        async (tx) => {
            await tx.passwordResetRequest.deleteMany()
            await tx.auditLog.deleteMany()
            await tx.documentSequence.deleteMany()

            await replayHistoryWorkbookTx(tx, workbook)

            await tx.qaSpec.deleteMany({
                where: {
                    NOT: {
                        OR: [
                            { specCode: 'FG-OIL', specVersion: 1 },
                            { specCode: 'CK-MOIST', specVersion: 1 },
                        ],
                    },
                },
            })

            await tx.user.updateMany({ data: { createdBy: null } })
            await tx.user.deleteMany()

            const usersMap = {} as Record<Role, SeededUserRecord>
            for (const cfg of ROLE_USER_CONFIGS) {
                const created = await tx.user.create({
                    data: {
                        email: cfg.email,
                        passwordHash,
                        fullName: cfg.fullName,
                        role: cfg.role,
                        department: cfg.department,
                        status: UserStatus.ACTIVE,
                        mustChangePassword: false,
                        tokenVersion: 1,
                    },
                })
                usersMap[cfg.role] = created as SeededUserRecord
            }
            return usersMap
        },
        { maxWait: 10_000, timeout: 60_000 },
    )
}

let sharedHarness: InMemoryPrismaHarness | null = null
let realMysqlPrisma: PrismaClient | null = null

function getOrCreateRealPrisma(): PrismaClient {
    if (!realMysqlPrisma) {
        realMysqlPrisma = new PrismaClient()
    }
    return realMysqlPrisma
}

function getOrCreateSharedHarness(): InMemoryPrismaHarness {
    if (!sharedHarness) {
        sharedHarness = createInMemoryPrismaHarness()
    }
    return sharedHarness
}

/**
 * Returns the active integration PrismaClient: real MySQL when
 * `process.env.INTEGRATION_MYSQL === '1'`, otherwise the shared in-memory harness.
 */
export function getSharedIntegrationPrisma(): PrismaClient {
    if (process.env.INTEGRATION_MYSQL === '1') {
        return getOrCreateRealPrisma()
    }
    return getOrCreateSharedHarness().prisma
}

/**
 * Resets and seeds the shared integration harness (or resets & re-seeds MySQL
 * when `process.env.INTEGRATION_MYSQL === '1'`, guarded against non-test DBs).
 */
export async function resetSharedIntegrationHarness(): Promise<{
    prisma: PrismaClient
    users: Record<Role, SeededUserRecord>
    signCookieForUser: InMemoryPrismaHarness['signCookieForUser']
}> {
    if (process.env.INTEGRATION_MYSQL === '1') {
        assertSafeIntegrationResetEnv(process.env)
        const realPrisma = getOrCreateRealPrisma()
        const usersMap = await resetAndSeedTargetPrisma(realPrisma)
        return {
            prisma: realPrisma,
            users: usersMap,
            signCookieForUser: getOrCreateSharedHarness().signCookieForUser,
        }
    }

    const harness = getOrCreateSharedHarness()
    await harness.reset()
    return {
        prisma: harness.prisma,
        users: harness.getUsers(),
        signCookieForUser: harness.signCookieForUser,
    }
}
