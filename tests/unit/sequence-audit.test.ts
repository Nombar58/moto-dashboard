import { describe, it, expect, vi } from 'vitest'
import { AuditAction, Prisma } from '@prisma/client'
import type { DbTx } from '@/lib/db'
import { nextDocumentNo } from '@/lib/domain/sequence'
import { writeAuditLog } from '@/lib/domain/audit'

function createMockSequenceTx(initial: Record<string, number> = {}) {
    const store = new Map<string, number>(Object.entries(initial))
    const queries: string[] = []

    const $executeRaw = vi.fn(
        async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const sql = strings.join('?')
            queries.push(sql)
            if (sql.includes('INSERT') && sql.includes('document_sequences')) {
                const prefixDate = String(values[0])
                if (!store.has(prefixDate)) {
                    store.set(prefixDate, 0)
                }
                return 1
            }
            return 0
        },
    )

    const $queryRaw = vi.fn(
        async (strings: TemplateStringsArray, ...values: unknown[]) => {
            const sql = strings.join('?').replace(/\s+/g, ' ').trim()
            queries.push(sql)
            if (sql.includes('SELECT last_seq FROM document_sequences')) {
                const prefixDate = String(values[0])
                if (!store.has(prefixDate)) {
                    return []
                }
                return [{ last_seq: store.get(prefixDate)! }]
            }
            return []
        },
    )

    const update = vi.fn(
        async ({
            where,
            data,
        }: {
            where: { prefixDate: string }
            data: { lastSeq: number }
        }) => {
            store.set(where.prefixDate, data.lastSeq)
            return { prefixDate: where.prefixDate, lastSeq: data.lastSeq }
        },
    )

    const tx = {
        $executeRaw,
        $queryRaw,
        documentSequence: { update },
    } as unknown as DbTx

    return { tx, store, queries, $executeRaw, $queryRaw, update }
}

describe('nextDocumentNo', () => {
    it('formats YYMMDD in Asia/Bangkok timezone even when UTC date differs and pads to requested length', async () => {
        const { tx, queries } = createMockSequenceTx()
        // 2026-12-12T18:00:00Z === 2026-12-13T01:00:00+07:00 in Asia/Bangkok
        const utcDec12Evening = new Date('2026-12-12T18:00:00.000Z')

        const docNo = await nextDocumentNo(tx, 'RCV', utcDec12Evening, 3)

        expect(docNo).toBe('RCV-261213-001')
        expect(queries.some((q) => q.includes('FOR UPDATE'))).toBe(true)
    })

    it('uses default padLength = 2 and stays on Bangkok Dec 12 before 17:00 UTC', async () => {
        const { tx } = createMockSequenceTx()

        const dec13Bangkok = new Date('2026-12-12T18:00:00.000Z')
        const dec12Bangkok = new Date('2026-12-12T16:59:59.000Z')

        expect(await nextDocumentNo(tx, 'SO', dec13Bangkok)).toBe(
            'SO-261213-01',
        )
        expect(await nextDocumentNo(tx, 'PLAN', dec12Bangkok)).toBe(
            'PLAN-261212-01',
        )
    })

    it('increments sequentially per prefix-date and does not truncate numbers exceeding padLength', async () => {
        const { tx, store } = createMockSequenceTx({
            'SO-261213': 99,
        })
        const bangkokDate = new Date('2026-12-13T03:00:00.000Z')

        expect(await nextDocumentNo(tx, 'RCV', bangkokDate, 3)).toBe(
            'RCV-261213-001',
        )
        expect(await nextDocumentNo(tx, 'RCV', bangkokDate, 3)).toBe(
            'RCV-261213-002',
        )
        expect(await nextDocumentNo(tx, 'RCV', bangkokDate, 3)).toBe(
            'RCV-261213-003',
        )
        expect(await nextDocumentNo(tx, 'SO', bangkokDate)).toBe(
            'SO-261213-100',
        )

        expect(store.get('RCV-261213')).toBe(3)
        expect(store.get('SO-261213')).toBe(100)
    })

    it('throws on an invalid date', async () => {
        const { tx } = createMockSequenceTx()
        await expect(
            nextDocumentNo(tx, 'RCV', new Date('invalid')),
        ).rejects.toThrow()
    })
})

