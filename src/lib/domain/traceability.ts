import type { PrismaClient, Role } from '@prisma/client'
import { ForbiddenError } from '@/lib/api/response'
import { DomainError, round3 } from '@/lib/domain/fifo'

export type TraceDirection = 'BACKWARD' | 'FORWARD'

export type TraceStage =
    | 'SUPPLIER'
    | 'RECEIVING'
    | 'REQUISITION'
    | 'BATCH'
    | 'FINISH_GOOD'
    | 'CONSOLIDATION'
    | 'CRACKLING'
    | 'PACKAGING'
    | 'DELIVERY'
    | 'SALES_ORDER'
    | 'CUSTOMER'

export interface TraceNode {
    id: string
    stage: TraceStage
    code: string
    label: string
    timestamp: string | null
    kg?: number | null
    status?: string | null
    meta?: Record<string, unknown>
}

export interface TraceEdge {
    id: string
    from: string
    to: string
    stage: string
    kg?: number | null
    at?: string | null
    label?: string
}

export interface TraceGraph {
    direction: TraceDirection
    rootKey: string
    scopedToRole: Role | 'ALL'
    scopeMode: 'FULL' | 'RM_SO_ONLY'
    nodes: TraceNode[]
    edges: TraceEdge[]
    summary: {
        nodeCount: number
        edgeCount: number
        stagesPresent: TraceStage[]
        timeValid: boolean
        earliestAt: string | null
        latestAt: string | null
    }
}

export interface TraceSearchMatch {
    code: string
    stage: TraceStage
    label: string
    recommendedDirection: TraceDirection
    timestamp: string | null
    subtitle?: string
}

export interface TraceSearchResult {
    query: string
    scopedToRole: Role | 'ALL'
    scopeMode: 'FULL' | 'RM_SO_ONLY'
    matches: TraceSearchMatch[]
}

export interface TraceOptions {
    role?: Role
}

const PURCHASE_ALLOWED_STAGES = new Set<TraceStage>([
    'SUPPLIER',
    'RECEIVING',
    'SALES_ORDER',
    'CUSTOMER',
])

const INTERNAL_PROD_QA_PREFIXES = ['BT-', 'FG-', 'RQ-', 'CL-', 'CK-', 'PK-']

function isPurchaseRole(role?: Role): boolean {
    return role === 'PURCHASE'
}

function assertPurchaseKeyAllowed(key: string, role?: Role): void {
    if (!isPurchaseRole(role)) {
        return
    }
    const upper = key.trim().toUpperCase()
    if (INTERNAL_PROD_QA_PREFIXES.some((prefix) => upper.startsWith(prefix))) {
        throw new ForbiddenError(
            'PURCHASE role is restricted to RM-SO traceability (Supplier, Receiving, SalesOrder, Customer)',
        )
    }
}

function toIso(date: Date | string | null | undefined): string | null {
    if (!date) {
        return null
    }
    const parsed = date instanceof Date ? date : new Date(date)
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString()
}

function fgLotFromBatch(batchNo: string): string {
    return batchNo.startsWith('FG-') ? batchNo : `FG-${batchNo}`
}

function batchFromFgLot(lotNo: string): string {
    return lotNo.startsWith('FG-') ? lotNo.slice(3) : lotNo
}

class TraceGraphBuilder {
    private readonly nodeMap = new Map<string, TraceNode>()
    private readonly edgeMap = new Map<string, TraceEdge>()

    addNode(node: TraceNode): void {
        if (!this.nodeMap.has(node.id)) {
            this.nodeMap.set(node.id, node)
        }
    }

    addEdge(edge: Omit<TraceEdge, 'id'>): void {
        const id = `${edge.from}->${edge.to}:${edge.stage}`
        if (!this.edgeMap.has(id)) {
            this.edgeMap.set(id, { id, ...edge })
        }
    }

    getNodes(): TraceNode[] {
        return Array.from(this.nodeMap.values())
    }

    getEdges(): TraceEdge[] {
        return Array.from(this.edgeMap.values())
    }

    build(
        direction: TraceDirection,
        rootKey: string,
        role?: Role,
    ): TraceGraph {
        const nodes = this.getNodes()
        const edges = this.getEdges()
        const stagesPresent = Array.from(new Set(nodes.map((n) => n.stage)))

        const timestamps = nodes
            .map((n) => n.timestamp)
            .filter((ts): ts is string => Boolean(ts))
            .sort()

        const timeValid = this.checkChronology(edges)

        return {
            direction,
            rootKey,
            scopedToRole: role ?? 'ALL',
            scopeMode: isPurchaseRole(role) ? 'RM_SO_ONLY' : 'FULL',
            nodes,
            edges,
            summary: {
                nodeCount: nodes.length,
                edgeCount: edges.length,
                stagesPresent,
                timeValid,
                earliestAt: timestamps[0] ?? null,
                latestAt: timestamps[timestamps.length - 1] ?? null,
            },
        }
    }

    private checkChronology(edges: TraceEdge[]): boolean {
        for (const edge of edges) {
            const fromNode = this.nodeMap.get(edge.from)
            const toNode = this.nodeMap.get(edge.to)
            if (!fromNode?.timestamp || !toNode?.timestamp) {
                continue
            }
            if (
                fromNode.stage === 'DELIVERY' &&
                toNode.stage === 'SALES_ORDER'
            ) {
                // SalesOrder is created before Delivery, so skip forward-edge inversion here
                continue
            }
            if (
                new Date(toNode.timestamp).getTime() <
                new Date(fromNode.timestamp).getTime()
            ) {
                return false
            }
        }
        return true
    }
}

/**
 * Projects a full traceability graph to strictly RM-SO nodes (`SUPPLIER`, `RECEIVING`,
 * `SALES_ORDER`, `CUSTOMER`) for `PURCHASE` role without exposing internal Production/QA metrics.
 */
