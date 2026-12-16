import '@testing-library/jest-dom/vitest'
import { describe, it, expect, vi, afterEach } from 'vitest'
import {
    render,
    screen,
    fireEvent,
    cleanup,
    within,
} from '@testing-library/react'
import React from 'react'
import { RmReceivingTab } from '@/app/(protected)/store/_components/RmReceivingTab'
import { ReceivingSlipPrintModal } from '@/app/(protected)/store/_components/ReceivingSlipPrintModal'
import {
    groupReceivingsByRcv,
    type ReceivingRow,
} from '@/app/(protected)/store/_components/store-utils'

const EMOJI_REGEX = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u

function makeSampleReceivings(): ReceivingRow[] {
    return [
        {
            lotNo: 'RM-260731-01',
            receivingNo: 'RCV-260731-001',
            receivedAt: '2026-07-30T17:00:00.000Z', // 2026-07-31 in Asia/Bangkok
            rawMaterialSku: 'RM-BEEF-FAT',
            vehicleNo: '70-1122',
            grossKg: '1550.000',
            tareKg: '50.000',
            netKg: '1500.000',
            remainingKg: '1500.000',
            note: 'Morning lot',
            rawMaterial: {
                sku: 'RM-BEEF-FAT',
                name: 'Beef Fat Raw',
                category: 'FAT',
            },
            suppliers: [
                {
                    id: 1,
                    lotNo: 'RM-260731-01',
                    supplierCode: 'TH-MYC',
                    billedKg: '1500.000',
                    unitPrice: '12.5000',
                    supplier: {
                        code: 'TH-MYC',
                        name: 'Mittraphap Abattoir',
                        province: 'Nakhon Ratchasima',
                        contactName: 'Somchai',
                        phone: '044-111-222',
                    },
                },
            ],
            coldPutAways: [
                {
                    id: 11,
                    at: '2026-07-31T02:00:00.000Z',
                    lotNo: 'RM-260731-01',
                    cabinetCode: 'CS-001',
                    kg: '1500.000',
                    cabinet: {
                        code: 'CS-001',
                        name: 'Cold Room A1',
                        room: 'Room A',
                    },
                },
            ],
        },
        {
            lotNo: 'RM-260731-02',
            receivingNo: 'RCV-260731-001',
            receivedAt: '2026-07-30T17:00:00.000Z',
            rawMaterialSku: 'RM-BEEF-FAT',
            vehicleNo: '70-1122',
            grossKg: '1900.000',
            tareKg: '0.000',
            netKg: '1900.000',
            remainingKg: '0.000',
            note: null,
            rawMaterial: {
                sku: 'RM-BEEF-FAT',
                name: 'Beef Fat Raw',
                category: 'FAT',
            },
            suppliers: [
                {
                    id: 2,
                    lotNo: 'RM-260731-02',
                    supplierCode: 'TH-CVB',
                    billedKg: '1900.000',
                    unitPrice: '13.0000',
                    supplier: {
                        code: 'TH-CVB',
                        name: 'Chokchai Beef',
                        province: 'Saraburi',
                    },
                },
            ],
            coldPutAways: [],
        },
        {
            lotNo: 'RM-260801-01',
            receivingNo: 'RCV-260801-001',
            receivedAt: '2026-08-01T01:30:00.000Z', // 2026-08-01 in Asia/Bangkok
            rawMaterialSku: 'RM-BEEF-FAT',
            vehicleNo: '81-9988',
            grossKg: '1000.000',
            tareKg: '0.000',
            netKg: '1000.000',
            remainingKg: '1000.000',
            note: 'Single lot RCV',
            rawMaterial: {
                sku: 'RM-BEEF-FAT',
                name: 'Beef Fat Raw',
                category: 'FAT',
            },
            suppliers: [
                {
                    id: 3,
                    lotNo: 'RM-260801-01',
                    supplierCode: 'TH-MYC',
                    billedKg: '1000.000',
                    unitPrice: '12.0000',
                    supplier: {
                        code: 'TH-MYC',
                        name: 'Mittraphap Abattoir',
                        province: 'Nakhon Ratchasima',
                    },
                },
            ],
            coldPutAways: [],
        },
    ]
}

