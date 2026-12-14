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

function optionalNullableNumber(min: number, max?: number) {
    return z
        .union([z.number(), z.string(), z.null(), z.undefined()])
        .transform((val) => {
            if (val === undefined) return undefined
            if (val === null || val === '') return null
            const num = Number(val)
            return num
        })
        .refine(
            (val) =>
                val === undefined ||
                val === null ||
                (Number.isFinite(val) &&
                    val >= min &&
                    (max === undefined || val <= max)),
            {
                message:
                    max === undefined
                        ? `Must be a number >= ${min}`
                        : `Must be between ${min} and ${max}`,
            },
        )
}

export const ProductionAuditReasonBodySchema = z
    .object({
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Batches & Auto Requisition
// ============================================================================

export const BatchTypeSchema = z.enum(['NORMAL', 'BOMB'])
export const BatchOilSourceSchema = z.enum([
    'HISTORICAL',
    'UNFILTERED_BATCH',
    'LOT',
    'PURCHASED_OIL',
    'UNKNOWN',
])

export const ListBatchesQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    batchType: BatchTypeSchema.optional(),
    isBackdated: z
        .union([
            z.literal('true'),
            z.literal('1'),
            z.literal('false'),
            z.literal('0'),
        ])
        .optional()
        .transform((val) =>
            val === undefined ? undefined : val === 'true' || val === '1',
        ),
    search: z.string().trim().optional(),
})

export const AutoRequisitionInputSchema = z
    .object({
        rawMaterialSku: z
            .string()
            .trim()
            .min(1, 'Raw material SKU is required')
            .max(32),
        kg: z.coerce
            .number()
            .positive('Requisition kg must be greater than 0'),
        requestedAt: z.coerce.date().optional(),
        neededAt: z.coerce.date().optional(),
        note: optionalNullableString(2000),
    })
    .strict()

export const CreateBatchSchema = z
    .object({
        batchDate: z.coerce.date(),
        batchType: BatchTypeSchema.default('NORMAL'),
        hotOilTempC: optionalNullableNumber(0, 400),
        renderingTempC: optionalNullableNumber(0, 400),
        source: BatchOilSourceSchema.default('UNKNOWN'),
        ref: optionalNullableString(191),
        tankCode: optionalNullableString(32),
        initialOilKg: z.coerce
            .number()
            .min(0, 'Initial oil kg cannot be negative')
            .default(0),
        startedAt: z.coerce.date().nullable().optional(),
        endedAt: z.coerce.date().nullable().optional(),
        note: optionalNullableString(2000),
        requisitionNo: z.string().trim().min(1).max(32).optional(),
        autoRequisition: AutoRequisitionInputSchema.optional(),
    })
    .strict()
    .refine(
        (data) => Boolean(data.requisitionNo) !== Boolean(data.autoRequisition),
        {
            message:
                'Specify either an existing requisitionNo or autoRequisition details (not both)',
            path: ['requisitionNo'],
        },
    )

export const UpdateBatchSchema = z
    .object({
        batchDate: z.coerce.date().optional(),
        batchType: BatchTypeSchema.optional(),
        hotOilTempC: optionalNullableNumber(0, 400),
        renderingTempC: optionalNullableNumber(0, 400),
        source: BatchOilSourceSchema.optional(),
        ref: optionalNullableString(191),
        tankCode: optionalNullableString(32),
        initialOilKg: z.coerce
            .number()
            .min(0, 'Initial oil kg cannot be negative')
            .optional(),
        startedAt: z.coerce.date().nullable().optional(),
        endedAt: z.coerce.date().nullable().optional(),
        note: optionalNullableString(2000),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Backdated Paper Entry
// ============================================================================

export const BackdatedRecordingSchema = z
    .object({
        batchNo: z.string().trim().min(1, 'Batch number is required').max(32),
        startedAt: z.coerce.date(),
        endedAt: z.coerce.date(),
        filteredAt: z.coerce.date(),
        oilKg: z.coerce.number().min(0, 'Oil kg cannot be negative'),
        cracklingKg: z.coerce
            .number()
            .min(0, 'Crackling kg cannot be negative'),
        hotOilTempC: optionalNullableNumber(0, 400),
        renderingTempC: optionalNullableNumber(0, 400),
        note: optionalNullableString(2000),
        tankPutAway: z
            .object({
                tankCode: z
                    .string()
                    .trim()
                    .min(1, 'Tank code is required')
                    .max(32),
                at: z.coerce.date().optional(),
                kg: z.coerce
                    .number()
                    .positive('Tank put-away kg must be greater than 0')
                    .optional(),
            })
            .strict()
            .optional(),
        crackling: z
            .object({
                ckLotNo: z.string().trim().min(1).max(32).optional(),
                collectedAt: z.coerce.date().optional(),
                productSku: z.string().trim().min(1).max(32).optional(),
                kg: z.coerce
                    .number()
                    .positive('Crackling lot kg must be greater than 0')
                    .optional(),
            })
            .strict()
            .optional(),
        reason: z.string().trim().min(1).max(500).optional(),
    })
    .strict()

// ============================================================================
// Finish Goods
// ============================================================================

export const ListFinishGoodsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    batchNo: z.string().trim().min(1).optional(),
    search: z.string().trim().optional(),
})

