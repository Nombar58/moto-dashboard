import { z } from 'zod'

export const PLAN_STATUSES = [
    'DRAFT',
    'CONFIRMED',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED',
] as const

export const PLAN_ITEM_STATUSES = [
    'PLANNED',
    'SHORTAGE',
    'CONVERTED',
    'CANCELLED',
] as const

export const PROCUREMENT_STATUSES = [
    'PLANNED',
    'ORDERED',
    'RECEIVED',
    'CANCELLED',
] as const

export const MrpSimulateSchema = z
    .object({
        targetYieldRate: z.coerce.number().gt(0).lte(1).optional(),
        targetYieldPct: z.coerce.number().gt(0).lte(100).optional(),
        batchSizeRmKg: z.coerce.number().positive().optional(),
        leadTimeDays: z.coerce.number().int().min(0).max(90).optional(),
        productionLeadDays: z.coerce.number().int().min(0).max(90).optional(),
        rawMaterialSku: z.string().trim().min(1).max(32).optional(),
    })
    .strict()

export const PlanItemInputSchema = z
    .object({
        id: z.coerce.number().int().positive().optional(),
        soNumber: z.string().trim().min(1).max(32),
        targetDeliveryDate: z.coerce.date(),
        plannedBatchDate: z.coerce.date(),
        neededOilKg: z.coerce.number().positive(),
        plannedRmKg: z.coerce.number().positive(),
        status: z.enum(PLAN_ITEM_STATUSES).optional(),
    })
    .strict()

export const PlanProcurementInputSchema = z
    .object({
        id: z.coerce.number().int().positive().optional(),
        rawMaterialSku: z.string().trim().min(1).max(32),
        supplierCode: z.string().trim().min(1).max(32).nullable().optional(),
        expectedArrivalDate: z.coerce.date(),
        plannedKg: z.coerce.number().positive(),
        status: z.enum(PROCUREMENT_STATUSES).optional(),
        linkedReceivingNo: z.string().trim().min(1).max(32).nullable().optional(),
    })
    .strict()

export const CreatePlanSchema = z
    .object({
        planDate: z.coerce.date(),
        targetYieldPct: z.coerce.number().gt(0).lte(100).default(69.8),
        status: z.enum(PLAN_STATUSES).default('DRAFT'),
        note: z.string().trim().max(2000).nullable().optional(),
        items: z.array(PlanItemInputSchema).default([]),
        procurementPlans: z.array(PlanProcurementInputSchema).default([]),
    })
    .strict()

export const UpdatePlanSchema = z
    .object({
        planDate: z.coerce.date().optional(),
        targetYieldPct: z.coerce.number().gt(0).lte(100).optional(),
        status: z.enum(PLAN_STATUSES).optional(),
        note: z.string().trim().max(2000).nullable().optional(),
        items: z.array(PlanItemInputSchema).optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const DeletePlanSchema = z
    .object({
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const ListPlansQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    status: z.enum(PLAN_STATUSES).optional(),
    search: z.string().trim().optional(),
})

export const CreateProcurementSchema = z
    .object({
        planNo: z.string().trim().min(1).max(32),
        rawMaterialSku: z.string().trim().min(1).max(32),
        supplierCode: z.string().trim().min(1).max(32).nullable().optional(),
        expectedArrivalDate: z.coerce.date(),
        plannedKg: z.coerce.number().positive(),
        status: z.enum(PROCUREMENT_STATUSES).default('PLANNED'),
        linkedReceivingNo: z.string().trim().min(1).max(32).nullable().optional(),
        receivedAt: z.coerce.date().optional(),
        vehicleNo: z.string().trim().max(64).nullable().optional(),
        grossKg: z.coerce.number().positive().optional(),
        tareKg: z.coerce.number().min(0).optional(),
        unitPrice: z.coerce.number().min(0).optional(),
        receivingNote: z.string().trim().max(2000).nullable().optional(),
    })
    .strict()

export const UpdateProcurementSchema = z
    .object({
        id: z.coerce.number().int().positive(),
        rawMaterialSku: z.string().trim().min(1).max(32).optional(),
        supplierCode: z.string().trim().min(1).max(32).nullable().optional(),
        expectedArrivalDate: z.coerce.date().optional(),
        plannedKg: z.coerce.number().positive().optional(),
        status: z.enum(PROCUREMENT_STATUSES).optional(),
        linkedReceivingNo: z.string().trim().min(1).max(32).nullable().optional(),
        receivedAt: z.coerce.date().optional(),
        vehicleNo: z.string().trim().max(64).nullable().optional(),
        grossKg: z.coerce.number().positive().optional(),
        tareKg: z.coerce.number().min(0).optional(),
        unitPrice: z.coerce.number().min(0).optional(),
        receivingNote: z.string().trim().max(2000).nullable().optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const DeleteProcurementSchema = z
    .object({
        id: z.coerce.number().int().positive(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const ListProcurementQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(100).default(20),
    planNo: z.string().trim().min(1).optional(),
    status: z.enum(PROCUREMENT_STATUSES).optional(),
    rawMaterialSku: z.string().trim().min(1).optional(),
    search: z.string().trim().optional(),
})

export const ConvertBatchSchema = z
    .object({
        batchDate: z.coerce.date().optional(),
        rawMaterialSku: z.string().trim().min(1).max(32).optional(),
        batchType: z.enum(['NORMAL', 'BOMB']).default('NORMAL'),
        tankCode: z.string().trim().min(1).max(32).nullable().optional(),
        note: z.string().trim().max(1000).nullable().optional(),
        reason: z.string().trim().max(500).optional(),
    })
    .strict()