describe('Store RM Receiving RCV Grouping & A4 Slip Print UI', () => {
    afterEach(() => {
        cleanup()
    })

    it('groups multiple RM lots under a single RCV master record and sums weights and values', () => {
        const groups = groupReceivingsByRcv(makeSampleReceivings())
        expect(groups).toHaveLength(2)
        // Newest-first by receivedAt
        expect(groups[0].receivingNo).toBe('RCV-260801-001')
        expect(groups[0].lotCount).toBe(1)

        const julyRcv = groups[1]
        expect(julyRcv.receivingNo).toBe('RCV-260731-001')
        expect(julyRcv.lotCount).toBe(2)
        expect(julyRcv.lots.map((l) => l.lotNo)).toEqual([
            'RM-260731-01',
            'RM-260731-02',
        ])
        expect(julyRcv.totalGrossKg).toBe(3450)
        expect(julyRcv.totalTareKg).toBe(50)
        expect(julyRcv.totalNetKg).toBe(3400)
        expect(julyRcv.totalRemainingKg).toBe(1500)
        // 1500 * 12.50 + 1900 * 13.00 = 18750 + 24700 = 43450
        expect(julyRcv.totalValueThb).toBe(43450)
        expect(julyRcv.cabinetCodes).toEqual(['CS-001'])
    })

    it('renders RCV master rows with date-only Received At, expandable RM lot details, and Print trigger', () => {
        const onPrintRcv = vi.fn()
        const onEditLot = vi.fn()
        const receivings = makeSampleReceivings()

        const { container } = render(
            <RmReceivingTab
                receivings={receivings}
                loading={false}
                canWrite={true}
                headOfFifoSet={new Set(['RM-260731-01'])}
                onCreateRcv={vi.fn()}
                onEditLot={onEditLot}
                onDeleteLot={vi.fn()}
                onPutAwayLot={vi.fn()}
                onPrintRcv={onPrintRcv}
            />,
        )

        // RCV headers shown cleanly with date-only (no HH:MM time strings)
        expect(screen.getByText('RCV-260731-001')).toBeInTheDocument()
        expect(screen.getByText('RCV-260801-001')).toBeInTheDocument()
        expect(screen.getByText('2026-07-31')).toBeInTheDocument()
        expect(screen.getByText('2026-08-01')).toBeInTheDocument()
        expect(container.textContent).not.toContain('00:00')
        expect(container.textContent).not.toContain('08:30')
        expect(container.textContent).not.toMatch(EMOJI_REGEX)

        // Child RM lots sub-table is hidden until RCV row is expanded
        expect(
            screen.queryByTestId('rcv-children-RCV-260731-001'),
        ).not.toBeInTheDocument()

        // Expand RCV-260731-001 to reveal RM-260731-01 & RM-260731-02 sub-table
        fireEvent.click(
            screen.getByRole('button', {
                name: 'Toggle RM lots for RCV-260731-001',
            }),
        )
        const childSection = screen.getByTestId('rcv-children-RCV-260731-001')
        expect(within(childSection).getByText('RM-260731-01')).toBeInTheDocument()
        expect(within(childSection).getByText('RM-260731-02')).toBeInTheDocument()

        // Clicking Edit on child RM lot calls onEditLot with that lot
        fireEvent.click(
            within(childSection).getByRole('button', {
                name: 'Edit RM-260731-02',
            }),
        )
        expect(onEditLot).toHaveBeenCalledWith(
            expect.objectContaining({ lotNo: 'RM-260731-02' }),
        )

        // Print actions (toolbar & row-level)
        fireEvent.click(
            screen.getByRole('button', { name: 'ปริ้นท์ใบรับวัตถุดิบ' }),
        )
        expect(onPrintRcv).toHaveBeenCalledWith()

        fireEvent.click(
            screen.getByRole('button', {
                name: 'Print ใบรับวัตถุดิบ RCV-260731-001',
            }),
        )
        expect(onPrintRcv).toHaveBeenCalledWith('RCV-260731-001')
    })

    it('renders ReceivingSlipPrintModal for selected RCV and updates preview when selecting another RCV', () => {
        const groups = groupReceivingsByRcv(makeSampleReceivings())
        const onClose = vi.fn()

        const { container } = render(
            <ReceivingSlipPrintModal
                rcvGroups={groups}
                initialReceivingNo="RCV-260731-001"
                onClose={onClose}
            />,
        )

        expect(
            screen.getByText('ใบรับวัตถุดิบ (RECEIVING SLIP)'),
        ).toBeInTheDocument()
        expect(screen.getByText('No. RCV-260731-001')).toBeInTheDocument()
        expect(screen.getByText('MOTO FOODS CO.,LTD.')).toBeInTheDocument()
        expect(screen.getAllByText('31/07/2026').length).toBeGreaterThanOrEqual(
            1,
        )
        expect(
            screen.getAllByText('RM-260731-01').length,
        ).toBeGreaterThanOrEqual(2)
        expect(screen.getByText('RM-260731-02')).toBeInTheDocument()
        expect(screen.getAllByText('3,400 kg').length).toBeGreaterThanOrEqual(2)
        expect(screen.getByText(/CS-001 · Cold Room A1/)).toBeInTheDocument()
        expect(container.textContent).not.toContain('มูลค่ารวมทั้งสิ้น')
        expect(container.textContent).not.toContain('จำนวนเงิน')
        expect(container.textContent).not.toContain('THB')
        expect(container.textContent).not.toContain('ผู้ส่งวัตถุดิบ / พนักงานขับรถ')
        expect(
            screen.getByText('ผู้รับวัตถุดิบ (Store Receiver)'),
        ).toBeInTheDocument()
        expect(
            screen.getByText('หัวหน้าคลัง / ผู้ตรวจสอบ'),
        ).toBeInTheDocument()
        expect(container.textContent).not.toMatch(EMOJI_REGEX)

        // Switch RCV via selector dropdown -> RCV-260801-001
        const selectInput = screen.getByLabelText(/เลือกเลข RCV/)
        fireEvent.keyDown(selectInput, { key: 'ArrowDown' })
        fireEvent.click(screen.getByText(/RCV-260801-001 · 2026-08-01/))

        expect(screen.getByText('No. RCV-260801-001')).toBeInTheDocument()
        expect(screen.getByText('RM-260801-01')).toBeInTheDocument()
        expect(screen.getAllByText('1,000 kg').length).toBeGreaterThanOrEqual(2)
        expect(container.textContent).not.toContain('มูลค่ารวมทั้งสิ้น')
        expect(container.textContent).not.toContain('จำนวนเงิน')

        fireEvent.click(
            screen.getByRole('button', { name: 'Close Print Preview' }),
        )
        expect(onClose).toHaveBeenCalledTimes(1)
    })
})
