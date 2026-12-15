'use client'

import { useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ColumnDef } from '@tanstack/react-table'
import {
    PiArrowsClockwiseDuotone,
    PiBuildingsDuotone,
    PiCheckCircleDuotone,
    PiPackageDuotone,
    PiPencilSimpleDuotone,
    PiPlusCircleDuotone,
    PiPrinterDuotone,
    PiScalesDuotone,
    PiShoppingCartSimpleDuotone,
    PiTrashDuotone,
    PiTruckDuotone,
    PiXDuotone,
} from 'react-icons/pi'
import Alert from '@/components/ui/Alert'
import Button from '@/components/ui/Button'
import Input from '@/components/ui/Input'
import Select from '@/components/ui/Select'
import Tabs from '@/components/ui/Tabs'
import Tag from '@/components/ui/Tag'
import { Form, FormItem } from '@/components/ui/Form'
import {
    AuditReasonDialog,
    CrudSlideDrawer,
    ErpDataTable,
    IconActionButton,
    KpiMetricCard,
    PrintA4Frame,
    StatusPill,
    type StatusPillType,
} from '@/components/erp'
import SessionContext from '@/components/auth/AuthProvider/SessionContext'

type MasterStatus = 'ACTIVE' | 'INACTIVE'
type SalesOrderStatus =
    | 'OPEN'
    | 'PARTIAL'
    | 'DELIVERED'
    | 'CLOSED'
    | 'CANCELLED'

interface CustomerRow {
    code: string
    name: string
    taxId: string | null
    contactName: string | null
    phone: string | null
    email: string | null
    address: string | null
    status: MasterStatus | string
    _count?: {
        salesOrders: number
        deliveries: number
        coaCertificates?: number
    }
}

interface SupplierRow {
    code: string
    name: string
    taxId: string | null
    contactName: string | null
    phone: string | null
    email: string | null
    address: string | null
    province: string | null
    buyerName: string | null
    status: MasterStatus | string
    aliases: string | null
    aliasList?: string[]
    _count?: {
        receivingSuppliers: number
        rmProcurementPlans: number
    }
}

interface ProductOption {
    sku: string
    name: string
}

interface SalesOrderLineRow {
    id: number
    productSku: string
    kg: string | number
    unitPrice: string | number
    product?: {
        sku: string
        name: string
    } | null
}

interface SalesOrderRow {
    soNumber: string
    customerCode: string
    orderDate: string
    targetDeliveryDate: string | null
    customerPoRef: string | null
    status: SalesOrderStatus | string
    customer?: CustomerRow | null
    lines: SalesOrderLineRow[]
    orderedKg: number
    deliveredKg: number
    varianceKg: number
    fulfillmentPct?: number
    totalAmount?: number
    _count?: {
        deliveries: number
        planItems: number
    }
}

interface DraftSoLine {
    productSku: string
    kg: string
    unitPrice: string
}

interface SelectOption {
    value: string
    label: string
}

const DEFAULT_PRODUCTS: ProductOption[] = [
    { sku: 'TALLOW', name: 'Beef Tallow (Standard)' },
    { sku: 'TALLOW-PREMIUM', name: 'Beef Tallow (Premium)' },
    { sku: 'TALLOW-IND', name: 'Beef Tallow (Industrial)' },
    { sku: 'CRACKLING', name: 'Beef Crackling' },
]

const MASTER_STATUS_OPTIONS: SelectOption[] = [
    { value: 'ACTIVE', label: 'ACTIVE' },
    { value: 'INACTIVE', label: 'INACTIVE' },
]

const SO_STATUS_OPTIONS: SelectOption[] = [
    { value: 'OPEN', label: 'OPEN' },
    { value: 'PARTIAL', label: 'PARTIAL' },
    { value: 'DELIVERED', label: 'DELIVERED' },
    { value: 'CLOSED', label: 'CLOSED' },
    { value: 'CANCELLED', label: 'CANCELLED' },
]

function extractApiErrorMessage(
    payload: {
        error?: {
            message?: string
            details?: unknown
        }
    } | null | undefined,
    fallback: string,
): string {
    const details = payload?.error?.details
    if (Array.isArray(details) && details.length > 0) {
        const detailMessage = details
            .map((issue) =>
                issue && typeof issue === 'object' && 'message' in issue
                    ? String((issue as { message?: unknown }).message ?? '').trim()
                    : '',
            )
            .find(Boolean)
        if (detailMessage) {
            return detailMessage
        }
    }
    return payload?.error?.message?.trim() || fallback
}

function formatKg(value: string | number | null | undefined): string {
    const num = Number(value ?? 0)
    if (!Number.isFinite(num)) {
        return '0'
    }
    return num.toLocaleString('en-US', {
        minimumFractionDigits: 0,
        maximumFractionDigits: 3,
    })
}

function formatMoney(value: number): string {
    if (!Number.isFinite(value)) {
        return '0.00'
    }
    return value.toLocaleString('en-US', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    })
}

function formatDateIso(value: string | null | undefined): string {
    if (!value) {
        return '—'
    }
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) {
        return '—'
    }
    return d.toISOString().slice(0, 10)
}

function toDateInputValue(value: string | null | undefined): string {
    if (!value) {
        return ''
    }
    const d = new Date(value)
    if (Number.isNaN(d.getTime())) {
        return ''
    }
    return d.toISOString().slice(0, 10)
}

function mapMasterStatusPill(status: string): StatusPillType {
    return status === 'ACTIVE' ? 'ACTIVE' : 'INACTIVE'
}

function mapSoStatusPill(status: string): {
    pillStatus: StatusPillType
    code: string
} {
    switch (status) {
        case 'DELIVERED':
            return { pillStatus: 'PASS', code: 'DELIVERED' }
        case 'CLOSED':
            return { pillStatus: 'ACTIVE', code: 'CLOSED' }
        case 'PARTIAL':
            return { pillStatus: 'BACKDATED', code: 'PARTIAL' }
        case 'CANCELLED':
            return { pillStatus: 'INACTIVE', code: 'CANCELLED' }
        default:
            return { pillStatus: 'FIFO', code: 'OPEN' }
    }
}

function getAliasTags(supplier: SupplierRow): string[] {
    if (Array.isArray(supplier.aliasList) && supplier.aliasList.length > 0) {
        return supplier.aliasList
    }
    if (!supplier.aliases) {
        return []
    }
    return supplier.aliases
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
}

