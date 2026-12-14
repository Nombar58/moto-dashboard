import { z } from 'zod'

function optionalNullableString(maxLen: number) {
    return z
        .union([z.string(), z.null(), z.undefined()])
        .transform((val) => {
            if (val === undefined) return undefined
            if (val === null) return null
            const trimmed = val.trim()
            return trimmed.length === 0 ? null : trimmed
        })
        .refine(
            (val) => val === undefined || val === null || val.length <= maxLen,
            { message: `Must be at most ${maxLen} characters` },
        )
}

export const StoreAuditReasonBodySchema = z
    .object({
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// RM Receivings
// ============================================================================

export const ListReceivingsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    rawMaterialSku: z.string().trim().min(1).optional(),
    onlyRemaining: z
        .union([z.literal('true'), z.literal('1'), z.literal('false'), z.literal('0')])
        .optional()
        .transform((val) => val === 'true' || val === '1'),
    search: z.string().trim().optional(),
})

export const ReceivingSupplierInputSchema = z
    .object({
        supplierCode: z
            .string()
            .trim()
            .min(1, 'Supplier code is required')
            .max(32),
        billedKg: z.coerce
            .number()
            .positive('Supplier billed kg must be greater than 0'),
        unitPrice: z.coerce
            .number()
            .min(0, 'Unit price cannot be negative'),
    })
    .strict()

export const CreateReceivingSchema = z
    .object({
        receivedAt: z.coerce.date(),
        rawMaterialSku: z
            .string()
            .trim()
            .min(1, 'Raw material SKU is required')
            .max(32),
        vehicleNo: optionalNullableString(64),
        grossKg: z.coerce.number().positive('Gross kg must be greater than 0'),
        tareKg: z.coerce
            .number()
            .min(0, 'Tare kg cannot be negative')
            .default(0),
        note: optionalNullableString(2000),
        suppliers: z
            .array(ReceivingSupplierInputSchema)
            .min(1, 'At least one supplier line is required'),
    })
    .strict()

export const UpdateReceivingSchema = z
    .object({
        receivedAt: z.coerce.date().optional(),
        rawMaterialSku: z.string().trim().min(1).max(32).optional(),
        vehicleNo: optionalNullableString(64),
        grossKg: z.coerce
            .number()
            .positive('Gross kg must be greater than 0')
            .optional(),
        tareKg: z.coerce
            .number()
            .min(0, 'Tare kg cannot be negative')
            .optional(),
        note: optionalNullableString(2000),
        suppliers: z
            .array(ReceivingSupplierInputSchema)
            .min(1, 'At least one supplier line is required')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Cold Storage Put-Away
// ============================================================================

export const CreateColdPutAwaySchema = z
    .object({
        at: z.coerce.date(),
        lotNo: z.string().trim().min(1, 'Lot number is required').max(32),
        cabinetCode: z
            .string()
            .trim()
            .min(1, 'Cold cabinet code is required')
            .max(32),
        kg: z.coerce.number().positive('Put-away kg must be greater than 0'),
    })
    .strict()

// ============================================================================
// Requisition Issues & Returns
// ============================================================================

export const CreateRequisitionIssueSchema = z
    .object({
        requisitionNo: z
            .string()
            .trim()
            .min(1, 'Requisition number is required')
            .max(32),
        issuedAt: z.coerce.date(),
        kg: z.coerce.number().positive('Issue kg must be greater than 0'),
        round: z.coerce.number().int().min(1).optional(),
        selectedLotNo: z
            .string()
            .trim()
            .min(1)
            .max(32)
            .optional(),
    })
    .strict()

export const AutoFifoIssueSchema = z
    .object({
        requisitionNo: z
            .string()
            .trim()
            .min(1, 'Requisition number is required')
            .max(32),
        issuedAt: z.coerce.date(),
        kg: z.coerce
            .number()
            .positive('Issue kg must be greater than 0')
            .optional(),
        round: z.coerce.number().int().min(1).optional(),
        selectedLotNo: z
            .string()
            .trim()
            .min(1)
            .max(32)
            .optional(),
    })
    .strict()

export const DeleteRequisitionIssueSchema = z
    .object({
        id: z.coerce.number().int().min(1).optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const CreateRequisitionReturnSchema = z
    .object({
        requisitionNo: z
            .string()
            .trim()
            .min(1, 'Requisition number is required')
            .max(32),
        at: z.coerce.date(),
        lotNo: z.string().trim().min(1, 'Lot number is required').max(32),
        cabinetCode: z
            .string()
            .trim()
            .min(1, 'Cold cabinet code is required')
            .max(32),
        kg: z.coerce.number().positive('Return kg must be greater than 0'),
    })
    .strict()
