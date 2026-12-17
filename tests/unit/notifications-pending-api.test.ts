import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Role } from '@prisma/client'

const { mockPrisma, mockRequireActiveSession } = vi.hoisted(() => ({
    mockPrisma: {
        requisition: { findMany: vi.fn() },
        receiving: { count: vi.fn() },
        finishGood: { findMany: vi.fn() },
        cracklingLot: { findMany: vi.fn() },
        delivery: { count: vi.fn() },
        salesOrder: { count: vi.fn() },
        passwordResetRequest: { count: vi.fn() },
        qaInspection: { findMany: vi.fn() },
    },
    mockRequireActiveSession: vi.fn(),
}))

vi.mock('@/lib/db', () => ({
    prisma: mockPrisma,
}))

vi.mock('@/lib/auth/session', () => ({
    requireActiveSession: mockRequireActiveSession,
}))

import { GET } from '@/app/api/notifications/pending/route'

describe('GET /api/notifications/pending', () => {
    beforeEach(() => {
        vi.clearAllMocks()
        mockRequireActiveSession.mockResolvedValue({
            userId: 1,
            email: 'qa@motofood.local',
            fullName: 'QA Inspector',
            role: Role.QA,
            department: 'QA',
            mustChangePassword: false,
            tokenVersion: 1,
        })
        mockPrisma.requisition.findMany.mockResolvedValue([])
        mockPrisma.receiving.count.mockResolvedValue(0)
        mockPrisma.delivery.count.mockResolvedValue(0)
        mockPrisma.salesOrder.count.mockResolvedValue(0)
        mockPrisma.passwordResetRequest.count.mockResolvedValue(0)
    })

    it('matches FG- prefixed POST_PRODUCTION lotNo and excludes inspected FG and CK lots', async () => {
        mockPrisma.finishGood.findMany.mockResolvedValue([
            { batchNo: 'BT-260610-01' },
        ])
        mockPrisma.cracklingLot.findMany.mockResolvedValue([
            { ckLotNo: 'CK-260610-01' },
        ])
        mockPrisma.qaInspection.findMany.mockResolvedValue([
            { lotNo: 'FG-BT-260610-01', stage: 'POST_PRODUCTION' },
            { lotNo: 'CK-260610-01', stage: 'CRACKLING' },
        ])

        const res = await GET(new Request('http://localhost/api/notifications/pending'))
        const body = await res.json()

        expect(res.status).toBe(200)
        expect(body.ok).toBe(true)
        expect(body.data.totalCount).toBe(0)
        expect(body.data.items).toEqual([])
        expect(mockPrisma.delivery.count).toHaveBeenCalledWith({
            where: { coaCertificates: { none: { status: { not: 'VOID' } } } },
        })
    })

    it('counts only uninspected FG (with FG- prefix check) and uninspected CK lots', async () => {
        mockPrisma.finishGood.findMany.mockResolvedValue([
            { batchNo: 'BT-260610-01' },
            { batchNo: 'BT-260610-02' },
        ])
        mockPrisma.cracklingLot.findMany.mockResolvedValue([
            { ckLotNo: 'CK-260610-01' },
            { ckLotNo: 'CK-260610-02' },
        ])
        mockPrisma.qaInspection.findMany.mockResolvedValue([
            { lotNo: 'FG-BT-260610-01', stage: 'POST_PRODUCTION' },
            { lotNo: 'CK-260610-01', stage: 'CRACKLING' },
        ])

        const res = await GET(new Request('http://localhost/api/notifications/pending'))
        const body = await res.json()

        expect(res.status).toBe(200)
        expect(body.ok).toBe(true)
        expect(body.data.totalCount).toBe(2)
        expect(body.data.items).toEqual([
            {
                id: 'pending-qa',
                label: 'คิวรอตรวจคุณภาพ (QA)',
                count: 2,
                href: '/qa?tab=inspections',
                tone: 'warning',
            },
        ])
    })

    it('excludes partially-issued requisitions once production starts or manual close tag is present', async () => {
        mockPrisma.finishGood.findMany.mockResolvedValue([])
        mockPrisma.cracklingLot.findMany.mockResolvedValue([])
        mockPrisma.qaInspection.findMany.mockResolvedValue([])
        mockPrisma.requisition.findMany.mockResolvedValue([
            // Still pending (unstarted partial issue) -> counted
            {
                kg: 2500,
                note: null,
                issues: [{ kg: 2000 }],
                returns: [],
                batch: { startedAt: null, endedAt: null },
            },
            // Partial issue with batch started -> auto-closed, excluded
            {
                kg: 2500,
                note: null,
                issues: [{ kg: 2460 }],
                returns: [],
                batch: {
                    startedAt: new Date('2026-12-17T06:00:00Z'),
                    endedAt: null,
                },
            },
            // Partial issue manually closed -> excluded
            {
                kg: 2500,
                note: '[CLOSED_PARTIAL] Proceed with 2,460 kg',
                issues: [{ kg: 2460 }],
                returns: [],
                batch: null,
            },
        ])

        const res = await GET(new Request('http://localhost/api/notifications/pending'))
        const body = await res.json()

        expect(res.status).toBe(200)
        expect(body.data.totalCount).toBe(1)
        expect(body.data.items).toEqual([
            {
                id: 'pending-requisitions',
                label: 'ใบเบิก RM รอจ่าย (FIFO)',
                count: 1,
                href: '/store?tab=issues-returns',
                tone: 'warning',
            },
        ])
    })
})
