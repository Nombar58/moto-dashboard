import { describe, it, expect } from 'vitest'
import { AuditAction, QaStage, Role } from '@prisma/client'
import {
    assertSafeIntegrationResetEnv,
    createInMemoryPrismaHarness,
    resetAndSeedTargetPrisma,
} from './helpers/in-memory-prisma'

describe('Integration Helper: MySQL Reset Safety Guard & Full Re-Seed', () => {
    it('blocks destructive reset on non-test DATABASE_URL unless ALLOW_INTEGRATION_RESET=1', () => {
        expect(() =>
            assertSafeIntegrationResetEnv({
                NODE_ENV: 'test',
                DATABASE_URL: 'mysql://user:pass@prod-db:3306/motofood_erp',
            }),
        ).toThrow(/Refusing to reset MySQL database/)

        expect(() =>
            assertSafeIntegrationResetEnv({
                NODE_ENV: 'test',
                DATABASE_URL: 'mysql://user:pass@localhost:3306/motofood_test',
            }),
        ).not.toThrow()

        expect(() =>
            assertSafeIntegrationResetEnv({
                NODE_ENV: 'test',
                DATABASE_URL: 'mysql://user:pass@localhost:3306/motofood_custom',
                ALLOW_INTEGRATION_RESET: '1',
            }),
        ).not.toThrow()
    })

    it('resetAndSeedTargetPrisma clears leaked mutations and restores clean workbook, specs, and 7 active users', async () => {
        const harness = createInMemoryPrismaHarness()
        await harness.reset()
        const client = harness.prisma
        const initialUsers = harness.getUsers()

        // Simulate test mutations that could leak across sequential INTEGRATION_MYSQL=1 tests
        await client.documentSequence.create({
            data: { prefixDate: 'RCV-261214', lastSeq: 9 },
        })
        await client.auditLog.create({
            data: {
                userId: initialUsers.STORE.id,
                action: AuditAction.CREATE,
                entityType: 'Receiving',
                entityId: 'RM-LEAK-01',
            },
        })
        await client.passwordResetRequest.create({
            data: {
                userId: initialUsers.STORE.id,
                requestedEmail: initialUsers.STORE.email,
            },
        })
        await client.user.update({
            where: { id: initialUsers.STORE.id },
            data: {
                tokenVersion: 5,
                mustChangePassword: true,
                createdBy: initialUsers.SUPER_ADMIN.id,
            },
        })
        await client.qaSpec.create({
            data: {
                specCode: 'FG-OIL',
                specVersion: 99,
                stage: QaStage.POST_PRODUCTION,
                maxFfaPct: 0.3,
                maxMcPct: 0.1,
                active: true,
            },
        })
        await client.receiving.create({
            data: {
                lotNo: 'RM-LEAK-01',
                receivingNo: 'RCV-LEAK-001',
                receivedAt: new Date('2026-12-14T01:00:00.000Z'),
                rawMaterialSku: 'BEEF-FAT-PREMIUM',
                grossKg: 500,
                tareKg: 0,
                netKg: 500,
                remainingKg: 500,
                createdBy: initialUsers.STORE.id,
            },
        })

        const reseededUsers = await resetAndSeedTargetPrisma(client)

        expect(await client.receiving.findUnique({ where: { lotNo: 'RM-LEAK-01' } })).toBeNull()
        expect(await client.receiving.count()).toBe(145)
        expect(await client.documentSequence.count()).toBe(0)
        expect(await client.auditLog.count()).toBe(0)
        expect(await client.passwordResetRequest.count()).toBe(0)
        expect(await client.qaSpec.count()).toBe(2)

        for (const role of Object.values(Role)) {
            expect(reseededUsers[role]).toBeDefined()
            expect(reseededUsers[role].tokenVersion).toBe(1)
            expect(reseededUsers[role].mustChangePassword).toBe(false)
            expect(reseededUsers[role].status).toBe('ACTIVE')
        }
    })
})