function projectGraphForPurchase(
    direction: TraceDirection,
    rootKey: string,
    fullNodes: TraceNode[],
    fullEdges: TraceEdge[],
    role: Role,
): TraceGraph {
    const allowedBuilder = new TraceGraphBuilder()
    const nodeById = new Map(fullNodes.map((n) => [n.id, n]))

    const supplierNodes: TraceNode[] = []
    const receivingNodes: TraceNode[] = []
    const soNodes: TraceNode[] = []
    const customerNodes: TraceNode[] = []

    for (const node of fullNodes) {
        if (!PURCHASE_ALLOWED_STAGES.has(node.stage)) {
            continue
        }
        const sanitized: TraceNode = {
            id: node.id,
            stage: node.stage,
            code: node.code,
            label: node.label,
            timestamp: node.timestamp,
            ...(node.kg !== undefined ? { kg: node.kg } : {}),
            ...(node.status !== undefined ? { status: node.status } : {}),
            ...(node.stage === 'SUPPLIER' && node.meta?.province
                ? { meta: { province: node.meta.province } }
                : node.stage === 'RECEIVING' && node.meta?.rawMaterialSku
                  ? { meta: { rawMaterialSku: node.meta.rawMaterialSku } }
                  : node.stage === 'SALES_ORDER' && node.meta?.customerPoRef
                    ? { meta: { customerPoRef: node.meta.customerPoRef } }
                    : {}),
        }
        allowedBuilder.addNode(sanitized)
        if (node.stage === 'SUPPLIER') supplierNodes.push(sanitized)
        if (node.stage === 'RECEIVING') receivingNodes.push(sanitized)
        if (node.stage === 'SALES_ORDER') soNodes.push(sanitized)
        if (node.stage === 'CUSTOMER') customerNodes.push(sanitized)
    }

    // Preserve Supplier -> Receiving edges
    for (const edge of fullEdges) {
        const from = nodeById.get(edge.from)
        const to = nodeById.get(edge.to)
        if (
            from &&
            to &&
            PURCHASE_ALLOWED_STAGES.has(from.stage) &&
            PURCHASE_ALLOWED_STAGES.has(to.stage)
        ) {
            allowedBuilder.addEdge({
                from: from.id,
                to: to.id,
                stage: edge.stage,
                ...(edge.kg !== undefined ? { kg: edge.kg } : {}),
                ...(edge.at !== undefined ? { at: edge.at } : {}),
            })
        }
    }

    // Add direct RM -> SO (or RM -> Customer) links without exposing Batch/CL/PK intermediaries
    for (const rmNode of receivingNodes) {
        if (soNodes.length > 0) {
            for (const soNode of soNodes) {
                allowedBuilder.addEdge({
                    from: rmNode.id,
                    to: soNode.id,
                    stage: 'RM_TO_SO_LINK',
                })
            }
        } else {
            for (const cusNode of customerNodes) {
                allowedBuilder.addEdge({
                    from: rmNode.id,
                    to: cusNode.id,
                    stage: 'RM_TO_CUSTOMER_LINK',
                })
            }
        }
    }

    // Ensure SO -> Customer links exist
    for (const soNode of soNodes) {
        const linkedCustomerCode = fullNodes.find(
            (n) =>
                n.stage === 'SALES_ORDER' &&
                n.id === soNode.id &&
                typeof n.meta?.customerCode === 'string',
        )?.meta?.customerCode as string | undefined

        if (linkedCustomerCode) {
            const cusNode = customerNodes.find(
                (c) => c.code === linkedCustomerCode,
            )
            if (cusNode) {
                allowedBuilder.addEdge({
                    from: soNode.id,
                    to: cusNode.id,
                    stage: 'SO_TO_CUSTOMER',
                })
            }
        }
    }

    void supplierNodes
    return allowedBuilder.build(direction, rootKey, role)
}

function buildLatestQaSummaryMap(
    qaRows: Array<{
        id: number
        lotNo: string
        stage: string
        inspectedAt: Date
        result: string
        ffaPct: unknown
        mcPct: unknown
        moisturePct: unknown
        retestOfId: number | null
    }>,
) {
    const byLot = new Map<string, typeof qaRows>()
    for (const row of qaRows) {
        const list = byLot.get(row.lotNo) ?? []
        list.push(row)
        byLot.set(row.lotNo, list)
    }

    const summary = new Map<
        string,
        {
            stage: string
            result: string
            ffaPct: number | null
            mcPct: number | null
            moisturePct: number | null
        }
    >()

    for (const [lotNo, rows] of byLot.entries()) {
        const sorted = [...rows].sort(
            (a, b) =>
                new Date(b.inspectedAt).getTime() -
                    new Date(a.inspectedAt).getTime() || b.id - a.id,
        )
        const superseded = new Set(
            sorted
                .map((r) => r.retestOfId)
                .filter((id): id is number => id !== null),
        )
        const eff = sorted.find((r) => !superseded.has(r.id)) ?? sorted[0]
        if (eff) {
            summary.set(lotNo, {
                stage: eff.stage,
                result: eff.result,
                ffaPct: eff.ffaPct !== null ? Number(eff.ffaPct) : null,
                mcPct: eff.mcPct !== null ? Number(eff.mcPct) : null,
                moisturePct:
                    eff.moisturePct !== null ? Number(eff.moisturePct) : null,
            })
        }
    }

    return summary
}

/**
 * Traces backward from a downstream document/lot (`DN-`, `PK-`, `CL-`, `CK-`, `SO-`, `BT-`, `FG-BT-`)
 * all the way to `RM` lots and `Supplier`s.
 */