export default function PurchasePage() {
    const { session } = useContext(SessionContext)
    const canWrite =
        session?.role === 'PURCHASE' || session?.role === 'SUPER_ADMIN'

    const [activeTab, setActiveTab] = useState('sales-orders')
    const [loading, setLoading] = useState(false)
    const [pageError, setPageError] = useState<string | null>(null)
    const [actionMessage, setActionMessage] = useState<string | null>(null)

    const [salesOrders, setSalesOrders] = useState<SalesOrderRow[]>([])
    const [customers, setCustomers] = useState<CustomerRow[]>([])
    const [suppliers, setSuppliers] = useState<SupplierRow[]>([])
    const [products, setProducts] = useState<ProductOption[]>(DEFAULT_PRODUCTS)

    // Sales Order Drawer state
    const [soDrawerOpen, setSoDrawerOpen] = useState(false)
    const [editingSo, setEditingSo] = useState<SalesOrderRow | null>(null)
    const [soCustomerCode, setSoCustomerCode] = useState('')
    const [soOrderDate, setSoOrderDate] = useState(() =>
        new Date().toISOString().slice(0, 10),
    )
    const [soTargetDeliveryDate, setSoTargetDeliveryDate] = useState('')
    const [soCustomerPoRef, setSoCustomerPoRef] = useState('')
    const [soStatus, setSoStatus] = useState<SalesOrderStatus>('OPEN')
    const [soLinesDraft, setSoLinesDraft] = useState<DraftSoLine[]>([
        { productSku: 'TALLOW', kg: '2500', unitPrice: '35' },
    ])
    const [soFormError, setSoFormError] = useState<string | null>(null)
    const [soSubmitting, setSoSubmitting] = useState(false)

    // Customer Drawer state
    const [custDrawerOpen, setCustDrawerOpen] = useState(false)
    const [editingCustomer, setEditingCustomer] = useState<CustomerRow | null>(
        null,
    )
    const [custCode, setCustCode] = useState('')
    const [custName, setCustName] = useState('')
    const [custTaxId, setCustTaxId] = useState('')
    const [custContactName, setCustContactName] = useState('')
    const [custPhone, setCustPhone] = useState('')
    const [custEmail, setCustEmail] = useState('')
    const [custAddress, setCustAddress] = useState('')
    const [custStatus, setCustStatus] = useState<MasterStatus>('ACTIVE')
    const [custFormError, setCustFormError] = useState<string | null>(null)
    const [custSubmitting, setCustSubmitting] = useState(false)

    // Supplier Drawer state
    const [supDrawerOpen, setSupDrawerOpen] = useState(false)
    const [editingSupplier, setEditingSupplier] = useState<SupplierRow | null>(
        null,
    )
    const [supCode, setSupCode] = useState('')
    const [supName, setSupName] = useState('')
    const [supProvince, setSupProvince] = useState('')
    const [supBuyerName, setSupBuyerName] = useState('')
    const [supTaxId, setSupTaxId] = useState('')
    const [supContactName, setSupContactName] = useState('')
    const [supPhone, setSupPhone] = useState('')
    const [supEmail, setSupEmail] = useState('')
    const [supAddress, setSupAddress] = useState('')
    const [supAliases, setSupAliases] = useState('')
    const [supStatus, setSupStatus] = useState<MasterStatus>('ACTIVE')
    const [supFormError, setSupFormError] = useState<string | null>(null)
    const [supSubmitting, setSupSubmitting] = useState(false)

    // A4 Printable SO Confirmation Modal state
    const [printingSo, setPrintingSo] = useState<SalesOrderRow | null>(null)

    // Mandatory Audit Reason Dialog
    const [auditDialog, setAuditDialog] = useState<{
        title: string
        confirmLabel: string
        onConfirm: (reason: string) => Promise<void>
    } | null>(null)
    const [auditSubmitting, setAuditSubmitting] = useState(false)

    const loadAll = useCallback(async () => {
        setLoading(true)
        setPageError(null)
        try {
            const [soRes, custRes, supRes, prodRes] = await Promise.all([
                fetch('/api/purchase/sales-orders?pageSize=200', {
                    cache: 'no-store',
                }),
                fetch('/api/purchase/customers?pageSize=200', {
                    cache: 'no-store',
                }),
                fetch('/api/purchase/suppliers?pageSize=200', {
                    cache: 'no-store',
                }),
                fetch('/api/purchase/products', {
                    cache: 'no-store',
                }).catch(() => null),
            ])

            const [soJson, custJson, supJson] = await Promise.all([
                soRes.json(),
                custRes.json(),
                supRes.json(),
            ])

            if (!soRes.ok || !soJson.ok) {
                setPageError(
                    extractApiErrorMessage(soJson, 'Failed to load sales orders'),
                )
                return
            }
            if (!custRes.ok || !custJson.ok) {
                setPageError(
                    extractApiErrorMessage(custJson, 'Failed to load customers'),
                )
                return
            }
            if (!supRes.ok || !supJson.ok) {
                setPageError(
                    extractApiErrorMessage(supJson, 'Failed to load suppliers'),
                )
                return
            }

            setSalesOrders(soJson.data)
            setCustomers(custJson.data)
            setSuppliers(supJson.data)

            if (prodRes && prodRes.ok) {
                try {
                    const prodJson = await prodRes.json()
                    if (
                        prodJson?.ok &&
                        Array.isArray(prodJson.data) &&
                        prodJson.data.length > 0
                    ) {
                        setProducts(prodJson.data)
                    }
                } catch {
                    // Keep DEFAULT_PRODUCTS fallback
                }
            }
        } catch {
            setPageError('Unable to reach purchase service')
        } finally {
            setLoading(false)
        }
    }, [])

    useEffect(() => {
        void loadAll()
    }, [loadAll])

    // ========================================================================
    // Options & KPI Aggregates
    // ========================================================================

    const customerOptions = useMemo<SelectOption[]>(
        () =>
            customers.map((c) => ({
                value: c.code,
                label: `${c.code} - ${c.name}`,
            })),
        [customers],
    )

    const productOptions = useMemo<SelectOption[]>(
        () =>
            products.map((p) => ({
                value: p.sku,
                label: `${p.sku} - ${p.name}`,
            })),
        [products],
    )

    const kpiMetrics = useMemo(() => {
        const openCount = salesOrders.filter(
            (so) => so.status === 'OPEN' || so.status === 'PARTIAL',
        ).length
        const totalOrderedKg =
            Math.round(
                salesOrders.reduce(
                    (sum, so) => sum + Number(so.orderedKg ?? 0),
                    0,
                ) * 1000,
            ) / 1000
        const totalDeliveredKg =
            Math.round(
                salesOrders.reduce(
                    (sum, so) => sum + Number(so.deliveredKg ?? 0),
                    0,
                ) * 1000,
            ) / 1000
        const totalVarianceKg =
            Math.round((totalOrderedKg - totalDeliveredKg) * 1000) / 1000
        return {
            openCount,
            totalOrderedKg,
            totalDeliveredKg,
            totalVarianceKg,
        }
    }, [salesOrders])

    const draftSoTotals = useMemo(() => {
        const totalKg = soLinesDraft.reduce(
            (sum, line) => sum + (Number(line.kg) || 0),
            0,
        )
        const totalAmount = soLinesDraft.reduce(
            (sum, line) =>
                sum + (Number(line.kg) || 0) * (Number(line.unitPrice) || 0),
            0,
        )
        return {
            totalKg: Math.round(totalKg * 1000) / 1000,
            totalAmount: Math.round(totalAmount * 100) / 100,
        }
    }, [soLinesDraft])

    // ========================================================================
    // Sales Order Handlers
    // ========================================================================

    const openCreateSoDrawer = () => {
        setEditingSo(null)
        setSoCustomerCode(customers[0]?.code ?? '')
        setSoOrderDate(new Date().toISOString().slice(0, 10))
        setSoTargetDeliveryDate('')
        setSoCustomerPoRef('')
        setSoStatus('OPEN')
        setSoLinesDraft([
            {
                productSku: products[0]?.sku ?? 'TALLOW',
                kg: '2500',
                unitPrice: '35',
            },
        ])
        setSoFormError(null)
        setSoDrawerOpen(true)
    }

    const openEditSoDrawer = (so: SalesOrderRow) => {
        setEditingSo(so)
        setSoCustomerCode(so.customerCode)
        setSoOrderDate(toDateInputValue(so.orderDate))
        setSoTargetDeliveryDate(toDateInputValue(so.targetDeliveryDate))
        setSoCustomerPoRef(so.customerPoRef ?? '')
        setSoStatus((so.status as SalesOrderStatus) || 'OPEN')
        setSoLinesDraft(
            so.lines.length > 0
                ? so.lines.map((line) => ({
                      productSku: line.productSku,
                      kg: String(line.kg),
                      unitPrice: String(line.unitPrice),
                  }))
                : [{ productSku: 'TALLOW', kg: '0', unitPrice: '0' }],
        )
        setSoFormError(null)
        setSoDrawerOpen(true)
    }

    const submitSoCreate = async () => {
        setSoSubmitting(true)
        setSoFormError(null)
        try {
            const res = await fetch('/api/purchase/sales-orders', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    customerCode: soCustomerCode,
                    orderDate: `${soOrderDate}T00:00:00.000Z`,
                    targetDeliveryDate: soTargetDeliveryDate
                        ? `${soTargetDeliveryDate}T00:00:00.000Z`
                        : null,
                    customerPoRef: soCustomerPoRef.trim() || null,
                    status: soStatus,
                    lines: soLinesDraft.map((line) => ({
                        productSku: line.productSku,
                        kg: Number(line.kg),
                        unitPrice: Number(line.unitPrice),
                    })),
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setSoFormError(
                    extractApiErrorMessage(json, 'Failed to create sales order'),
                )
                return
            }
            setSoDrawerOpen(false)
            setActionMessage(`Created ${json.data.soNumber}`)
            await loadAll()
        } catch {
            setSoFormError('Network error while creating sales order')
        } finally {
            setSoSubmitting(false)
        }
    }

    const handleSoDrawerSubmit = () => {
        if (!soCustomerCode) {
            setSoFormError('Customer is required')
            return
        }
        if (!soOrderDate) {
            setSoFormError('Order date is required')
            return
        }
        if (soLinesDraft.length === 0) {
            setSoFormError('At least one order line is required')
            return
        }
        if (
            soLinesDraft.some(
                (line) =>
                    !line.productSku ||
                    !Number.isFinite(Number(line.kg)) ||
                    Number(line.kg) <= 0 ||
                    !Number.isFinite(Number(line.unitPrice)) ||
                    Number(line.unitPrice) < 0,
            )
        ) {
            setSoFormError(
                'Each line requires a Product SKU, kg > 0, and unit price >= 0',
            )
            return
        }

        if (!editingSo) {
            void submitSoCreate()
            return
        }

        setAuditDialog({
            title: `Update ${editingSo.soNumber}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/purchase/sales-orders/${editingSo.soNumber}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                customerCode: soCustomerCode,
                                orderDate: `${soOrderDate}T00:00:00.000Z`,
                                targetDeliveryDate: soTargetDeliveryDate
                                    ? `${soTargetDeliveryDate}T00:00:00.000Z`
                                    : null,
                                customerPoRef: soCustomerPoRef.trim() || null,
                                status: soStatus,
                                lines: soLinesDraft.map((line) => ({
                                    productSku: line.productSku,
                                    kg: Number(line.kg),
                                    unitPrice: Number(line.unitPrice),
                                })),
                                reason,
                            }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setSoFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update sales order',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setSoDrawerOpen(false)
                    setActionMessage(`Updated ${editingSo.soNumber}`)
                    await loadAll()
                } catch {
                    setSoFormError('Network error while updating sales order')
                    setAuditDialog(null)
                }
            },
        })
    }

    const requestDeleteSo = (so: SalesOrderRow) => {
        setAuditDialog({
            title: `Delete ${so.soNumber}`,
            confirmLabel: 'Delete SO',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/purchase/sales-orders/${so.soNumber}`,
                        {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to delete sales order',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(`Deleted ${so.soNumber}`)
                    await loadAll()
                } catch {
                    setPageError('Network error while deleting sales order')
                    setAuditDialog(null)
                }
            },
        })
    }

    // ========================================================================
    // Customer Handlers
    // ========================================================================

    const openCreateCustomerDrawer = () => {
        setEditingCustomer(null)
        setCustCode('')
        setCustName('')
        setCustTaxId('')
        setCustContactName('')
        setCustPhone('')
        setCustEmail('')
        setCustAddress('')
        setCustStatus('ACTIVE')
        setCustFormError(null)
        setCustDrawerOpen(true)
    }

    const openEditCustomerDrawer = (customer: CustomerRow) => {
        setEditingCustomer(customer)
        setCustCode(customer.code)
        setCustName(customer.name)
        setCustTaxId(customer.taxId ?? '')
        setCustContactName(customer.contactName ?? '')
        setCustPhone(customer.phone ?? '')
        setCustEmail(customer.email ?? '')
        setCustAddress(customer.address ?? '')
        setCustStatus((customer.status as MasterStatus) || 'ACTIVE')
        setCustFormError(null)
        setCustDrawerOpen(true)
    }

    const submitCustomerCreate = async () => {
        setCustSubmitting(true)
        setCustFormError(null)
        try {
            const payload: Record<string, unknown> = {
                name: custName.trim(),
                taxId: custTaxId.trim() || null,
                contactName: custContactName.trim() || null,
                phone: custPhone.trim() || null,
                email: custEmail.trim() || null,
                address: custAddress.trim() || null,
                status: custStatus,
            }
            if (custCode.trim()) {
                payload.code = custCode.trim().toUpperCase()
            }

            const res = await fetch('/api/purchase/customers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setCustFormError(
                    extractApiErrorMessage(json, 'Failed to create customer'),
                )
                return
            }
            setCustDrawerOpen(false)
            setActionMessage(`Created ${json.data.code}`)
            await loadAll()
        } catch {
            setCustFormError('Network error while creating customer')
        } finally {
            setCustSubmitting(false)
        }
    }

    const handleCustomerDrawerSubmit = () => {
        if (!custName.trim()) {
            setCustFormError('Customer name is required')
            return
        }
        if (!editingCustomer) {
            void submitCustomerCreate()
            return
        }
        setAuditDialog({
            title: `Update ${editingCustomer.code}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/purchase/customers/${editingCustomer.code}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                name: custName.trim(),
                                taxId: custTaxId.trim() || null,
                                contactName: custContactName.trim() || null,
                                phone: custPhone.trim() || null,
                                email: custEmail.trim() || null,
                                address: custAddress.trim() || null,
                                status: custStatus,
                                reason,
                            }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setCustFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update customer',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setCustDrawerOpen(false)
                    setActionMessage(`Updated ${editingCustomer.code}`)
                    await loadAll()
                } catch {
                    setCustFormError('Network error while updating customer')
                    setAuditDialog(null)
                }
            },
        })
    }

    const requestDeleteCustomer = (customer: CustomerRow) => {
        setAuditDialog({
            title: `Delete ${customer.code}`,
            confirmLabel: 'Delete Customer',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/purchase/customers/${customer.code}`,
                        {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to delete customer',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(`Deleted ${customer.code}`)
                    await loadAll()
                } catch {
                    setPageError('Network error while deleting customer')
                    setAuditDialog(null)
                }
            },
        })
    }

    // ========================================================================
    // Supplier Handlers
    // ========================================================================

    const openCreateSupplierDrawer = () => {
        setEditingSupplier(null)
        setSupCode('')
        setSupName('')
        setSupProvince('')
        setSupBuyerName('')
        setSupTaxId('')
        setSupContactName('')
        setSupPhone('')
        setSupEmail('')
        setSupAddress('')
        setSupAliases('')
        setSupStatus('ACTIVE')
        setSupFormError(null)
        setSupDrawerOpen(true)
    }

    const openEditSupplierDrawer = (supplier: SupplierRow) => {
        setEditingSupplier(supplier)
        setSupCode(supplier.code)
        setSupName(supplier.name)
        setSupProvince(supplier.province ?? '')
        setSupBuyerName(supplier.buyerName ?? '')
        setSupTaxId(supplier.taxId ?? '')
        setSupContactName(supplier.contactName ?? '')
        setSupPhone(supplier.phone ?? '')
        setSupEmail(supplier.email ?? '')
        setSupAddress(supplier.address ?? '')
        setSupAliases(getAliasTags(supplier).join(', '))
        setSupStatus((supplier.status as MasterStatus) || 'ACTIVE')
        setSupFormError(null)
        setSupDrawerOpen(true)
    }

    const submitSupplierCreate = async () => {
        setSupSubmitting(true)
        setSupFormError(null)
        try {
            const res = await fetch('/api/purchase/suppliers', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    code: supCode.trim().toUpperCase(),
                    name: supName.trim(),
                    province: supProvince.trim() || null,
                    buyerName: supBuyerName.trim() || null,
                    taxId: supTaxId.trim() || null,
                    contactName: supContactName.trim() || null,
                    phone: supPhone.trim() || null,
                    email: supEmail.trim() || null,
                    address: supAddress.trim() || null,
                    aliases: supAliases.trim() || null,
                    status: supStatus,
                }),
            })
            const json = await res.json()
            if (!res.ok || !json.ok) {
                setSupFormError(
                    extractApiErrorMessage(json, 'Failed to create supplier'),
                )
                return
            }
            setSupDrawerOpen(false)
            setActionMessage(`Created ${json.data.code}`)
            await loadAll()
        } catch {
            setSupFormError('Network error while creating supplier')
        } finally {
            setSupSubmitting(false)
        }
    }

    const handleSupplierDrawerSubmit = () => {
        if (!editingSupplier && !supCode.trim()) {
            setSupFormError('Supplier code (TH-XXX) is required')
            return
        }
        if (!supName.trim()) {
            setSupFormError('Supplier name is required')
            return
        }
        if (!editingSupplier) {
            void submitSupplierCreate()
            return
        }
        setAuditDialog({
            title: `Update ${editingSupplier.code}`,
            confirmLabel: 'Save Changes',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/purchase/suppliers/${editingSupplier.code}`,
                        {
                            method: 'PATCH',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                name: supName.trim(),
                                province: supProvince.trim() || null,
                                buyerName: supBuyerName.trim() || null,
                                taxId: supTaxId.trim() || null,
                                contactName: supContactName.trim() || null,
                                phone: supPhone.trim() || null,
                                email: supEmail.trim() || null,
                                address: supAddress.trim() || null,
                                aliases: supAliases.trim() || null,
                                status: supStatus,
                                reason,
                            }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setSupFormError(
                            extractApiErrorMessage(
                                json,
                                'Failed to update supplier',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setSupDrawerOpen(false)
                    setActionMessage(`Updated ${editingSupplier.code}`)
                    await loadAll()
                } catch {
                    setSupFormError('Network error while updating supplier')
                    setAuditDialog(null)
                }
            },
        })
    }

    const requestDeleteSupplier = (supplier: SupplierRow) => {
        setAuditDialog({
            title: `Delete ${supplier.code}`,
            confirmLabel: 'Delete Supplier',
            onConfirm: async (reason: string) => {
                try {
                    const res = await fetch(
                        `/api/purchase/suppliers/${supplier.code}`,
                        {
                            method: 'DELETE',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ reason }),
                        },
                    )
                    const json = await res.json()
                    if (!res.ok || !json.ok) {
                        setPageError(
                            extractApiErrorMessage(
                                json,
                                'Failed to delete supplier',
                            ),
                        )
                        setAuditDialog(null)
                        return
                    }
                    setAuditDialog(null)
                    setActionMessage(`Deleted ${supplier.code}`)
                    await loadAll()
                } catch {
                    setPageError('Network error while deleting supplier')
                    setAuditDialog(null)
                }
            },
        })
    }

    // ========================================================================
    // Table Columns
    // ========================================================================

    const salesOrderColumns = useMemo<ColumnDef<SalesOrderRow>[]>(
        () => [
            {
                id: 'soNumber',
                accessorFn: (row) =>
                    `${row.soNumber} ${row.customerPoRef ?? ''}`.trim(),
                header: 'SO No',
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                            {row.original.soNumber}
                        </span>
                        {row.original.customerPoRef && (
                            <span className="font-mono text-[11px] tabular-nums text-gray-500">
                                {row.original.customerPoRef}
                            </span>
                        )}
                    </div>
                ),
            },
            {
                id: 'customerCode',
                accessorFn: (row) =>
                    `${row.customerCode} ${row.customer?.name ?? ''}`.trim(),
                header: 'Customer',
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="font-mono text-xs font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                            {row.original.customerCode}
                        </span>
                        <span className="truncate max-w-[180px] text-xs text-gray-500">
                            {row.original.customer?.name ?? '—'}
                        </span>
                    </div>
                ),
            },
            {
                accessorKey: 'orderDate',
                header: 'Order / Target',
                cell: ({ row }) => (
                    <div className="flex flex-col font-mono text-xs tabular-nums">
                        <span>{formatDateIso(row.original.orderDate)}</span>
                        <span className="text-[11px] text-gray-500">
                            {formatDateIso(row.original.targetDeliveryDate)}
                        </span>
                    </div>
                ),
            },
            {
                id: 'lines',
                header: 'Lines',
                enableSorting: false,
                cell: ({ row }) => (
                    <div className="flex flex-wrap gap-1">
                        {row.original.lines.map((line, idx) => (
                            <Tag
                                key={`${line.productSku}-${idx}`}
                                className="rounded-full bg-gray-100 px-2 py-0.5 font-mono text-[11px] font-medium tabular-nums text-gray-700 dark:bg-gray-700 dark:text-gray-200"
                            >
                                {line.productSku}: {formatKg(line.kg)} kg
                            </Tag>
                        ))}
                    </div>
                ),
            },
            {
                accessorKey: 'orderedKg',
                header: 'Fulfillment',
                cell: ({ row }) => {
                    const ordered = Number(row.original.orderedKg ?? 0)
                    const delivered = Number(row.original.deliveredKg ?? 0)
                    const variance = Number(row.original.varianceKg ?? 0)
                    const pct =
                        ordered > 0
                            ? Math.min(100, Math.round((delivered / ordered) * 100))
                            : 0
                    return (
                        <div className="min-w-[140px] space-y-1">
                            <div className="flex items-center justify-between gap-2 font-mono text-xs tabular-nums">
                                <span className="font-semibold text-gray-900 dark:text-gray-100">
                                    {formatKg(delivered)} / {formatKg(ordered)}
                                </span>
                                <span
                                    className={
                                        variance > 0
                                            ? 'text-[11px] font-semibold text-warning'
                                            : variance < 0
                                              ? 'text-[11px] font-semibold text-primary'
                                              : 'text-[11px] font-semibold text-success'
                                    }
                                >
                                    {variance > 0
                                        ? `-${formatKg(variance)} kg`
                                        : variance < 0
                                          ? `+${formatKg(Math.abs(variance))} kg over`
                                          : '0 kg'}
                                </span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-700">
                                <div
                                    className={
                                        pct >= 100
                                            ? 'h-full bg-success transition-all'
                                            : 'h-full bg-primary transition-all'
                                    }
                                    style={{ width: `${pct}%` }}
                                />
                            </div>
                        </div>
                    )
                },
            },
            {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => {
                    const pill = mapSoStatusPill(row.original.status)
                    return (
                        <StatusPill
                            status={pill.pillStatus}
                            code={pill.code}
                        />
                    )
                },
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const so = row.original
                    const hasDeps =
                        (so._count?.deliveries ?? 0) > 0 ||
                        (so._count?.planItems ?? 0) > 0
                    return (
                        <div className="flex items-center gap-2">
                            <IconActionButton
                                icon={<PiPrinterDuotone />}
                                label="Print SO"
                                tone="primary"
                                onClick={() => setPrintingSo(so)}
                            />
                            {canWrite && (
                                <>
                                    <IconActionButton
                                        icon={<PiPencilSimpleDuotone />}
                                        label="Edit SO"
                                        tone="neutral"
                                        onClick={() => openEditSoDrawer(so)}
                                    />
                                    <IconActionButton
                                        icon={<PiTrashDuotone />}
                                        label="Delete SO"
                                        tone="danger"
                                        disabled={hasDeps}
                                        onClick={() => requestDeleteSo(so)}
                                    />
                                </>
                            )}
                        </div>
                    )
                },
            },
        ],
        [canWrite],
    )

    const customerColumns = useMemo<ColumnDef<CustomerRow>[]>(
        () => [
            {
                accessorKey: 'code',
                header: 'Code',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                        {row.original.code}
                    </span>
                ),
            },
            {
                id: 'name',
                accessorFn: (row) =>
                    `${row.name} ${row.taxId ?? ''}`.trim(),
                header: 'Customer',
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="text-xs font-semibold text-gray-900 dark:text-gray-100">
                            {row.original.name}
                        </span>
                        {row.original.taxId && (
                            <span className="font-mono text-[11px] tabular-nums text-gray-500">
                                TAX: {row.original.taxId}
                            </span>
                        )}
                    </div>
                ),
            },
            {
                id: 'contactName',
                accessorFn: (row) =>
                    `${row.contactName ?? ''} ${row.phone ?? ''} ${row.email ?? ''}`.trim(),
                header: 'Contact',
                cell: ({ row }) => (
                    <div className="flex flex-col text-xs">
                        <span>{row.original.contactName ?? '—'}</span>
                        <span className="font-mono text-[11px] tabular-nums text-gray-500">
                            {row.original.phone ?? row.original.email ?? '—'}
                        </span>
                    </div>
                ),
            },
            {
                accessorKey: 'address',
                header: 'Address',
                cell: ({ row }) => (
                    <span className="line-clamp-2 max-w-[220px] text-xs text-gray-600 dark:text-gray-300">
                        {row.original.address ?? '—'}
                    </span>
                ),
            },
            {
                id: 'ordersCount',
                header: 'SOs',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums">
                        {row.original._count?.salesOrders ?? 0}
                    </span>
                ),
            },
            {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => (
                    <StatusPill
                        status={mapMasterStatusPill(row.original.status)}
                        code={row.original.status}
                    />
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const customer = row.original
                    const hasDeps =
                        (customer._count?.salesOrders ?? 0) > 0 ||
                        (customer._count?.deliveries ?? 0) > 0 ||
                        (customer._count?.coaCertificates ?? 0) > 0
                    return (
                        <div className="flex items-center gap-2">
                            {canWrite && (
                                <>
                                    <IconActionButton
                                        icon={<PiPencilSimpleDuotone />}
                                        label="Edit Customer"
                                        tone="neutral"
                                        onClick={() =>
                                            openEditCustomerDrawer(customer)
                                        }
                                    />
                                    <IconActionButton
                                        icon={<PiTrashDuotone />}
                                        label="Delete Customer"
                                        tone="danger"
                                        disabled={hasDeps}
                                        onClick={() =>
                                            requestDeleteCustomer(customer)
                                        }
                                    />
                                </>
                            )}
                        </div>
                    )
                },
            },
        ],
        [canWrite],
    )

    const supplierColumns = useMemo<ColumnDef<SupplierRow>[]>(
        () => [
            {
                accessorKey: 'code',
                header: 'Code',
                cell: ({ row }) => (
                    <span className="font-mono text-xs font-semibold tabular-nums text-primary">
                        {row.original.code}
                    </span>
                ),
            },
            {
                id: 'name',
                accessorFn: (row) =>
                    `${row.name} ${row.taxId ?? ''}`.trim(),
                header: 'Supplier',
                cell: ({ row }) => (
                    <div className="flex flex-col">
                        <span className="text-xs font-semibold text-gray-900 dark:text-gray-100">
                            {row.original.name}
                        </span>
                        {row.original.taxId && (
                            <span className="font-mono text-[11px] tabular-nums text-gray-500">
                                TAX: {row.original.taxId}
                            </span>
                        )}
                    </div>
                ),
            },
            {
                id: 'province',
                accessorFn: (row) =>
                    `${row.province ?? ''} ${row.buyerName ?? ''}`.trim(),
                header: 'Province / Buyer',
                cell: ({ row }) => (
                    <div className="flex flex-col text-xs">
                        <span>{row.original.province ?? '—'}</span>
                        <span className="text-[11px] text-gray-500">
                            {row.original.buyerName ?? '—'}
                        </span>
                    </div>
                ),
            },
            {
                id: 'aliases',
                accessorFn: (row) => getAliasTags(row).join(' '),
                header: 'Aliases',
                enableSorting: false,
                cell: ({ row }) => {
                    const tags = getAliasTags(row.original)
                    if (tags.length === 0) {
                        return (
                            <span className="text-xs text-gray-400">—</span>
                        )
                    }
                    return (
                        <div className="flex flex-wrap gap-1">
                            {tags.map((alias) => (
                                <Tag
                                    key={alias}
                                    className="rounded-full bg-primary-subtle px-2 py-0.5 text-[11px] font-medium text-primary"
                                >
                                    {alias}
                                </Tag>
                            ))}
                        </div>
                    )
                },
            },
            {
                id: 'contactName',
                accessorFn: (row) =>
                    `${row.contactName ?? ''} ${row.phone ?? ''} ${row.email ?? ''}`.trim(),
                header: 'Contact',
                cell: ({ row }) => (
                    <div className="flex flex-col text-xs">
                        <span>{row.original.contactName ?? '—'}</span>
                        <span className="font-mono text-[11px] tabular-nums text-gray-500">
                            {row.original.phone ?? '—'}
                        </span>
                    </div>
                ),
            },
            {
                accessorKey: 'status',
                header: 'Status',
                cell: ({ row }) => (
                    <StatusPill
                        status={mapMasterStatusPill(row.original.status)}
                        code={row.original.status}
                    />
                ),
            },
            {
                id: 'actions',
                header: 'Actions',
                enableSorting: false,
                cell: ({ row }) => {
                    const supplier = row.original
                    const hasDeps =
                        (supplier._count?.receivingSuppliers ?? 0) > 0 ||
                        (supplier._count?.rmProcurementPlans ?? 0) > 0
                    return (
                        <div className="flex items-center gap-2">
                            {canWrite && (
                                <>
                                    <IconActionButton
                                        icon={<PiPencilSimpleDuotone />}
                                        label="Edit Supplier"
                                        tone="neutral"
                                        onClick={() =>
                                            openEditSupplierDrawer(supplier)
                                        }
                                    />
                                    <IconActionButton
                                        icon={<PiTrashDuotone />}
                                        label="Delete Supplier"
                                        tone="danger"
                                        disabled={hasDeps}
                                        onClick={() =>
                                            requestDeleteSupplier(supplier)
                                        }
                                    />
                                </>
                            )}
                        </div>
                    )
                },
            },
        ],
        [canWrite],
    )

    return (
        <>
            <div
                className={
                    printingSo
                        ? 'no-print mx-auto w-full min-w-0 max-w-[1440px] space-y-5'
                        : 'mx-auto w-full min-w-0 max-w-[1440px] space-y-5'
                }
            >
                {/* Compact Icon-First Header */}
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <span
                            aria-hidden="true"
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-subtle text-2xl text-primary"
                        >
                            <PiShoppingCartSimpleDuotone />
                        </span>
                        <div>
                            <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">
                                Purchase &amp; Sales Orders
                            </h3>
                            <p className="font-mono text-xs uppercase tracking-wider text-gray-500">
                                SO Fulfillment · Customers · Suppliers
                            </p>
                        </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        <IconActionButton
                            icon={<PiArrowsClockwiseDuotone />}
                            label="Refresh"
                            onClick={() => void loadAll()}
                        />
                        {canWrite && (
                            <>
                                <Button
                                    size="sm"
                                    variant="default"
                                    icon={
                                        <PiBuildingsDuotone aria-hidden="true" />
                                    }
                                    onClick={openCreateCustomerDrawer}
                                >
                                    + Customer
                                </Button>
                                <Button
                                    size="sm"
                                    variant="default"
                                    icon={<PiTruckDuotone aria-hidden="true" />}
                                    onClick={openCreateSupplierDrawer}
                                >
                                    + Supplier
                                </Button>
                                <Button
                                    size="sm"
                                    variant="solid"
                                    icon={
                                        <PiPlusCircleDuotone aria-hidden="true" />
                                    }
                                    onClick={openCreateSoDrawer}
                                >
                                    + SO
                                </Button>
                            </>
                        )}
                    </div>
                </div>

                {pageError && (
                    <Alert showIcon type="danger">
                        {pageError}
                    </Alert>
                )}
                {actionMessage && (
                    <Alert
                        showIcon
                        type="success"
                        customIcon={<PiCheckCircleDuotone />}
                    >
                        {actionMessage}
                    </Alert>
                )}

                {/* 4-Card KPI Strip */}
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                    <KpiMetricCard
                        icon={<PiShoppingCartSimpleDuotone />}
                        label="Open SOs"
                        value={kpiMetrics.openCount}
                        unit="orders"
                        tone="primary"
                    />
                    <KpiMetricCard
                        icon={<PiPackageDuotone />}
                        label="Ordered"
                        value={formatKg(kpiMetrics.totalOrderedKg)}
                        unit="kg"
                        tone="neutral"
                    />
                    <KpiMetricCard
                        icon={<PiCheckCircleDuotone />}
                        label="Delivered"
                        value={formatKg(kpiMetrics.totalDeliveredKg)}
                        unit="kg"
                        tone="success"
                    />
                    <KpiMetricCard
                        icon={<PiScalesDuotone />}
                        label="Variance"
                        value={formatKg(kpiMetrics.totalVarianceKg)}
                        unit="kg"
                        tone={
                            kpiMetrics.totalVarianceKg > 0
                                ? 'warning'
                                : 'success'
                        }
                    />
                </div>

                {/* 3 Tabs: Sales Orders, Customers, Suppliers */}
                <Tabs value={activeTab} onChange={(val) => setActiveTab(val)}>
                    <Tabs.TabList>
                        <Tabs.TabNav
                            value="sales-orders"
                            icon={
                                <PiShoppingCartSimpleDuotone aria-hidden="true" />
                            }
                        >
                            Sales Orders ({salesOrders.length})
                        </Tabs.TabNav>
                        <Tabs.TabNav
                            value="customers"
                            icon={<PiBuildingsDuotone aria-hidden="true" />}
                        >
                            Customers ({customers.length})
                        </Tabs.TabNav>
                        <Tabs.TabNav
                            value="suppliers"
                            icon={<PiTruckDuotone aria-hidden="true" />}
                        >
                            Suppliers ({suppliers.length})
                        </Tabs.TabNav>
                    </Tabs.TabList>

                    <div className="mt-4">
                        <Tabs.TabContent value="sales-orders">
                            <ErpDataTable
                                data={salesOrders}
                                columns={salesOrderColumns}
                                searchPlaceholder="Search SO-, PO-, CUS-..."
                                emptyLabel={
                                    loading
                                        ? 'Loading sales orders...'
                                        : 'No sales orders'
                                }
                            />
                        </Tabs.TabContent>

                        <Tabs.TabContent value="customers">
                            <ErpDataTable
                                data={customers}
                                columns={customerColumns}
                                searchPlaceholder="Search CUS-, name, tax ID..."
                                emptyLabel={
                                    loading
                                        ? 'Loading customers...'
                                        : 'No customers'
                                }
                            />
                        </Tabs.TabContent>

                        <Tabs.TabContent value="suppliers">
                            <ErpDataTable
                                data={suppliers}
                                columns={supplierColumns}
                                searchPlaceholder="Search TH-, province, alias..."
                                emptyLabel={
                                    loading
                                        ? 'Loading suppliers...'
                                        : 'No suppliers'
                                }
                            />
                        </Tabs.TabContent>
                    </div>
                </Tabs>
            </div>

            {/* Create / Edit Sales Order Drawer */}
            <CrudSlideDrawer
                open={soDrawerOpen}
                title={
                    editingSo
                        ? `Edit ${editingSo.soNumber}`
                        : 'New Sales Order'
                }
                icon={<PiShoppingCartSimpleDuotone />}
                width={640}
                submitting={soSubmitting}
                submitLabel={editingSo ? 'Review & Save' : 'Create SO'}
                onClose={() => setSoDrawerOpen(false)}
                onSubmit={handleSoDrawerSubmit}
            >
                <Form className="space-y-4">
                    {soFormError && (
                        <Alert showIcon type="danger">
                            {soFormError}
                        </Alert>
                    )}

                    <FormItem label="Customer">
                        <Select<SelectOption>
                            options={customerOptions}
                            value={
                                customerOptions.find(
                                    (o) => o.value === soCustomerCode,
                                ) ?? null
                            }
                            onChange={(opt) =>
                                opt && setSoCustomerCode(opt.value)
                            }
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormItem label="Order Date">
                            <Input
                                type="date"
                                className="font-mono tabular-nums"
                                value={soOrderDate}
                                onChange={(e) => setSoOrderDate(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Target Delivery">
                            <Input
                                type="date"
                                className="font-mono tabular-nums"
                                value={soTargetDeliveryDate}
                                onChange={(e) =>
                                    setSoTargetDeliveryDate(e.target.value)
                                }
                            />
                        </FormItem>
                        <FormItem label="Status">
                            <Select<SelectOption>
                                options={SO_STATUS_OPTIONS}
                                value={SO_STATUS_OPTIONS.find(
                                    (o) => o.value === soStatus,
                                )}
                                onChange={(opt) =>
                                    opt &&
                                    setSoStatus(opt.value as SalesOrderStatus)
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Customer PO Ref">
                        <Input
                            className="font-mono"
                            value={soCustomerPoRef}
                            placeholder="e.g. PO-2026-001"
                            onChange={(e) => setSoCustomerPoRef(e.target.value)}
                        />
                    </FormItem>

                    {/* Sales Order Lines */}
                    <div className="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                        <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-gray-600 dark:text-gray-300">
                                Order Lines ({soLinesDraft.length})
                            </span>
                            <Button
                                type="button"
                                size="xs"
                                variant="default"
                                icon={<PiPlusCircleDuotone aria-hidden="true" />}
                                onClick={() =>
                                    setSoLinesDraft((prev) => [
                                        ...prev,
                                        {
                                            productSku:
                                                products[0]?.sku ?? 'TALLOW',
                                            kg: '1000',
                                            unitPrice: '35',
                                        },
                                    ])
                                }
                            >
                                + Line
                            </Button>
                        </div>

                        <div className="space-y-2">
                            {soLinesDraft.map((line, index) => (
                                <div
                                    key={index}
                                    className="grid grid-cols-1 items-end gap-2 rounded-lg border border-gray-100 bg-gray-50 p-2.5 dark:border-gray-700 dark:bg-gray-900 sm:grid-cols-12 sm:p-2"
                                >
                                    <div className="sm:col-span-5">
                                        <label className="mb-1 block text-[11px] font-semibold text-gray-500">
                                            Product SKU
                                        </label>
                                        <Select<SelectOption>
                                            size="sm"
                                            options={productOptions}
                                            value={
                                                productOptions.find(
                                                    (o) =>
                                                        o.value ===
                                                        line.productSku,
                                                ) ?? productOptions[0]
                                            }
                                            onChange={(opt) =>
                                                opt &&
                                                setSoLinesDraft((prev) =>
                                                    prev.map((row, idx) =>
                                                        idx === index
                                                            ? {
                                                                  ...row,
                                                                  productSku:
                                                                      opt.value,
                                                              }
                                                            : row,
                                                    ),
                                                )
                                            }
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="mb-1 block text-[11px] font-semibold text-gray-500">
                                            Qty (kg)
                                        </label>
                                        <Input
                                            size="sm"
                                            type="number"
                                            step="0.001"
                                            className="font-mono tabular-nums"
                                            value={line.kg}
                                            onChange={(e) =>
                                                setSoLinesDraft((prev) =>
                                                    prev.map((row, idx) =>
                                                        idx === index
                                                            ? {
                                                                  ...row,
                                                                  kg: e.target
                                                                      .value,
                                                              }
                                                            : row,
                                                    ),
                                                )
                                            }
                                        />
                                    </div>
                                    <div className="sm:col-span-3">
                                        <label className="mb-1 block text-[11px] font-semibold text-gray-500">
                                            Price / kg
                                        </label>
                                        <Input
                                            size="sm"
                                            type="number"
                                            step="0.01"
                                            className="font-mono tabular-nums"
                                            value={line.unitPrice}
                                            onChange={(e) =>
                                                setSoLinesDraft((prev) =>
                                                    prev.map((row, idx) =>
                                                        idx === index
                                                            ? {
                                                                  ...row,
                                                                  unitPrice:
                                                                      e.target
                                                                          .value,
                                                              }
                                                            : row,
                                                    ),
                                                )
                                            }
                                        />
                                    </div>
                                    <div className="flex justify-end sm:col-span-1">
                                        <IconActionButton
                                            icon={<PiTrashDuotone />}
                                            label="Remove Line"
                                            tone="danger"
                                            disabled={soLinesDraft.length <= 1}
                                            onClick={() =>
                                                setSoLinesDraft((prev) =>
                                                    prev.filter(
                                                        (_, idx) =>
                                                            idx !== index,
                                                    ),
                                                )
                                            }
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="flex items-center justify-between border-t border-gray-200 pt-2 font-mono text-xs tabular-nums dark:border-gray-700">
                            <span className="text-gray-500">
                                Total: <strong>{formatKg(draftSoTotals.totalKg)} kg</strong>
                            </span>
                            <span className="font-bold text-gray-900 dark:text-gray-100">
                                {formatMoney(draftSoTotals.totalAmount)} THB
                            </span>
                        </div>
                    </div>
                </Form>
            </CrudSlideDrawer>

            {/* Create / Edit Customer Drawer */}
            <CrudSlideDrawer
                open={custDrawerOpen}
                title={
                    editingCustomer
                        ? `Edit ${editingCustomer.code}`
                        : 'New Customer'
                }
                icon={<PiBuildingsDuotone />}
                width={520}
                submitting={custSubmitting}
                submitLabel={
                    editingCustomer ? 'Review & Save' : 'Create Customer'
                }
                onClose={() => setCustDrawerOpen(false)}
                onSubmit={handleCustomerDrawerSubmit}
            >
                <Form className="space-y-4">
                    {custFormError && (
                        <Alert showIcon type="danger">
                            {custFormError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Customer Code (CUS-NNN)">
                            <Input
                                className="font-mono uppercase"
                                value={custCode}
                                disabled={Boolean(editingCustomer)}
                                placeholder="Auto-generated if blank"
                                onChange={(e) => setCustCode(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Status">
                            <Select<SelectOption>
                                options={MASTER_STATUS_OPTIONS}
                                value={MASTER_STATUS_OPTIONS.find(
                                    (o) => o.value === custStatus,
                                )}
                                onChange={(opt) =>
                                    opt &&
                                    setCustStatus(opt.value as MasterStatus)
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Company Name">
                        <Input
                            value={custName}
                            placeholder="Customer company name"
                            onChange={(e) => setCustName(e.target.value)}
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Tax ID">
                            <Input
                                className="font-mono tabular-nums"
                                value={custTaxId}
                                placeholder="13-digit Tax ID"
                                onChange={(e) => setCustTaxId(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Contact Name">
                            <Input
                                value={custContactName}
                                placeholder="Contact person"
                                onChange={(e) =>
                                    setCustContactName(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Phone">
                            <Input
                                className="font-mono tabular-nums"
                                value={custPhone}
                                placeholder="02-xxx-xxxx"
                                onChange={(e) => setCustPhone(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Email">
                            <Input
                                type="email"
                                value={custEmail}
                                placeholder="contact@company.co.th"
                                onChange={(e) => setCustEmail(e.target.value)}
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Address">
                        <Input
                            textArea
                            rows={2}
                            value={custAddress}
                            placeholder="Billing / delivery address"
                            onChange={(e) => setCustAddress(e.target.value)}
                        />
                    </FormItem>
                </Form>
            </CrudSlideDrawer>

            {/* Create / Edit Supplier Drawer */}
            <CrudSlideDrawer
                open={supDrawerOpen}
                title={
                    editingSupplier
                        ? `Edit ${editingSupplier.code}`
                        : 'New Supplier'
                }
                icon={<PiTruckDuotone />}
                width={540}
                submitting={supSubmitting}
                submitLabel={
                    editingSupplier ? 'Review & Save' : 'Create Supplier'
                }
                onClose={() => setSupDrawerOpen(false)}
                onSubmit={handleSupplierDrawerSubmit}
            >
                <Form className="space-y-4">
                    {supFormError && (
                        <Alert showIcon type="danger">
                            {supFormError}
                        </Alert>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Supplier Code (TH-XXX)">
                            <Input
                                className="font-mono uppercase"
                                value={supCode}
                                disabled={Boolean(editingSupplier)}
                                placeholder="e.g. TH-MYC"
                                onChange={(e) => setSupCode(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Status">
                            <Select<SelectOption>
                                options={MASTER_STATUS_OPTIONS}
                                value={MASTER_STATUS_OPTIONS.find(
                                    (o) => o.value === supStatus,
                                )}
                                onChange={(opt) =>
                                    opt &&
                                    setSupStatus(opt.value as MasterStatus)
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Supplier Name">
                        <Input
                            value={supName}
                            placeholder="Supplier / slaughterhouse name"
                            onChange={(e) => setSupName(e.target.value)}
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Province">
                            <Input
                                value={supProvince}
                                placeholder="e.g. Nakhon Pathom"
                                onChange={(e) => setSupProvince(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Buyer Name">
                            <Input
                                value={supBuyerName}
                                placeholder="Assigned buyer"
                                onChange={(e) =>
                                    setSupBuyerName(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Aliases (Comma-separated)">
                        <Input
                            value={supAliases}
                            placeholder="Branch A, Branch B"
                            onChange={(e) => setSupAliases(e.target.value)}
                        />
                    </FormItem>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Tax ID">
                            <Input
                                className="font-mono tabular-nums"
                                value={supTaxId}
                                onChange={(e) => setSupTaxId(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Contact Name">
                            <Input
                                value={supContactName}
                                onChange={(e) =>
                                    setSupContactName(e.target.value)
                                }
                            />
                        </FormItem>
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormItem label="Phone">
                            <Input
                                className="font-mono tabular-nums"
                                value={supPhone}
                                onChange={(e) => setSupPhone(e.target.value)}
                            />
                        </FormItem>
                        <FormItem label="Email">
                            <Input
                                type="email"
                                value={supEmail}
                                onChange={(e) => setSupEmail(e.target.value)}
                            />
                        </FormItem>
                    </div>

                    <FormItem label="Address">
                        <Input
                            textArea
                            rows={2}
                            value={supAddress}
                            onChange={(e) => setSupAddress(e.target.value)}
                        />
                    </FormItem>
                </Form>
            </CrudSlideDrawer>

            {/* A4 Printable Sales Order Confirmation Modal */}
            {printingSo && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={`Sales Order Confirmation ${printingSo.soNumber}`}
                    className="fixed inset-0 z-50 overflow-y-auto bg-gray-900/60 p-4 print:static print:inset-auto print:overflow-visible print:bg-white print:p-0"
                >
                    <PrintA4Frame
                        docTitle={`SALES ORDER CONFIRMATION · ${printingSo.soNumber}`}
                        subtitle="MOTO-FOOD CO., LTD. · Tallow & Crackling ERP"
                        actions={
                            <IconActionButton
                                icon={<PiXDuotone />}
                                label="Close Print Preview"
                                tone="neutral"
                                onClick={() => setPrintingSo(null)}
                            />
                        }
                    >
                        <div className="space-y-5 text-xs text-gray-800">
                            <div className="grid grid-cols-1 gap-4 rounded-lg border border-gray-200 p-4 sm:grid-cols-2 print:grid-cols-2">
                                <div>
                                    <div className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                        Customer
                                    </div>
                                    <div className="mt-1 font-mono text-sm font-bold text-gray-900">
                                        {printingSo.customerCode}
                                    </div>
                                    <div className="font-semibold text-gray-900">
                                        {printingSo.customer?.name ?? '—'}
                                    </div>
                                    {printingSo.customer?.taxId && (
                                        <div className="font-mono text-[11px] tabular-nums text-gray-600">
                                            Tax ID: {printingSo.customer.taxId}
                                        </div>
                                    )}
                                    {printingSo.customer?.address && (
                                        <div className="mt-1 text-gray-600">
                                            {printingSo.customer.address}
                                        </div>
                                    )}
                                    {(printingSo.customer?.contactName ||
                                        printingSo.customer?.phone) && (
                                        <div className="mt-1 text-gray-600">
                                            {printingSo.customer?.contactName ??
                                                ''}{' '}
                                            {printingSo.customer?.phone
                                                ? `· ${printingSo.customer.phone}`
                                                : ''}
                                        </div>
                                    )}
                                </div>

                                <div className="space-y-1.5 text-right font-mono tabular-nums">
                                    <div>
                                        <span className="text-gray-500">
                                            SO Number:{' '}
                                        </span>
                                        <span className="font-bold text-gray-900">
                                            {printingSo.soNumber}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-gray-500">
                                            Order Date:{' '}
                                        </span>
                                        <span>
                                            {formatDateIso(
                                                printingSo.orderDate,
                                            )}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-gray-500">
                                            Target Delivery:{' '}
                                        </span>
                                        <span>
                                            {formatDateIso(
                                                printingSo.targetDeliveryDate,
                                            )}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-gray-500">
                                            Customer PO:{' '}
                                        </span>
                                        <span>
                                            {printingSo.customerPoRef ?? '—'}
                                        </span>
                                    </div>
                                    <div>
                                        <span className="text-gray-500">
                                            Status:{' '}
                                        </span>
                                        <span className="font-bold">
                                            {printingSo.status}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            <div className="overflow-x-auto">
                            <table className="w-full min-w-[560px] border-collapse border border-gray-300 text-xs">
                                <thead>
                                    <tr className="bg-gray-100 text-left">
                                        <th className="border border-gray-300 px-3 py-2">
                                            #
                                        </th>
                                        <th className="border border-gray-300 px-3 py-2">
                                            Product SKU
                                        </th>
                                        <th className="border border-gray-300 px-3 py-2">
                                            Description
                                        </th>
                                        <th className="border border-gray-300 px-3 py-2 text-right">
                                            Qty (kg)
                                        </th>
                                        <th className="border border-gray-300 px-3 py-2 text-right">
                                            Unit Price (THB)
                                        </th>
                                        <th className="border border-gray-300 px-3 py-2 text-right">
                                            Amount (THB)
                                        </th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {printingSo.lines.map((line, idx) => {
                                        const kg = Number(line.kg ?? 0)
                                        const price = Number(
                                            line.unitPrice ?? 0,
                                        )
                                        const amount = kg * price
                                        return (
                                            <tr key={`${line.productSku}-${idx}`}>
                                                <td className="border border-gray-300 px-3 py-2 font-mono tabular-nums">
                                                    {idx + 1}
                                                </td>
                                                <td className="border border-gray-300 px-3 py-2 font-mono font-semibold">
                                                    {line.productSku}
                                                </td>
                                                <td className="border border-gray-300 px-3 py-2">
                                                    {line.product?.name ??
                                                        line.productSku}
                                                </td>
                                                <td className="border border-gray-300 px-3 py-2 text-right font-mono tabular-nums">
                                                    {formatKg(kg)}
                                                </td>
                                                <td className="border border-gray-300 px-3 py-2 text-right font-mono tabular-nums">
                                                    {formatMoney(price)}
                                                </td>
                                                <td className="border border-gray-300 px-3 py-2 text-right font-mono font-semibold tabular-nums">
                                                    {formatMoney(amount)}
                                                </td>
                                            </tr>
                                        )
                                    })}
                                </tbody>
                                <tfoot>
                                    <tr className="bg-gray-50 font-bold">
                                        <td
                                            colSpan={3}
                                            className="border border-gray-300 px-3 py-2 text-right"
                                        >
                                            Total Ordered / Grand Total
                                        </td>
                                        <td className="border border-gray-300 px-3 py-2 text-right font-mono tabular-nums">
                                            {formatKg(printingSo.orderedKg)} kg
                                        </td>
                                        <td className="border border-gray-300 px-3 py-2" />
                                        <td className="border border-gray-300 px-3 py-2 text-right font-mono tabular-nums">
                                            {formatMoney(
                                                printingSo.totalAmount ??
                                                    printingSo.lines.reduce(
                                                        (s, l) =>
                                                            s +
                                                            Number(l.kg) *
                                                                Number(
                                                                    l.unitPrice,
                                                                ),
                                                        0,
                                                    ),
                                            )}{' '}
                                            THB
                                        </td>
                                    </tr>
                                </tfoot>
                            </table>
                            </div>

                            <div className="grid grid-cols-1 gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono tabular-nums sm:grid-cols-3 print:grid-cols-3">
                                <div>
                                    <span className="text-gray-500">
                                        Ordered:{' '}
                                    </span>
                                    <strong>
                                        {formatKg(printingSo.orderedKg)} kg
                                    </strong>
                                </div>
                                <div>
                                    <span className="text-gray-500">
                                        Delivered:{' '}
                                    </span>
                                    <strong>
                                        {formatKg(printingSo.deliveredKg)} kg
                                    </strong>
                                </div>
                                <div>
                                    <span className="text-gray-500">
                                        Variance:{' '}
                                    </span>
                                    <strong>
                                        {formatKg(printingSo.varianceKg)} kg
                                    </strong>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 gap-6 pt-8 text-center sm:grid-cols-3 print:grid-cols-3">
                                <div className="border-t border-gray-400 pt-2">
                                    Prepared By (Purchase)
                                </div>
                                <div className="border-t border-gray-400 pt-2">
                                    Approved By
                                </div>
                                <div className="border-t border-gray-400 pt-2">
                                    Customer Acceptance
                                </div>
                            </div>
                        </div>
                    </PrintA4Frame>
                </div>
            )}

            {/* Mandatory Audit Reason Dialog for Edit / Delete */}
            <AuditReasonDialog
                open={Boolean(auditDialog)}
                title={auditDialog?.title ?? 'Confirm Action'}
                confirmLabel={auditDialog?.confirmLabel ?? 'Confirm'}
                submitting={auditSubmitting}
                onCancel={() => {
                    if (!auditSubmitting) {
                        setAuditDialog(null)
                    }
                }}
                onConfirm={(reason) => {
                    if (!auditDialog) return
                    setAuditSubmitting(true)
                    void auditDialog.onConfirm(reason).finally(() => {
                        setAuditSubmitting(false)
                    })
                }}
            />
        </>
    )
}
