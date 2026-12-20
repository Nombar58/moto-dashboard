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

export const CloseRequisitionSchema = z
    .object({
        action: z.literal('close'),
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
        zoneCode: optionalNullableString(16),
        kg: z.coerce.number().positive('Put-away kg must be greater than 0'),
    })
    .strict()

export const UpdateColdPutAwayZoneSchema = z
    .object({
        id: z.coerce.number().int().min(1),
        cabinetCode: z.string().trim().min(1).max(32).optional(),
        zoneCode: optionalNullableString(16),
        reason: z.string().trim().min(1).max(500).optional(),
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
        zoneCode: optionalNullableString(16),
        kg: z.coerce.number().positive('Return kg must be greater than 0'),
    })
    .strict()

// ============================================================================
// FG Tank Put-Away
// ============================================================================

export const CreateTankPutAwaySchema = z
    .object({
        lotNo: z
            .string()
            .trim()
            .min(1, 'FG lot number is required')
            .max(32),
        at: z.coerce.date(),
        tankCode: z
            .string()
            .trim()
            .min(1, 'Tank code is required')
            .max(32),
        kg: z.coerce.number().positive('Put-away kg must be greater than 0'),
    })
    .strict()

export const UpdateTankPutAwaySchema = z
    .object({
        lotNo: z
            .string()
            .trim()
            .min(1, 'FG lot number is required')
            .max(32),
        at: z.coerce.date().optional(),
        tankCode: z.string().trim().min(1).max(32).optional(),
        kg: z.coerce
            .number()
            .positive('Put-away kg must be greater than 0')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const DeleteTankPutAwaySchema = z
    .object({
        lotNo: z.string().trim().min(1).max(32).optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Oil Packaging (Strict Oil FIFO)
// ============================================================================

export const PACKAGING_TYPE_CODES = ['DRUM', 'IBC', 'TANK_CAR'] as const

export const CreatePackagingSchema = z
    .object({
        packagedAt: z.coerce.date(),
        clLotNo: z.string().trim().min(1).max(32).optional(),
        packagingTypeCode: z.enum(PACKAGING_TYPE_CODES),
        containerNo: optionalNullableString(64),
        grossKg: z.coerce.number().positive('Gross kg must be greater than 0'),
        tareKg: z.coerce
            .number()
            .min(0, 'Tare kg cannot be negative')
            .default(0),
    })
    .strict()

export const UpdatePackagingSchema = z
    .object({
        packageNo: z
            .string()
            .trim()
            .min(1, 'Package number is required')
            .max(48),
        packagedAt: z.coerce.date().optional(),
        clLotNo: z.string().trim().min(1).max(32).optional(),
        packagingTypeCode: z.enum(PACKAGING_TYPE_CODES).optional(),
        containerNo: optionalNullableString(64),
        grossKg: z.coerce
            .number()
            .positive('Gross kg must be greater than 0')
            .optional(),
        tareKg: z.coerce
            .number()
            .min(0, 'Tare kg cannot be negative')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const DeletePackagingSchema = z
    .object({
        packageNo: z.string().trim().min(1).max(48).optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Deliveries & Delivery Note (DN)
// ============================================================================

export const ListDeliveriesQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    customerCode: z.string().trim().min(1).optional(),
    soNumber: z.string().trim().min(1).optional(),
    search: z.string().trim().optional(),
})

export const DeliveryItemInputSchema = z
    .object({
        packageNo: optionalNullableString(48),
        ckLotNo: optionalNullableString(32),
        kg: z
            .union([
                z.coerce
                    .number()
                    .positive('Delivery item kg must be greater than 0'),
                z.null(),
                z.undefined(),
            ])
            .optional(),
    })
    .strict()

export const CreateDeliverySchema = z
    .object({
        soNumber: optionalNullableString(32),
        customerCode: z
            .string()
            .trim()
            .min(1, 'Customer code is required')
            .max(32),
        deliveryDate: z.coerce.date(),
        dispatchedAt: z
            .union([z.coerce.date(), z.null(), z.undefined()])
            .optional(),
        vehicleNo: optionalNullableString(64),
        items: z
            .array(DeliveryItemInputSchema)
            .min(1, 'At least one delivery item is required'),
    })
    .strict()

export const UpdateDeliverySchema = z
    .object({
        soNumber: optionalNullableString(32),
        customerCode: z.string().trim().min(1).max(32).optional(),
        deliveryDate: z.coerce.date().optional(),
        dispatchedAt: z
            .union([z.coerce.date(), z.null(), z.undefined()])
            .optional(),
        vehicleNo: optionalNullableString(64),
        items: z
            .array(DeliveryItemInputSchema)
            .min(1, 'At least one delivery item is required')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Tanks (Master CRUD)
// ============================================================================

export const CreateTankSchema = z
    .object({
        code: z
            .string()
            .trim()
            .min(1, 'Tank code is required')
            .max(32)
            .regex(
                /^[A-Za-z0-9_-]+$/,
                'Tank code must use letters, numbers, - or _ only',
            )
            .transform((val) => val.toUpperCase()),
        name: z.string().trim().min(1, 'Tank name is required').max(191),
        capacityKg: z.coerce
            .number()
            .positive('Tank capacity must be greater than 0'),
        active: z.boolean().optional().default(true),
    })
    .strict()

export const UpdateTankSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(1, 'Tank name is required')
            .max(191)
            .optional(),
        capacityKg: z.coerce
            .number()
            .positive('Tank capacity must be greater than 0')
            .optional(),
        active: z.boolean().optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()
