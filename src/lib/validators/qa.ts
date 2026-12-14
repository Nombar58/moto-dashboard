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
            return Number(val)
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

export const QaStageSchema = z.enum([
    'POST_PRODUCTION',
    'POST_CONSOLIDATION',
    'CRACKLING',
])

export const QaResultSchema = z.enum(['PASS', 'FAIL'])

export const CoaStatusSchema = z.enum(['ISSUED', 'DRAFT', 'VOID'])

export const QaAuditReasonBodySchema = z
    .object({
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const ListQaInspectionsQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    stage: QaStageSchema.optional(),
    result: QaResultSchema.optional(),
    lotNo: z.string().trim().optional(),
    search: z.string().trim().optional(),
})

export const CreateQaInspectionSchema = z
    .object({
        lotNo: z.string().trim().min(1, 'Lot number is required').max(32),
        stage: QaStageSchema,
        inspectedAt: z.coerce.date(),
        specCode: optionalNullableString(32),
        specVersion: z.coerce.number().int().positive().optional(),
        ffaPct: optionalNullableNumber(0, 100),
        mcPct: optionalNullableNumber(0, 100),
        moisturePct: optionalNullableNumber(0, 100),
        retestOfId: z
            .union([z.coerce.number().int().positive(), z.null(), z.undefined()])
            .transform((val) => (val === undefined ? undefined : val)),
    })
    .strict()
    .superRefine((data, ctx) => {
        if (data.stage === 'CRACKLING') {
            if (data.moisturePct === undefined || data.moisturePct === null) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['moisturePct'],
                    message: 'Moisture % is required for CRACKLING inspection',
                })
            }
        } else {
            if (data.ffaPct === undefined || data.ffaPct === null) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['ffaPct'],
                    message: '%FFA is required for oil inspection',
                })
            }
            if (data.mcPct === undefined || data.mcPct === null) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['mcPct'],
                    message: '%M&I is required for oil inspection',
                })
            }
        }
    })

export const UpdateQaInspectionSchema = z
    .object({
        inspectedAt: z.coerce.date().optional(),
        specCode: optionalNullableString(32),
        specVersion: z.coerce.number().int().positive().optional(),
        ffaPct: optionalNullableNumber(0, 100),
        mcPct: optionalNullableNumber(0, 100),
        moisturePct: optionalNullableNumber(0, 100),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const CreateQaSpecSchema = z
    .object({
        specCode: z.string().trim().min(1, 'Spec code is required').max(32),
        specVersion: z.coerce.number().int().positive().optional(),
        stage: QaStageSchema,
        maxFfaPct: optionalNullableNumber(0, 100),
        maxMcPct: optionalNullableNumber(0, 100),
        maxMoisturePct: optionalNullableNumber(0, 100),
        active: z.boolean().default(true),
        reason: optionalNullableString(500),
    })
    .strict()
    .superRefine((data, ctx) => {
        if (data.specCode === 'FG-OIL' && data.stage === 'CRACKLING') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['stage'],
                message:
                    'FG-OIL spec requires stage POST_PRODUCTION or POST_CONSOLIDATION',
            })
        }
        if (data.specCode === 'CK-MOIST' && data.stage !== 'CRACKLING') {
            ctx.addIssue({
                code: z.ZodIssueCode.custom,
                path: ['stage'],
                message: 'CK-MOIST spec requires stage CRACKLING',
            })
        }

        if (data.stage === 'CRACKLING') {
            if (
                data.maxMoisturePct === undefined ||
                data.maxMoisturePct === null
            ) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['maxMoisturePct'],
                    message: 'maxMoisturePct is required for CRACKLING spec',
                })
            }
        } else {
            if (data.maxFfaPct === undefined || data.maxFfaPct === null) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['maxFfaPct'],
                    message: 'maxFfaPct is required for oil spec',
                })
            }
            if (data.maxMcPct === undefined || data.maxMcPct === null) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['maxMcPct'],
                    message: 'maxMcPct is required for oil spec',
                })
            }
        }
    })

export const UpdateQaSpecSchema = z
    .object({
        id: z.coerce.number().int().positive(),
        maxFfaPct: optionalNullableNumber(0, 100),
        maxMcPct: optionalNullableNumber(0, 100),
        maxMoisturePct: optionalNullableNumber(0, 100),
        active: z.boolean().optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

export const ListCoaQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    status: CoaStatusSchema.optional(),
    search: z.string().trim().optional(),
})

export const CreateCoaSchema = z
    .object({
        issuedAt: z.coerce.date().optional(),
        deliveryNo: optionalNullableString(32),
        clLotNo: optionalNullableString(32),
        packageNo: optionalNullableString(48),
        ckLotNo: optionalNullableString(32),
        customerCode: optionalNullableString(32),
        productSku: optionalNullableString(32),
        ffaPct: optionalNullableNumber(0, 100),
        mcPct: optionalNullableNumber(0, 100),
        moisturePct: optionalNullableNumber(0, 100),
        specCode: optionalNullableString(32),
        specVersion: z.coerce.number().int().positive().optional(),
        status: CoaStatusSchema.default('ISSUED'),
        reason: optionalNullableString(500),
    })
    .strict()
    .refine(
        (data) =>
            Boolean(data.deliveryNo) ||
            Boolean(data.clLotNo) ||
            Boolean(data.packageNo) ||
            Boolean(data.ckLotNo),
        {
            message:
                'Specify at least one reference: deliveryNo, clLotNo, packageNo, or ckLotNo',
            path: ['deliveryNo'],
        },
    )

export const UpdateCoaSchema = z
    .object({
        customerCode: optionalNullableString(32),
        productSku: optionalNullableString(32),
        ffaPct: optionalNullableNumber(0, 100),
        mcPct: optionalNullableNumber(0, 100),
        moisturePct: optionalNullableNumber(0, 100),
        status: CoaStatusSchema.optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()