export async function traceBackward(
    prisma: PrismaClient,
    rawKey: string,
    options: TraceOptions = {},
): Promise<TraceGraph> {
    const key = rawKey.trim()
    if (!key) {
        throw new DomainError(400, 'INVALID_INPUT', 'Trace key is required')
    }
    assertPurchaseKeyAllowed(key, options.role)

    const builder = new TraceGraphBuilder()
    const upper = key.toUpperCase()

    let deliveryIds: string[] = []
    let packageIds: string[] = []
    let clIds: string[] = []
    let ckIds: string[] = []
    let directBatchIds: string[] = []

    if (upper.startsWith('DN-')) {
        const delivery = await prisma.delivery.findUnique({
            where: { deliveryNo: key },
        })
        if (!delivery) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `Delivery ${key} not found`,
                { key },
            )
        }
        deliveryIds = [delivery.deliveryNo]
    } else if (upper.startsWith('SO-')) {
        const so = await prisma.salesOrder.findUnique({
            where: { soNumber: key },
        })
        if (!so) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `SalesOrder ${key} not found`,
                { key },
            )
        }
        const allDeliveries = await prisma.delivery.findMany({
            where: { soNumber: key },
        })
        deliveryIds = allDeliveries
            .filter((d) => d.soNumber === key)
            .map((d) => d.deliveryNo)

        builder.addNode({
            id: `SALES_ORDER:${so.soNumber}`,
            stage: 'SALES_ORDER',
            code: so.soNumber,
            label: `Sales Order ${so.soNumber}`,
            timestamp: toIso(so.orderDate),
            status: so.status,
            meta: {
                customerCode: so.customerCode,
                customerPoRef: so.customerPoRef,
            },
        })
        const cust = await prisma.customer.findUnique({
            where: { code: so.customerCode },
        })
        if (cust) {
            builder.addNode({
                id: `CUSTOMER:${cust.code}`,
                stage: 'CUSTOMER',
                code: cust.code,
                label: cust.name,
                timestamp: toIso(so.orderDate),
                status: cust.status,
            })
            builder.addEdge({
                from: `SALES_ORDER:${so.soNumber}`,
                to: `CUSTOMER:${cust.code}`,
                stage: 'SO_TO_CUSTOMER',
            })
        }
    } else if (upper.startsWith('PK-')) {
        const pkg = await prisma.packaging.findUnique({
            where: { packageNo: key },
        })
        if (!pkg) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `Package ${key} not found`,
                { key },
            )
        }
        packageIds = [pkg.packageNo]
    } else if (upper.startsWith('CL-')) {
        const cl = await prisma.consolidation.findUnique({
            where: { clLotNo: key },
        })
        if (!cl) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `Consolidation ${key} not found`,
                { key },
            )
        }
        clIds = [cl.clLotNo]
    } else if (upper.startsWith('CK-')) {
        const ck = await prisma.cracklingLot.findUnique({
            where: { ckLotNo: key },
        })
        if (!ck) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `CracklingLot ${key} not found`,
                { key },
            )
        }
        ckIds = [ck.ckLotNo]
    } else if (upper.startsWith('FG-') || upper.startsWith('BT-')) {
        const batchNo = batchFromFgLot(key)
        const batch = await prisma.batch.findUnique({
            where: { batchNo },
        })
        if (!batch) {
            throw new DomainError(404, 'NOT_FOUND', `Batch ${batchNo} not found`, {
                key,
            })
        }
        directBatchIds = [batch.batchNo]
    } else {
        throw new DomainError(
            404,
            'NOT_FOUND',
            `Unsupported or unknown backward trace key: ${key}`,
            { key },
        )
    }

    // Load Deliveries + Items + SalesOrders + Customers
    if (deliveryIds.length > 0) {
        const deliverySet = new Set(deliveryIds)
        const [allDeliveries, allDeliveryItems, allSos, allCustomers] =
            await Promise.all([
                prisma.delivery.findMany({
                    where: { deliveryNo: { in: deliveryIds } },
                }),
                prisma.deliveryItem.findMany({
                    where: { deliveryNo: { in: deliveryIds } },
                }),
                prisma.salesOrder.findMany(),
                prisma.customer.findMany(),
            ])

        const deliveries = allDeliveries.filter((d) =>
            deliverySet.has(d.deliveryNo),
        )
        const items = allDeliveryItems.filter((i) =>
            deliverySet.has(i.deliveryNo),
        )
        const soByNo = new Map(allSos.map((s) => [s.soNumber, s]))
        const custByCode = new Map(allCustomers.map((c) => [c.code, c]))

        for (const d of deliveries) {
            const dnItems = items.filter((i) => i.deliveryNo === d.deliveryNo)
            const totalKg = round3(
                dnItems.reduce((sum, i) => sum + Number(i.kg), 0),
            )
            builder.addNode({
                id: `DELIVERY:${d.deliveryNo}`,
                stage: 'DELIVERY',
                code: d.deliveryNo,
                label: `Delivery ${d.deliveryNo}`,
                timestamp: toIso(d.dispatchedAt ?? d.deliveryDate),
                kg: totalKg,
                meta: {
                    soNumber: d.soNumber,
                    vehicleNo: d.vehicleNo,
                },
            })

            const cust = custByCode.get(d.customerCode)
            if (cust) {
                builder.addNode({
                    id: `CUSTOMER:${cust.code}`,
                    stage: 'CUSTOMER',
                    code: cust.code,
                    label: cust.name,
                    timestamp: toIso(d.dispatchedAt ?? d.deliveryDate),
                    status: cust.status,
                })
                builder.addEdge({
                    from: `DELIVERY:${d.deliveryNo}`,
                    to: `CUSTOMER:${cust.code}`,
                    stage: 'DN_TO_CUSTOMER',
                    kg: totalKg,
                    at: toIso(d.dispatchedAt ?? d.deliveryDate),
                })
            }

            if (d.soNumber) {
                const so = soByNo.get(d.soNumber)
                if (so) {
                    builder.addNode({
                        id: `SALES_ORDER:${so.soNumber}`,
                        stage: 'SALES_ORDER',
                        code: so.soNumber,
                        label: `Sales Order ${so.soNumber}`,
                        timestamp: toIso(so.orderDate),
                        status: so.status,
                        meta: {
                            customerCode: so.customerCode,
                            customerPoRef: so.customerPoRef,
                        },
                    })
                    builder.addEdge({
                        from: `DELIVERY:${d.deliveryNo}`,
                        to: `SALES_ORDER:${so.soNumber}`,
                        stage: 'DN_TO_SO',
                        kg: totalKg,
                    })
                }
            }

            for (const item of dnItems) {
                if (item.packageNo) {
                    packageIds.push(item.packageNo)
                    builder.addEdge({
                        from: `PACKAGING:${item.packageNo}`,
                        to: `DELIVERY:${d.deliveryNo}`,
                        stage: 'PK_TO_DN',
                        kg: round3(Number(item.kg)),
                        at: toIso(d.dispatchedAt ?? d.deliveryDate),
                    })
                }
                if (item.ckLotNo) {
                    ckIds.push(item.ckLotNo)
                    builder.addEdge({
                        from: `CRACKLING:${item.ckLotNo}`,
                        to: `DELIVERY:${d.deliveryNo}`,
                        stage: 'CK_TO_DN',
                        kg: round3(Number(item.kg)),
                        at: toIso(d.dispatchedAt ?? d.deliveryDate),
                    })
                }
            }
        }
    }

    // Load Packaging -> Consolidations
    packageIds = Array.from(new Set(packageIds))
    if (packageIds.length > 0) {
        const pkgSet = new Set(packageIds)
        const allPackages = await prisma.packaging.findMany({
            where: { packageNo: { in: packageIds } },
        })
        const pkgs = allPackages.filter((p) => pkgSet.has(p.packageNo))
        for (const p of pkgs) {
            builder.addNode({
                id: `PACKAGING:${p.packageNo}`,
                stage: 'PACKAGING',
                code: p.packageNo,
                label: `${p.packagingTypeCode} ${p.packageNo}`,
                timestamp: toIso(p.packagedAt),
                kg: round3(Number(p.netKg)),
                meta: {
                    tankCode: p.tankCode,
                    packagingTypeCode: p.packagingTypeCode,
                    containerNo: p.containerNo,
                },
            })
            clIds.push(p.clLotNo)
            builder.addEdge({
                from: `CONSOLIDATION:${p.clLotNo}`,
                to: `PACKAGING:${p.packageNo}`,
                stage: 'CL_TO_PK',
                kg: round3(Number(p.netKg)),
                at: toIso(p.packagedAt),
            })
        }
    }

    // Load QA Inspections for annotations
    const allQa = await prisma.qaInspection.findMany()
    const qaByLot = buildLatestQaSummaryMap(allQa)

    // Load Consolidations -> ConsolidationSources -> FG-BT
    clIds = Array.from(new Set(clIds))
    const batchIdsFromSources: string[] = [...directBatchIds]
    if (clIds.length > 0) {
        const clSet = new Set(clIds)
        const [allCls, allClSources, allTankPutAways] = await Promise.all([
            prisma.consolidation.findMany({
                where: { clLotNo: { in: clIds } },
            }),
            prisma.consolidationSource.findMany({
                where: { clLotNo: { in: clIds } },
            }),
            prisma.tankPutAway.findMany(),
        ])
        const cls = allCls.filter((c) => clSet.has(c.clLotNo))
        const clSources = allClSources.filter((s) => clSet.has(s.clLotNo))
        const tpaByLot = new Map(allTankPutAways.map((t) => [t.lotNo, t]))

        for (const cl of cls) {
            const qa = qaByLot.get(cl.clLotNo)
            builder.addNode({
                id: `CONSOLIDATION:${cl.clLotNo}`,
                stage: 'CONSOLIDATION',
                code: cl.clLotNo,
                label: `Consolidation ${cl.clLotNo}`,
                timestamp: toIso(cl.consolidatedAt),
                kg: round3(Number(cl.outputKg)),
                status: qa?.result ?? null,
                meta: {
                    destTankCode: cl.destTankCode,
                    remainingKg: round3(Number(cl.remainingKg)),
                    ...(qa ? { qa } : {}),
                },
            })
        }

        for (const src of clSources) {
            const batchNo = batchFromFgLot(src.lotNo)
            batchIdsFromSources.push(batchNo)
            const tpa = tpaByLot.get(src.lotNo)
            const fgQa = qaByLot.get(src.lotNo)

            builder.addNode({
                id: `FINISH_GOOD:${src.lotNo}`,
                stage: 'FINISH_GOOD',
                code: src.lotNo,
                label: `Finish Good ${src.lotNo}`,
                timestamp: toIso(tpa?.at),
                kg: round3(Number(src.kg)),
                status: fgQa?.result ?? null,
                meta: {
                    tankCode: src.tankCode,
                    ...(fgQa ? { qa: fgQa } : {}),
                },
            })
            builder.addEdge({
                from: `FINISH_GOOD:${src.lotNo}`,
                to: `CONSOLIDATION:${src.clLotNo}`,
                stage: 'FG_TO_CL',
                kg: round3(Number(src.kg)),
                at: toIso(tpa?.at),
            })
            builder.addEdge({
                from: `BATCH:${batchNo}`,
                to: `FINISH_GOOD:${src.lotNo}`,
                stage: 'BT_TO_FG',
                kg: round3(Number(src.kg)),
            })
        }
    }

    // Load CracklingLots -> CracklingSources -> Batches
    ckIds = Array.from(new Set(ckIds))
    if (ckIds.length > 0) {
        const ckSet = new Set(ckIds)
        const [allCks, allCkSources] = await Promise.all([
            prisma.cracklingLot.findMany({
                where: { ckLotNo: { in: ckIds } },
            }),
            prisma.cracklingSource.findMany({
                where: { ckLotNo: { in: ckIds } },
            }),
        ])
        const cks = allCks.filter((c) => ckSet.has(c.ckLotNo))
        const ckSources = allCkSources.filter((s) => ckSet.has(s.ckLotNo))

        for (const ck of cks) {
            const qa = qaByLot.get(ck.ckLotNo)
            builder.addNode({
                id: `CRACKLING:${ck.ckLotNo}`,
                stage: 'CRACKLING',
                code: ck.ckLotNo,
                label: `Crackling ${ck.ckLotNo}`,
                timestamp: toIso(ck.collectedAt),
                kg: round3(Number(ck.remainingKg)),
                status: qa?.result ?? null,
                meta: {
                    productSku: ck.productSku,
                    ...(qa ? { qa } : {}),
                },
            })
        }

        for (const src of ckSources) {
            batchIdsFromSources.push(src.batchNo)
            builder.addEdge({
                from: `BATCH:${src.batchNo}`,
                to: `CRACKLING:${src.ckLotNo}`,
                stage: 'BT_TO_CK',
                kg: round3(Number(src.kg)),
            })
        }
    }

    // Load Batches -> Requisitions -> RequisitionIssues -> Receivings -> Suppliers
    const batchIds = Array.from(new Set(batchIdsFromSources))
    if (batchIds.length > 0) {
        const batchSet = new Set(batchIds)
        const [allBatches, allFinishGoods] = await Promise.all([
            prisma.batch.findMany({
                where: { batchNo: { in: batchIds } },
            }),
            prisma.finishGood.findMany({
                where: { batchNo: { in: batchIds } },
            }),
        ])
        const batches = allBatches.filter((b) => batchSet.has(b.batchNo))
        const fgByBatch = new Map(allFinishGoods.map((f) => [f.batchNo, f]))

        const reqNos = Array.from(new Set(batches.map((b) => b.requisitionNo)))
        const reqSet = new Set(reqNos)

        const [allReqs, allIssues] = await Promise.all([
            prisma.requisition.findMany({
                where: { requisitionNo: { in: reqNos } },
            }),
            prisma.requisitionIssue.findMany({
                where: { requisitionNo: { in: reqNos } },
            }),
        ])
        const reqs = allReqs.filter((r) => reqSet.has(r.requisitionNo))
        const issues = allIssues.filter((i) => reqSet.has(i.requisitionNo))

        const rmLotNos = Array.from(new Set(issues.map((i) => i.lotNo)))
        const rmLotSet = new Set(rmLotNos)

        const [allReceivings, allRecvSuppliers, allSuppliers] =
            await Promise.all([
                prisma.receiving.findMany({
                    where: { lotNo: { in: rmLotNos } },
                }),
                prisma.receivingSupplier.findMany({
                    where: { lotNo: { in: rmLotNos } },
                }),
                prisma.supplier.findMany(),
            ])

        const receivings = allReceivings.filter((r) => rmLotSet.has(r.lotNo))
        const recvSuppliers = allRecvSuppliers.filter((rs) =>
            rmLotSet.has(rs.lotNo),
        )
        const supplierByCode = new Map(allSuppliers.map((s) => [s.code, s]))

        for (const b of batches) {
            const fg = fgByBatch.get(b.batchNo)
            builder.addNode({
                id: `BATCH:${b.batchNo}`,
                stage: 'BATCH',
                code: b.batchNo,
                label: `Batch ${b.batchNo}`,
                timestamp: toIso(b.endedAt ?? b.startedAt ?? b.batchDate),
                kg: fg ? round3(Number(fg.oilKg)) : round3(Number(b.initialOilKg)),
                status: b.isBackdated ? 'BACKDATED' : 'NORMAL',
                meta: {
                    batchType: b.batchType,
                    requisitionNo: b.requisitionNo,
                    oilKg: fg ? round3(Number(fg.oilKg)) : null,
                    cracklingKg: fg ? round3(Number(fg.cracklingKg)) : null,
                },
            })
            builder.addEdge({
                from: `REQUISITION:${b.requisitionNo}`,
                to: `BATCH:${b.batchNo}`,
                stage: 'RQ_TO_BT',
                at: toIso(b.startedAt ?? b.batchDate),
            })
        }

        for (const req of reqs) {
            builder.addNode({
                id: `REQUISITION:${req.requisitionNo}`,
                stage: 'REQUISITION',
                code: req.requisitionNo,
                label: `Requisition ${req.requisitionNo}`,
                timestamp: toIso(req.neededAt),
                kg: round3(Number(req.kg)),
                meta: { rawMaterialSku: req.rawMaterialSku },
            })
        }

        for (const iss of issues) {
            builder.addEdge({
                from: `RECEIVING:${iss.lotNo}`,
                to: `REQUISITION:${iss.requisitionNo}`,
                stage: 'RM_TO_RQ',
                kg: round3(Number(iss.kg)),
                at: toIso(iss.issuedAt),
            })
        }

        for (const rm of receivings) {
            builder.addNode({
                id: `RECEIVING:${rm.lotNo}`,
                stage: 'RECEIVING',
                code: rm.lotNo,
                label: `${rm.receivingNo} (${rm.lotNo})`,
                timestamp: toIso(rm.receivedAt),
                kg: round3(Number(rm.netKg)),
                meta: {
                    receivingNo: rm.receivingNo,
                    rawMaterialSku: rm.rawMaterialSku,
                    remainingKg: round3(Number(rm.remainingKg)),
                },
            })
        }

        for (const rs of recvSuppliers) {
            const sup = supplierByCode.get(rs.supplierCode)
            if (sup) {
                builder.addNode({
                    id: `SUPPLIER:${sup.code}`,
                    stage: 'SUPPLIER',
                    code: sup.code,
                    label: sup.name,
                    timestamp: null,
                    status: sup.status,
                    meta: { province: sup.province },
                })
                builder.addEdge({
                    from: `SUPPLIER:${sup.code}`,
                    to: `RECEIVING:${rs.lotNo}`,
                    stage: 'SUPPLIER_TO_RM',
                    kg: round3(Number(rs.billedKg)),
                })
            }
        }
    }

    if (isPurchaseRole(options.role)) {
        return projectGraphForPurchase(
            'BACKWARD',
            key,
            builder.getNodes(),
            builder.getEdges(),
            options.role!,
        )
    }

    return builder.build('BACKWARD', key, options.role)
}

