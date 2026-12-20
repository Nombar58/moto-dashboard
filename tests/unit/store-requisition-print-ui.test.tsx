import '@testing-library/jest-dom/vitest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import {
    RequisitionSlipPrintModal,
    type PrintableRequisitionRow,
} from '@/app/(protected)/store/_components/RequisitionSlipPrintModal'

afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
})

const SAMPLE_REQUISITION: PrintableRequisitionRow = {
    requisitionNo: 'RQ-261217-01',
    requestedAt: '2026-12-17T05:31:00.000Z',
    neededAt: '2026-12-17T00:00:00.000Z',
    rawMaterialSku: 'BEEF-FAT',
    kg: 2500,
    note: 'เร่งผลิตกะเช้า\n[CLOSED_PARTIAL] เริ่มผลิตด้วยยอด 2,460 kg',
    rawMaterial: {
        sku: 'BEEF-FAT',
        name: 'ไขมันวัว',
    },
    batch: {
        batchNo: 'BT-261217-01',
        startedAt: '2026-12-17T06:00:00.000Z',
        endedAt: null,
    },
    requestedKg: 2500,
    issuedKg: 2480,
    returnedKg: 20,
    netIssuedKg: 2460,
    shortfallKg: 40,
    pendingKg: 0,
    status: 'CLOSED_PARTIAL',
    isClosed: true,
    isClosedPartial: true,
    isProductionStarted: true,
    issues: [
        {
            id: 1,
            requisitionNo: 'RQ-261217-01',
            round: 1,
            issuedAt: '2026-12-17T05:45:00.000Z',
            lotNo: 'RM-261208-05',
            cabinetCode: 'CS-002',
            zoneCode: 'Z1',
            kg: 2480,
            receiving: {
                lotNo: 'RM-261208-05',
                receivingNo: 'RCV-261208-005',
                receivedAt: '2026-12-08T03:00:00.000Z',
            },
            cabinet: {
                code: 'CS-002',
                name: 'Cold Storage 2',
                room: 'Cold Storage',
            },
        },
    ],
    returns: [
        {
            id: 10,
            requisitionNo: 'RQ-261217-01',
            at: '2026-12-17T07:00:00.000Z',
            lotNo: 'RM-261208-05',
            cabinetCode: 'CS-002',
            kg: 20,
            cabinet: {
                code: 'CS-002',
                name: 'Cold Storage 2',
                room: 'Cold Storage',
            },
        },
    ],
}

describe('RequisitionSlipPrintModal', () => {
    it('renders formal MOTO letterhead, FIFO issues, returns, closed-partial status, signatures, and triggers window.print()', () => {
        const printSpy = vi
            .spyOn(window, 'print')
            .mockImplementation(() => undefined)
        const onClose = vi.fn()

        render(
            <RequisitionSlipPrintModal
                requisitions={[SAMPLE_REQUISITION]}
                initialRequisitionNo="RQ-261217-01"
                onClose={onClose}
            />,
        )

        expect(screen.getByText('MOTO FOODS CO.,LTD.')).toBeInTheDocument()
        expect(
            screen.getByText('ใบเบิกวัตถุดิบ (RAW MATERIAL REQUISITION SLIP)'),
        ).toBeInTheDocument()
        const formDocNoEl = screen.getByText('Doc No. : FM-PRO-001')
        const rqNoEl = screen.getByText('No. RQ-261217-01')
        expect(formDocNoEl).toBeInTheDocument()
        expect(rqNoEl).toBeInTheDocument()
        expect(
            Boolean(
                formDocNoEl.compareDocumentPosition(rqNoEl) &
                    Node.DOCUMENT_POSITION_FOLLOWING,
            ),
        ).toBe(true)
        expect(screen.getByText('BT-261217-01')).toBeInTheDocument()
        expect(screen.getByText('ปิดการเบิก (ขาด 40 kg)')).toBeInTheDocument()
        expect(
            screen.getByText('เร่งผลิตกะเช้า | เริ่มผลิตด้วยยอด 2,460 kg'),
        ).toBeInTheDocument()

        // FIFO issue row
        expect(screen.getByText('R1')).toBeInTheDocument()
        expect(screen.getByText('RCV-261208-005')).toBeInTheDocument()
        expect(screen.getAllByText('RM-261208-05')).toHaveLength(2)
        expect(screen.getByText(/CS-002 · Z1/)).toBeInTheDocument()
        expect(screen.getByText('2,480 kg')).toBeInTheDocument()

        // Returns table
        expect(
            screen.getByText('รายการคืนวัตถุดิบ (RM Returns)'),
        ).toBeInTheDocument()
        expect(screen.getByText('20 kg')).toBeInTheDocument()

        // Signature lines
        expect(
            screen.getByText('ผู้เบิกวัตถุดิบ (Production Requester)'),
        ).toBeInTheDocument()
        expect(
            screen.getByText('ผู้จ่ายวัตถุดิบ / หัวหน้าคลัง (Store Issuer)'),
        ).toBeInTheDocument()

        fireEvent.click(screen.getByRole('button', { name: 'Print A4' }))
        expect(printSpy).toHaveBeenCalledTimes(1)
    })
})
