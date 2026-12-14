import { z } from 'zod'

export const MASTER_STATUSES = ['ACTIVE', 'INACTIVE'] as const

export const SALES_ORDER_STATUSES = [
    'OPEN',
    'PARTIAL',
    'DELIVERED',
    'CLOSED',
    'CANCELLED',
] as const

export const CUSTOMER_CODE_REGEX = /^CUS-\d{3,}$/
export const SUPPLIER_CODE_REGEX = /^TH-[A-Z0-9_-]{2,20}$/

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

function optionalNullableEmail() {
    return z
        .union([z.string(), z.null(), z.undefined()])
        .transform((val) => {
            if (val === undefined) return undefined
            if (val === null) return null
            const trimmed = val.trim()
            return trimmed.length === 0 ? null : trimmed
        })
        .refine(
            (val) =>
                val === undefined ||
                val === null ||
                (val.length <= 191 &&
                    z.string().email().safeParse(val).success),
            { message: 'Invalid email address' },
        )
}

function optionalNullableDate() {
    return z
        .union([z.date(), z.string(), z.null(), z.undefined()])
        .transform((val, ctx) => {
            if (val === undefined) return undefined
            if (val === null) return null
            if (typeof val === 'string' && val.trim() === '') return null
            const d = val instanceof Date ? val : new Date(val)
            if (Number.isNaN(d.getTime())) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    message: 'Invalid date',
                })
                return z.NEVER
            }
            return d
        })
}

export const AuditReasonBodySchema = z
    .object({
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Customers
// ============================================================================

export const ListCustomersQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    status: z.enum(MASTER_STATUSES).optional(),
    search: z.string().trim().optional(),
})

export const CreateCustomerSchema = z
    .object({
        code: z
            .union([z.string(), z.undefined()])
            .transform((val) => {
                if (typeof val !== 'string') return undefined
                const trimmed = val.trim().toUpperCase()
                return trimmed.length === 0 ? undefined : trimmed
            })
            .refine(
                (val) => val === undefined || CUSTOMER_CODE_REGEX.test(val),
                {
                    message: 'Customer code must match CUS-NNN (e.g. CUS-001)',
                },
            ),
        name: z.string().trim().min(1, 'Customer name is required').max(255),
        taxId: optionalNullableString(32),
        contactName: optionalNullableString(191),
        phone: optionalNullableString(64),
        email: optionalNullableEmail(),
        address: optionalNullableString(2000),
        status: z.enum(MASTER_STATUSES).default('ACTIVE'),
    })
    .strict()

export const UpdateCustomerSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(1, 'Customer name is required')
            .max(255)
            .optional(),
        taxId: optionalNullableString(32),
        contactName: optionalNullableString(191),
        phone: optionalNullableString(64),
        email: optionalNullableEmail(),
        address: optionalNullableString(2000),
        status: z.enum(MASTER_STATUSES).optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Suppliers
// ============================================================================

export const ListSuppliersQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    status: z.enum(MASTER_STATUSES).optional(),
    search: z.string().trim().optional(),
})

const AliasesInputSchema = z
    .union([z.array(z.string().trim()), z.string(), z.null(), z.undefined()])
    .optional()

export const CreateSupplierSchema = z
    .object({
        code: z
            .string()
            .trim()
            .transform((val) => val.toUpperCase())
            .refine((val) => SUPPLIER_CODE_REGEX.test(val), {
                message: 'Supplier code must match TH-XXX (e.g. TH-MYC)',
            }),
        name: z.string().trim().min(1, 'Supplier name is required').max(255),
        taxId: optionalNullableString(32),
        contactName: optionalNullableString(191),
        phone: optionalNullableString(64),
        email: optionalNullableEmail(),
        address: optionalNullableString(2000),
        province: optionalNullableString(100),
        buyerName: optionalNullableString(191),
        status: z.enum(MASTER_STATUSES).default('ACTIVE'),
        aliases: AliasesInputSchema,
    })
    .strict()

export const UpdateSupplierSchema = z
    .object({
        name: z
            .string()
            .trim()
            .min(1, 'Supplier name is required')
            .max(255)
            .optional(),
        taxId: optionalNullableString(32),
        contactName: optionalNullableString(191),
        phone: optionalNullableString(64),
        email: optionalNullableEmail(),
        address: optionalNullableString(2000),
        province: optionalNullableString(100),
        buyerName: optionalNullableString(191),
        status: z.enum(MASTER_STATUSES).optional(),
        aliases: AliasesInputSchema,
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()

// ============================================================================
// Sales Orders
// ============================================================================

export const ListSalesOrdersQuerySchema = z.object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(200).default(50),
    status: z.enum(SALES_ORDER_STATUSES).optional(),
    customerCode: z.string().trim().min(1).optional(),
    search: z.string().trim().optional(),
})

export const SalesOrderLineInputSchema = z
    .object({
        productSku: z.string().trim().min(1, 'Product SKU is required').max(32),
        kg: z.coerce.number().positive('Quantity (kg) must be greater than 0'),
        unitPrice: z.coerce.number().min(0, 'Unit price cannot be negative'),
    })
    .strict()

export const CreateSalesOrderSchema = z
    .object({
        customerCode: z
            .string()
            .trim()
            .min(1, 'Customer is required')
            .max(32),
        orderDate: z.coerce.date(),
        targetDeliveryDate: optionalNullableDate(),
        customerPoRef: optionalNullableString(100),
        status: z.enum(SALES_ORDER_STATUSES).default('OPEN'),
        lines: z
            .array(SalesOrderLineInputSchema)
            .min(1, 'At least one order line is required'),
    })
    .strict()

export const UpdateSalesOrderSchema = z
    .object({
        customerCode: z.string().trim().min(1).max(32).optional(),
        orderDate: z.coerce.date().optional(),
        targetDeliveryDate: optionalNullableDate(),
        customerPoRef: optionalNullableString(100),
        status: z.enum(SALES_ORDER_STATUSES).optional(),
        lines: z
            .array(SalesOrderLineInputSchema)
            .min(1, 'At least one order line is required')
            .optional(),
        reason: z.string().trim().min(1, 'Audit reason is required').max(500),
    })
    .strict()