/**
 * Traces forward from an upstream entity (`Supplier`, `RM-`, `RCV-`, `RQ-`, `BT-`, `CL-`, `CK-`)
 * down to `Batch`, `Consolidation`, `CracklingLot`, `Packaging`, `Delivery`, `SalesOrder`, and `Customer`.
 */
export async function traceForward(
    prisma: PrismaClient,
    rawKey: string,
    options: TraceOptions = {},
): Promise<TraceGraph> {
    const key = rawKey.trim()
    if (!key) {
        throw new DomainError(400, 'INVALID_INPUT', 'Trace key is required')
    }
    assertPurchaseKeyAllowed(key, options.role)

    const builder = new TraceGraphBuilder()
    const upper = key.toUpperCase()

    const [
        allSuppliers,
        allReceivings,
        allRecvSuppliers,
        allReqs,
        allIssues,
        allBatches,
        allFinishGoods,
        allTankPutAways,
        allCls,
        allClSources,
        allCks,
        allCkSources,
        allPackaging,
        allDeliveries,
        allDeliveryItems,
        allSos,
        allCustomers,
        allQa,
    ] = await Promise.all([
        prisma.supplier.findMany(),
        prisma.receiving.findMany(),
        prisma.receivingSupplier.findMany(),
        prisma.requisition.findMany(),
        prisma.requisitionIssue.findMany(),
        prisma.batch.findMany(),
        prisma.finishGood.findMany(),
        prisma.tankPutAway.findMany(),
        prisma.consolidation.findMany(),
        prisma.consolidationSource.findMany(),
        prisma.cracklingLot.findMany(),
        prisma.cracklingSource.findMany(),
        prisma.packaging.findMany(),
        prisma.delivery.findMany(),
        prisma.deliveryItem.findMany(),
        prisma.salesOrder.findMany(),
        prisma.customer.findMany(),
        prisma.qaInspection.findMany(),
    ])

    const qaByLot = buildLatestQaSummaryMap(allQa)
    const supplierByCode = new Map(allSuppliers.map((s) => [s.code, s]))
    const receivingByLot = new Map(allReceivings.map((r) => [r.lotNo, r]))
    const reqByNo = new Map(allReqs.map((r) => [r.requisitionNo, r]))
    const batchByNo = new Map(allBatches.map((b) => [b.batchNo, b]))
    const fgByBatch = new Map(allFinishGoods.map((f) => [f.batchNo, f]))
    const tpaByLot = new Map(allTankPutAways.map((t) => [t.lotNo, t]))
    const clByNo = new Map(allCls.map((c) => [c.clLotNo, c]))
    const ckByNo = new Map(allCks.map((c) => [c.ckLotNo, c]))
    const pkgByNo = new Map(allPackaging.map((p) => [p.packageNo, p]))
    const dnByNo = new Map(allDeliveries.map((d) => [d.deliveryNo, d]))
    const soByNo = new Map(allSos.map((s) => [s.soNumber, s]))
    const custByCode = new Map(allCustomers.map((c) => [c.code, c]))

    let startRmLots: string[] = []
    let startBatches: string[] = []
    let startCls: string[] = []
    let startCks: string[] = []

    const matchedSupplier = supplierByCode.get(key)
    const matchedReceiving =
        receivingByLot.get(key) ??
        allReceivings.find((r) => r.receivingNo === key)

    if (matchedSupplier) {
        builder.addNode({
            id: `SUPPLIER:${matchedSupplier.code}`,
            stage: 'SUPPLIER',
            code: matchedSupplier.code,
            label: matchedSupplier.name,
            timestamp: null,
            status: matchedSupplier.status,
            meta: { province: matchedSupplier.province },
        })
        const supRms = allRecvSuppliers.filter(
            (rs) => rs.supplierCode === matchedSupplier.code,
        )
        for (const rs of supRms) {
            startRmLots.push(rs.lotNo)
            builder.addEdge({
                from: `SUPPLIER:${matchedSupplier.code}`,
                to: `RECEIVING:${rs.lotNo}`,
                stage: 'SUPPLIER_TO_RM',
                kg: round3(Number(rs.billedKg)),
            })
        }
    } else if (matchedReceiving) {
        startRmLots = [matchedReceiving.lotNo]
        for (const rs of allRecvSuppliers.filter(
            (r) => r.lotNo === matchedReceiving.lotNo,
        )) {
            const sup = supplierByCode.get(rs.supplierCode)
            if (sup) {
                builder.addNode({
                    id: `SUPPLIER:${sup.code}`,
                    stage: 'SUPPLIER',
                    code: sup.code,
                    label: sup.name,
                    timestamp: null,
                    status: sup.status,
                    meta: { province: sup.province },
                })
                builder.addEdge({
                    from: `SUPPLIER:${sup.code}`,
                    to: `RECEIVING:${matchedReceiving.lotNo}`,
                    stage: 'SUPPLIER_TO_RM',
                    kg: round3(Number(rs.billedKg)),
                })
            }
        }
    } else if (upper.startsWith('RQ-')) {
        const req = reqByNo.get(key)
        if (!req) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `Requisition ${key} not found`,
                { key },
            )
        }
        builder.addNode({
            id: `REQUISITION:${req.requisitionNo}`,
            stage: 'REQUISITION',
            code: req.requisitionNo,
            label: `Requisition ${req.requisitionNo}`,
            timestamp: toIso(req.neededAt),
            kg: round3(Number(req.kg)),
        })
        for (const b of allBatches.filter(
            (bt) => bt.requisitionNo === req.requisitionNo,
        )) {
            startBatches.push(b.batchNo)
            builder.addEdge({
                from: `REQUISITION:${req.requisitionNo}`,
                to: `BATCH:${b.batchNo}`,
                stage: 'RQ_TO_BT',
            })
        }
    } else if (upper.startsWith('BT-') || upper.startsWith('FG-')) {
        const bNo = batchFromFgLot(key)
        if (!batchByNo.has(bNo)) {
            throw new DomainError(404, 'NOT_FOUND', `Batch ${bNo} not found`, {
                key,
            })
        }
        startBatches = [bNo]
    } else if (upper.startsWith('CL-')) {
        if (!clByNo.has(key)) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `Consolidation ${key} not found`,
                { key },
            )
        }
        startCls = [key]
    } else if (upper.startsWith('CK-')) {
        if (!ckByNo.has(key)) {
            throw new DomainError(
                404,
                'NOT_FOUND',
                `CracklingLot ${key} not found`,
                { key },
            )
        }
        startCks = [key]
    } else {
        throw new DomainError(
            404,
            'NOT_FOUND',
            `No supplier or lot found matching ${key}`,
            { key },
        )
    }

    startRmLots = Array.from(new Set(startRmLots))
    const rmLotSet = new Set(startRmLots)
    for (const lotNo of startRmLots) {
        const rm = receivingByLot.get(lotNo)
        if (!rm) continue
        builder.addNode({
            id: `RECEIVING:${rm.lotNo}`,
            stage: 'RECEIVING',
            code: rm.lotNo,
            label: `${rm.receivingNo} (${rm.lotNo})`,
            timestamp: toIso(rm.receivedAt),
            kg: round3(Number(rm.netKg)),
            meta: {
                receivingNo: rm.receivingNo,
                rawMaterialSku: rm.rawMaterialSku,
                remainingKg: round3(Number(rm.remainingKg)),
            },
        })
    }

    // RM -> RequisitionIssue -> Requisition -> Batch
    const matchedIssues = allIssues.filter((i) => rmLotSet.has(i.lotNo))
    const reqNos = new Set(matchedIssues.map((i) => i.requisitionNo))
    for (const iss of matchedIssues) {
        const req = reqByNo.get(iss.requisitionNo)
        if (req) {
            builder.addNode({
                id: `REQUISITION:${req.requisitionNo}`,
                stage: 'REQUISITION',
                code: req.requisitionNo,
                label: `Requisition ${req.requisitionNo}`,
                timestamp: toIso(req.neededAt),
                kg: round3(Number(req.kg)),
                meta: { rawMaterialSku: req.rawMaterialSku },
            })
            builder.addEdge({
                from: `RECEIVING:${iss.lotNo}`,
                to: `REQUISITION:${req.requisitionNo}`,
                stage: 'RM_TO_RQ',
                kg: round3(Number(iss.kg)),
                at: toIso(iss.issuedAt),
            })
        }
    }

    for (const b of allBatches.filter((bt) => reqNos.has(bt.requisitionNo))) {
        startBatches.push(b.batchNo)
        builder.addEdge({
            from: `REQUISITION:${b.requisitionNo}`,
            to: `BATCH:${b.batchNo}`,
            stage: 'RQ_TO_BT',
            at: toIso(b.startedAt ?? b.batchDate),
        })
    }

    // Batch -> FinishGood -> TankPutAway -> ConsolidationSources -> Consolidations & Crackling
    startBatches = Array.from(new Set(startBatches))
    const batchSet = new Set(startBatches)
    const fgLotSet = new Set(startBatches.map(fgLotFromBatch))

    for (const batchNo of startBatches) {
        const b = batchByNo.get(batchNo)
        if (!b) continue
        const fg = fgByBatch.get(batchNo)
        builder.addNode({
            id: `BATCH:${b.batchNo}`,
            stage: 'BATCH',
            code: b.batchNo,
            label: `Batch ${b.batchNo}`,
            timestamp: toIso(b.endedAt ?? b.startedAt ?? b.batchDate),
            kg: fg ? round3(Number(fg.oilKg)) : round3(Number(b.initialOilKg)),
            status: b.isBackdated ? 'BACKDATED' : 'NORMAL',
            meta: {
                batchType: b.batchType,
                oilKg: fg ? round3(Number(fg.oilKg)) : null,
                cracklingKg: fg ? round3(Number(fg.cracklingKg)) : null,
            },
        })

        const fgLot = fgLotFromBatch(batchNo)
        const tpa = tpaByLot.get(fgLot)
        if (fg || tpa) {
            const fgQa = qaByLot.get(fgLot)
            builder.addNode({
                id: `FINISH_GOOD:${fgLot}`,
                stage: 'FINISH_GOOD',
                code: fgLot,
                label: `Finish Good ${fgLot}`,
                timestamp: toIso(tpa?.at ?? fg?.endedAt),
                kg: round3(Number(tpa?.kg ?? fg?.oilKg ?? 0)),
                status: fgQa?.result ?? null,
                meta: {
                    tankCode: tpa?.tankCode ?? b.tankCode,
                    ...(fgQa ? { qa: fgQa } : {}),
                },
            })
            builder.addEdge({
                from: `BATCH:${b.batchNo}`,
                to: `FINISH_GOOD:${fgLot}`,
                stage: 'BT_TO_FG',
                kg: round3(Number(tpa?.kg ?? fg?.oilKg ?? 0)),
            })
        }
    }

    for (const cs of allClSources.filter((s) => fgLotSet.has(s.lotNo))) {
        startCls.push(cs.clLotNo)
        builder.addEdge({
            from: `FINISH_GOOD:${cs.lotNo}`,
            to: `CONSOLIDATION:${cs.clLotNo}`,
            stage: 'FG_TO_CL',
            kg: round3(Number(cs.kg)),
        })
    }

    for (const cks of allCkSources.filter((s) => batchSet.has(s.batchNo))) {
        startCks.push(cks.ckLotNo)
        builder.addEdge({
            from: `BATCH:${cks.batchNo}`,
            to: `CRACKLING:${cks.ckLotNo}`,
            stage: 'BT_TO_CK',
            kg: round3(Number(cks.kg)),
        })
    }

    // Consolidations -> Packaging -> DeliveryItems -> Deliveries
    startCls = Array.from(new Set(startCls))
    const clSet = new Set(startCls)
    for (const clLotNo of startCls) {
        const cl = clByNo.get(clLotNo)
        if (!cl) continue
        const qa = qaByLot.get(clLotNo)
        builder.addNode({
            id: `CONSOLIDATION:${cl.clLotNo}`,
            stage: 'CONSOLIDATION',
            code: cl.clLotNo,
            label: `Consolidation ${cl.clLotNo}`,
            timestamp: toIso(cl.consolidatedAt),
            kg: round3(Number(cl.outputKg)),
            status: qa?.result ?? null,
            meta: {
                destTankCode: cl.destTankCode,
                remainingKg: round3(Number(cl.remainingKg)),
                ...(qa ? { qa } : {}),
            },
        })
    }

    const matchedPackages = allPackaging.filter((p) => clSet.has(p.clLotNo))
    const pkgSet = new Set(matchedPackages.map((p) => p.packageNo))
    for (const p of matchedPackages) {
        builder.addNode({
            id: `PACKAGING:${p.packageNo}`,
            stage: 'PACKAGING',
            code: p.packageNo,
            label: `${p.packagingTypeCode} ${p.packageNo}`,
            timestamp: toIso(p.packagedAt),
            kg: round3(Number(p.netKg)),
            meta: {
                tankCode: p.tankCode,
                packagingTypeCode: p.packagingTypeCode,
                containerNo: p.containerNo,
            },
        })
        builder.addEdge({
            from: `CONSOLIDATION:${p.clLotNo}`,
            to: `PACKAGING:${p.packageNo}`,
            stage: 'CL_TO_PK',
            kg: round3(Number(p.netKg)),
            at: toIso(p.packagedAt),
        })
    }

    // Crackling -> DeliveryItems -> Deliveries
    startCks = Array.from(new Set(startCks))
    const ckSet = new Set(startCks)
    for (const ckLotNo of startCks) {
        const ck = ckByNo.get(ckLotNo)
        if (!ck) continue
        const qa = qaByLot.get(ckLotNo)
        builder.addNode({
            id: `CRACKLING:${ck.ckLotNo}`,
            stage: 'CRACKLING',
            code: ck.ckLotNo,
            label: `Crackling ${ck.ckLotNo}`,
            timestamp: toIso(ck.collectedAt),
            kg: round3(Number(ck.remainingKg)),
            status: qa?.result ?? null,
            meta: {
                productSku: ck.productSku,
                ...(qa ? { qa } : {}),
            },
        })
    }

    const matchedDeliveryItems = allDeliveryItems.filter(
        (di) =>
            (di.packageNo && pkgSet.has(di.packageNo)) ||
            (di.ckLotNo && ckSet.has(di.ckLotNo)),
    )

    for (const di of matchedDeliveryItems) {
        const dn = dnByNo.get(di.deliveryNo)
        if (!dn) continue
        builder.addNode({
            id: `DELIVERY:${dn.deliveryNo}`,
            stage: 'DELIVERY',
            code: dn.deliveryNo,
            label: `Delivery ${dn.deliveryNo}`,
            timestamp: toIso(dn.dispatchedAt ?? dn.deliveryDate),
            kg: round3(Number(di.kg)),
            meta: {
                soNumber: dn.soNumber,
                vehicleNo: dn.vehicleNo,
            },
        })

        if (di.packageNo && pkgSet.has(di.packageNo)) {
            const pkg = pkgByNo.get(di.packageNo)
            builder.addEdge({
                from: `PACKAGING:${di.packageNo}`,
                to: `DELIVERY:${dn.deliveryNo}`,
                stage: 'PK_TO_DN',
                kg: round3(Number(di.kg)),
                at: toIso(pkg?.packagedAt),
            })
        }
        if (di.ckLotNo && ckSet.has(di.ckLotNo)) {
            builder.addEdge({
                from: `CRACKLING:${di.ckLotNo}`,
                to: `DELIVERY:${dn.deliveryNo}`,
                stage: 'CK_TO_DN',
                kg: round3(Number(di.kg)),
            })
        }

        if (dn.soNumber) {
            const so = soByNo.get(dn.soNumber)
            if (so) {
                builder.addNode({
                    id: `SALES_ORDER:${so.soNumber}`,
                    stage: 'SALES_ORDER',
                    code: so.soNumber,
                    label: `Sales Order ${so.soNumber}`,
                    timestamp: toIso(so.orderDate),
                    status: so.status,
                    meta: {
                        customerCode: so.customerCode,
                        customerPoRef: so.customerPoRef,
                    },
                })
                builder.addEdge({
                    from: `DELIVERY:${dn.deliveryNo}`,
                    to: `SALES_ORDER:${so.soNumber}`,
                    stage: 'DN_TO_SO',
                    kg: round3(Number(di.kg)),
                })
            }
        }

        const cust = custByCode.get(dn.customerCode)
        if (cust) {
            builder.addNode({
                id: `CUSTOMER:${cust.code}`,
                stage: 'CUSTOMER',
                code: cust.code,
                label: cust.name,
                timestamp: toIso(dn.dispatchedAt ?? dn.deliveryDate),
                status: cust.status,
            })
            builder.addEdge({
                from: `DELIVERY:${dn.deliveryNo}`,
                to: `CUSTOMER:${cust.code}`,
                stage: 'DN_TO_CUSTOMER',
                kg: round3(Number(di.kg)),
                at: toIso(dn.dispatchedAt ?? dn.deliveryDate),
            })
        }
    }

    if (isPurchaseRole(options.role)) {
        return projectGraphForPurchase(
            'FORWARD',
            key,
            builder.getNodes(),
            builder.getEdges(),
            options.role!,
        )
    }

    return builder.build('FORWARD', key, options.role)
}