export const CreateFinishGoodSchema = z
    .object({
        batchNo: z.string().trim().min(1, 'Batch number is required').max(32),
        startedAt: z.coerce.date(),
        endedAt: z.coerce.date(),
        oilKg: z.coerce.number().min(0, 'Oil kg cannot be negative'),
        cracklingKg: z.coerce
            .number()
            .min(0, 'Crackling kg cannot be negative'),
    })
    .strict()

export const UpdateFinishGoodSchema = z
    .object({
        batchNo: z.string().trim().min(1, 'Batch number is required').max(32),
        startedAt: z.coerce.date().optional(),
        endedAt: z.coerce.date().optional(),
        oilKg: z.coerce.number().min(0, 'Oil kg cannot be negative').optional(),
        cracklingKg: z.coerce
            .number()
            .min(0, 'Crackling kg cannot be negative')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const DeleteFinishGoodSchema = z
    .object({
        batchNo: z.string().trim().min(1).max(32).optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Crackling Lots (CK-YYMMDD-NN)
// ============================================================================

export const ListCracklingLotsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    productSku: z.string().trim().min(1).optional(),
    onlyRemaining: z
        .union([
            z.literal('true'),
            z.literal('1'),
            z.literal('false'),
            z.literal('0'),
        ])
        .optional()
        .transform((val) => val === 'true' || val === '1'),
    search: z.string().trim().optional(),
})

export const CracklingSourceInputSchema = z
    .object({
        batchNo: z.string().trim().min(1, 'Batch number is required').max(32),
        kg: z.coerce.number().positive('Source kg must be greater than 0'),
    })
    .strict()

export const CreateCracklingLotSchema = z
    .object({
        collectedAt: z.coerce.date(),
        productSku: z
            .string()
            .trim()
            .min(1, 'Product SKU is required')
            .max(32),
        sources: z
            .array(CracklingSourceInputSchema)
            .min(1, 'At least one source batch is required'),
    })
    .strict()

export const UpdateCracklingLotSchema = z
    .object({
        ckLotNo: z
            .string()
            .trim()
            .min(1, 'Crackling lot number is required')
            .max(32),
        collectedAt: z.coerce.date().optional(),
        productSku: z.string().trim().min(1).max(32).optional(),
        sources: z
            .array(CracklingSourceInputSchema)
            .min(1, 'At least one source batch is required')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const DeleteCracklingLotSchema = z
    .object({
        ckLotNo: z.string().trim().min(1).max(32).optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Consolidations (CL-YYMMDD-NN)
// ============================================================================

export const ListConsolidationsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    destTankCode: z.string().trim().min(1).optional(),
    onlyRemaining: z
        .union([
            z.literal('true'),
            z.literal('1'),
            z.literal('false'),
            z.literal('0'),
        ])
        .optional()
        .transform((val) => val === 'true' || val === '1'),
    search: z.string().trim().optional(),
})

export const ConsolidationSourceInputSchema = z
    .object({
        lotNo: z.string().trim().min(1, 'Source FG lotNo is required').max(32),
        kg: z.coerce
            .number()
            .positive('Source kg must be greater than 0')
            .optional(),
    })
    .strict()

export const CreateConsolidationSchema = z
    .object({
        consolidatedAt: z.coerce.date(),
        destTankCode: z
            .string()
            .trim()
            .min(1, 'Destination tank code is required')
            .max(32),
        outputKg: z.coerce
            .number()
            .positive('Output kg must be greater than 0'),
        sources: z
            .array(ConsolidationSourceInputSchema)
            .min(1, 'At least one source TankPutAway lot is required'),
    })
    .strict()

export const UpdateConsolidationSchema = z
    .object({
        consolidatedAt: z.coerce.date().optional(),
        destTankCode: z.string().trim().min(1).max(32).optional(),
        outputKg: z.coerce
            .number()
            .positive('Output kg must be greater than 0')
            .optional(),
        sources: z
            .array(ConsolidationSourceInputSchema)
            .min(1, 'At least one source TankPutAway lot is required')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()
