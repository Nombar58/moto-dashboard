import { z } from 'zod'

const DateStringSchema = z
    .string()
    .trim()
    .refine(
        (val) => {
            if (!val) return false
            const match = val.match(/^(\d{4})-(\d{2})-(\d{2})/)
            if (match) {
                const year = Number(match[1])
                const month = Number(match[2]) - 1
                const day = Number(match[3])
                const d = new Date(Date.UTC(year, month, day))
                return (
                    !Number.isNaN(d.getTime()) &&
                    d.getUTCFullYear() === year &&
                    d.getUTCMonth() === month &&
                    d.getUTCDate() === day
                )
            }
            return !Number.isNaN(Date.parse(val))
        },
        { message: 'Invalid date format' },
    )

const OptionalNullableDateSchema = DateStringSchema.nullable().optional()

const OptionalNullableShortText = (max: number) =>
    z
        .string()
        .trim()
        .max(max)
        .transform((val) => (val.length > 0 ? val : null))
        .nullable()
        .optional()

export const CalibrationScheduleTypeSchema = z.enum(['DATE', 'TEXT'])

const BaseInstrumentFields = {
    sortOrder: z.number().int().min(1).max(9999).optional(),
    instrumentName: z.string().trim().min(1, 'กรุณาระบุชื่อเครื่องมือวัด').max(160),
    location: z.string().trim().min(1, 'กรุณาระบุตำแหน่งใช้งาน').max(160),
    serialNo: z.string().trim().min(1, 'กรุณาระบุหมายเลขเครื่อง (Serial No.)').max(100),
    frequencyLabel: z.string().trim().min(1, 'กรุณาระบุความถี่สอบเทียบ').max(64),
    frequencyMonths: z.number().int().min(1).max(120).nullable().optional(),
    scheduleType: CalibrationScheduleTypeSchema.default('DATE'),
    lastCalibratedAt: OptionalNullableDateSchema,
    nextDueAt: OptionalNullableDateSchema,
    lastCalibratedText: OptionalNullableShortText(120),
    nextDueText: OptionalNullableShortText(120),
    note: OptionalNullableShortText(1000),
    active: z.boolean().default(true),
}

export const CreateCalibrationInstrumentSchema = z
    .object(BaseInstrumentFields)
    .superRefine((data, ctx) => {
        if (
            data.scheduleType === 'DATE' &&
            data.lastCalibratedAt &&
            data.nextDueAt
        ) {
            const last = Date.parse(data.lastCalibratedAt)
            const next = Date.parse(data.nextDueAt)
            if (next < last) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['nextDueAt'],
                    message:
                        'วันที่ครบกำหนดครั้งถัดไปต้องไม่ก่อนวันที่สอบเทียบล่าสุด',
                })
            }
        }
    })

export const UpdateCalibrationInstrumentSchema = z
    .object({
        sortOrder: BaseInstrumentFields.sortOrder,
        instrumentName: BaseInstrumentFields.instrumentName.optional(),
        location: BaseInstrumentFields.location.optional(),
        serialNo: BaseInstrumentFields.serialNo.optional(),
        frequencyLabel: BaseInstrumentFields.frequencyLabel.optional(),
        frequencyMonths: BaseInstrumentFields.frequencyMonths,
        scheduleType: CalibrationScheduleTypeSchema.optional(),
        lastCalibratedAt: OptionalNullableDateSchema,
        nextDueAt: OptionalNullableDateSchema,
        lastCalibratedText: OptionalNullableShortText(120),
        nextDueText: OptionalNullableShortText(120),
        note: OptionalNullableShortText(1000),
        active: z.boolean().optional(),
        reason: z.string().trim().max(500).optional(),
    })
    .superRefine((data, ctx) => {
        if (
            (data.scheduleType ?? 'DATE') === 'DATE' &&
            data.lastCalibratedAt &&
            data.nextDueAt
        ) {
            const last = Date.parse(data.lastCalibratedAt)
            const next = Date.parse(data.nextDueAt)
            if (next < last) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['nextDueAt'],
                    message:
                        'วันที่ครบกำหนดครั้งถัดไปต้องไม่ก่อนวันที่สอบเทียบล่าสุด',
                })
            }
        }
    })

export const CalibrationAuditReasonSchema = z.object({
    reason: z.string().trim().max(500).optional(),
})

export const CreateCalibrationLogSchema = z
    .object({
        calibratedAt: DateStringSchema,
        nextDueAt: OptionalNullableDateSchema,
        result: z.enum(['PASS', 'FAIL']).default('PASS'),
        certificateNo: OptionalNullableShortText(100),
        calibratedBy: OptionalNullableShortText(160),
        note: OptionalNullableShortText(1000),
        updateInstrumentSchedule: z.boolean().default(true),
    })
    .superRefine((data, ctx) => {
        if (data.nextDueAt) {
            const calibrated = Date.parse(data.calibratedAt)
            const nextDue = Date.parse(data.nextDueAt)
            if (nextDue < calibrated) {
                ctx.addIssue({
                    code: z.ZodIssueCode.custom,
                    path: ['nextDueAt'],
                    message:
                        'วันที่ครบกำหนดครั้งถัดไปต้องไม่ก่อนวันที่สอบเทียบ',
                })
            }
        }
    })