/**
 * Searches across traceability entities (`DN-`, `SO-`, `CL-`, `BT-`, `RM-`, `PK-`, `CK-`, `TH-`).
 * Strictly limits matches to `Supplier`, `Receiving`, `SalesOrder`, and `Customer` for `PURCHASE`.
 */
export async function searchTraceability(
    prisma: PrismaClient,
    rawQuery: string,
    options: TraceOptions = {},
): Promise<TraceSearchResult> {
    const query = rawQuery.trim()
    const purchaseOnly = isPurchaseRole(options.role)
    const scopeMode: 'FULL' | 'RM_SO_ONLY' = purchaseOnly
        ? 'RM_SO_ONLY'
        : 'FULL'

    if (!query) {
        return {
            query: '',
            scopedToRole: options.role ?? 'ALL',
            scopeMode,
            matches: [],
        }
    }

    const q = query.toLowerCase()
    const matches: TraceSearchMatch[] = []

    const [suppliers, receivings, salesOrders, customers] = await Promise.all([
        prisma.supplier.findMany(),
        prisma.receiving.findMany(),
        prisma.salesOrder.findMany(),
        prisma.customer.findMany(),
    ])

    for (const s of suppliers) {
        if (
            s.code.toLowerCase().includes(q) ||
            s.name.toLowerCase().includes(q) ||
            (s.aliases?.toLowerCase().includes(q) ?? false)
        ) {
            matches.push({
                code: s.code,
                stage: 'SUPPLIER',
                label: s.name,
                recommendedDirection: 'FORWARD',
                timestamp: null,
                subtitle: s.province ?? undefined,
            })
        }
    }

    for (const r of receivings) {
        if (
            r.lotNo.toLowerCase().includes(q) ||
            r.receivingNo.toLowerCase().includes(q)
        ) {
            matches.push({
                code: r.lotNo,
                stage: 'RECEIVING',
                label: `${r.receivingNo} · ${r.rawMaterialSku}`,
                recommendedDirection: 'FORWARD',
                timestamp: toIso(r.receivedAt),
                subtitle: `${round3(Number(r.netKg))} kg`,
            })
        }
    }

    for (const so of salesOrders) {
        if (
            so.soNumber.toLowerCase().includes(q) ||
            (so.customerPoRef?.toLowerCase().includes(q) ?? false)
        ) {
            matches.push({
                code: so.soNumber,
                stage: 'SALES_ORDER',
                label: `SO ${so.soNumber}`,
                recommendedDirection: 'BACKWARD',
                timestamp: toIso(so.orderDate),
                subtitle: so.customerCode,
            })
        }
    }

    for (const c of customers) {
        if (
            c.code.toLowerCase().includes(q) ||
            c.name.toLowerCase().includes(q)
        ) {
            matches.push({
                code: c.code,
                stage: 'CUSTOMER',
                label: c.name,
                recommendedDirection: 'BACKWARD',
                timestamp: null,
            })
        }
    }

    if (!purchaseOnly) {
        const [
            deliveries,
            packages,
            consolidations,
            cracklings,
            batches,
            requisitions,
        ] = await Promise.all([
            prisma.delivery.findMany(),
            prisma.packaging.findMany(),
            prisma.consolidation.findMany(),
            prisma.cracklingLot.findMany(),
            prisma.batch.findMany(),
            prisma.requisition.findMany(),
        ])

        for (const d of deliveries) {
            if (d.deliveryNo.toLowerCase().includes(q)) {
                matches.push({
                    code: d.deliveryNo,
                    stage: 'DELIVERY',
                    label: `Delivery ${d.deliveryNo}`,
                    recommendedDirection: 'BACKWARD',
                    timestamp: toIso(d.dispatchedAt ?? d.deliveryDate),
                    subtitle: d.soNumber ?? d.customerCode,
                })
            }
        }

        for (const p of packages) {
            if (
                p.packageNo.toLowerCase().includes(q) ||
                (p.containerNo?.toLowerCase().includes(q) ?? false)
            ) {
                matches.push({
                    code: p.packageNo,
                    stage: 'PACKAGING',
                    label: `${p.packagingTypeCode} ${p.packageNo}`,
                    recommendedDirection: 'BACKWARD',
                    timestamp: toIso(p.packagedAt),
                    subtitle: `${round3(Number(p.netKg))} kg`,
                })
            }
        }

        for (const cl of consolidations) {
            if (cl.clLotNo.toLowerCase().includes(q)) {
                matches.push({
                    code: cl.clLotNo,
                    stage: 'CONSOLIDATION',
                    label: `Consolidation ${cl.clLotNo}`,
                    recommendedDirection: 'BACKWARD',
                    timestamp: toIso(cl.consolidatedAt),
                    subtitle: `${round3(Number(cl.outputKg))} kg`,
                })
            }
        }

        for (const ck of cracklings) {
            if (ck.ckLotNo.toLowerCase().includes(q)) {
                matches.push({
                    code: ck.ckLotNo,
                    stage: 'CRACKLING',
                    label: `Crackling ${ck.ckLotNo}`,
                    recommendedDirection: 'BACKWARD',
                    timestamp: toIso(ck.collectedAt),
                    subtitle: ck.productSku,
                })
            }
        }

        for (const b of batches) {
            if (b.batchNo.toLowerCase().includes(q)) {
                matches.push({
                    code: b.batchNo,
                    stage: 'BATCH',
                    label: `Batch ${b.batchNo}`,
                    recommendedDirection: 'FORWARD',
                    timestamp: toIso(b.endedAt ?? b.startedAt ?? b.batchDate),
                    subtitle: b.batchType,
                })
            }
        }

        for (const rq of requisitions) {
            if (rq.requisitionNo.toLowerCase().includes(q)) {
                matches.push({
                    code: rq.requisitionNo,
                    stage: 'REQUISITION',
                    label: `Requisition ${rq.requisitionNo}`,
                    recommendedDirection: 'FORWARD',
                    timestamp: toIso(rq.neededAt),
                    subtitle: `${round3(Number(rq.kg))} kg`,
                })
            }
        }
    }

    return {
        query,
        scopedToRole: options.role ?? 'ALL',
        scopeMode,
        matches: matches.slice(0, 50),
    }
}