describe('writeAuditLog', () => {
    it('creates an audit log record and safely serializes Decimal, BigInt, Date, and nested values', async () => {
        const create = vi.fn().mockResolvedValue({ id: 1 })
        const tx = {
            auditLog: { create },
        } as unknown as DbTx

        const receivedAt = new Date('2026-12-13T01:30:00.000Z')

        await writeAuditLog(tx, {
            userId: 7,
            action: AuditAction.UPDATE,
            entityType: 'Receiving',
            entityId: 'RCV-261213-001',
            before: {
                lotNo: 'RCV-261213-001',
                netKg: new Prisma.Decimal('120.500'),
                receivedAt,
                externalRowId: BigInt('9007199254740995'),
                note: null,
                omitted: undefined,
                items: [
                    {
                        billedKg: new Prisma.Decimal('60.250'),
                    },
                ],
            },
            after: {
                lotNo: 'RCV-261213-001',
                netKg: new Prisma.Decimal('125.750'),
                receivedAt,
                externalRowId: BigInt('9007199254740996'),
            },
            reason: 'Scale calibration correction',
            ipAddress: '192.168.1.10',
        })

        expect(create).toHaveBeenCalledTimes(1)
        const callArg = create.mock.calls[0][0]
        expect(callArg).toEqual({
            data: {
                userId: 7,
                action: AuditAction.UPDATE,
                entityType: 'Receiving',
                entityId: 'RCV-261213-001',
                beforeJson: {
                    lotNo: 'RCV-261213-001',
                    netKg: '120.5',
                    receivedAt: '2026-12-13T01:30:00.000Z',
                    externalRowId: '9007199254740995',
                    note: null,
                    items: [{ billedKg: '60.25' }],
                },
                afterJson: {
                    lotNo: 'RCV-261213-001',
                    netKg: '125.75',
                    receivedAt: '2026-12-13T01:30:00.000Z',
                    externalRowId: '9007199254740996',
                },
                reason: 'Scale calibration correction',
                ipAddress: '192.168.1.10',
            },
        })
        expect(() => JSON.stringify(callArg.data)).not.toThrow()
    })

    it('handles omitted and explicit null before/after payloads', async () => {
        const create = vi.fn().mockResolvedValue({ id: 2 })
        const tx = {
            auditLog: { create },
        } as unknown as DbTx

        await writeAuditLog(tx, {
            userId: 1,
            action: AuditAction.CREATE,
            entityType: 'SalesOrder',
            entityId: 'SO-261213-01',
            before: null,
            after: { status: 'OPEN' },
        })

        expect(create).toHaveBeenCalledWith({
            data: {
                userId: 1,
                action: AuditAction.CREATE,
                entityType: 'SalesOrder',
                entityId: 'SO-261213-01',
                beforeJson: Prisma.DbNull,
                afterJson: { status: 'OPEN' },
                reason: undefined,
                ipAddress: undefined,
            },
        })
    })

    it('preserves shared acyclic object references while guarding true circular references', async () => {
        const create = vi.fn().mockResolvedValue({ id: 3 })
        const tx = {
            auditLog: { create },
        } as unknown as DbTx

        const sharedAddress = {
            province: 'Bangkok',
            weightKg: new Prisma.Decimal('10.5'),
        }
        const circularNode: Record<string, unknown> = { name: 'root' }
        circularNode.self = circularNode

        await writeAuditLog(tx, {
            userId: 2,
            action: AuditAction.UPDATE,
            entityType: 'Customer',
            entityId: 'CUST-01',
            before: {
                billingAddress: sharedAddress,
                shippingAddress: sharedAddress,
                items: [sharedAddress, sharedAddress],
            },
            after: circularNode,
        })

        expect(create).toHaveBeenCalledTimes(1)
        const data = create.mock.calls[0][0].data
        expect(data.beforeJson).toEqual({
            billingAddress: { province: 'Bangkok', weightKg: '10.5' },
            shippingAddress: { province: 'Bangkok', weightKg: '10.5' },
            items: [
                { province: 'Bangkok', weightKg: '10.5' },
                { province: 'Bangkok', weightKg: '10.5' },
            ],
        })
        expect(data.afterJson).toEqual({
            name: 'root',
            self: '[Circular]',
        })
    })
})
