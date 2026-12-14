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

function uniqueStrings(values: Array<string | null | undefined>): string[] {
    return Array.from(
        new Set(values.filter((v): v is string => typeof v === 'string' && v.length > 0)),
    )
}

class TraceGraphBuilder {
    private readonly nodeMap = new Map<string, TraceNode>()
    private readonly edgeMap = new Map<string, TraceEdge>()

    addNode(node: TraceNode): void {
        if (!this.nodeMap.has(node.id)) {
            this.nodeMap.set(node.id, node)
        }
    }

    getNode(id: string): TraceNode | undefined {
        return this.nodeMap.get(id)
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
 * Uses directed BFS across `fullEdges` from each `RECEIVING` node so `RM_TO_SO_LINK` edges
 * are emitted ONLY between genuinely connected RM lots and Sales Orders.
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

    const adjacency = new Map<string, string[]>()
    for (const edge of fullEdges) {
        const list = adjacency.get(edge.from) ?? []
        list.push(edge.to)
        adjacency.set(edge.from, list)
    }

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

    // Directed BFS from each RECEIVING node to find ONLY genuinely reachable SalesOrders / Customers
    for (const rmNode of receivingNodes) {
        const visited = new Set<string>([rmNode.id])
        const queue: string[] = [rmNode.id]
        const reachableSos = new Set<string>()
        const reachableCustomersViaDeliveryWithoutSo = new Set<string>()

        while (queue.length > 0) {
            const currentId = queue.shift()!
            const nextIds = adjacency.get(currentId) ?? []
            const currentNode = nodeById.get(currentId)

            for (const nextId of nextIds) {
                const nextNode = nodeById.get(nextId)
                if (!nextNode) continue

                if (nextNode.stage === 'SALES_ORDER') {
                    reachableSos.add(nextNode.id)
                } else if (
                    nextNode.stage === 'CUSTOMER' &&
                    currentNode?.stage === 'DELIVERY' &&
                    !currentNode.meta?.soNumber
                ) {
                    reachableCustomersViaDeliveryWithoutSo.add(nextNode.id)
                }

                if (!visited.has(nextId)) {
                    visited.add(nextId)
                    queue.push(nextId)
                }
            }
        }

        for (const soId of reachableSos) {
            allowedBuilder.addEdge({
                from: rmNode.id,
                to: soId,
                stage: 'RM_TO_SO_LINK',
            })
        }

        for (const cusId of reachableCustomersViaDeliveryWithoutSo) {
            allowedBuilder.addEdge({
                from: rmNode.id,
                to: cusId,
                stage: 'RM_TO_CUSTOMER_LINK',
            })
        }
    }

    // Ensure SO -> Customer links match exact customerCode
    for (const soNode of soNodes) {
        const fullSoNode = nodeById.get(soNode.id)
        const linkedCustomerCode =
            typeof fullSoNode?.meta?.customerCode === 'string'
                ? fullSoNode.meta.customerCode
                : undefined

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
 * all the way to `RM` lots and `Supplier`s using targeted stage-by-stage queries.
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
        const matchedDeliveries = await prisma.delivery.findMany({
            where: { soNumber: key },
        })
        deliveryIds = matchedDeliveries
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

    // 1. Deliveries + DeliveryItems -> targeted SalesOrders + Customers
    if (deliveryIds.length > 0) {
        const deliverySet = new Set(deliveryIds)
        const [rawDeliveries, rawItems] = await Promise.all([
            prisma.delivery.findMany({
                where: { deliveryNo: { in: deliveryIds } },
            }),
            prisma.deliveryItem.findMany({
                where: { deliveryNo: { in: deliveryIds } },
            }),
        ])

        const deliveries = rawDeliveries.filter((d) =>
            deliverySet.has(d.deliveryNo),
        )
        const items = rawItems.filter((i) => deliverySet.has(i.deliveryNo))

        const soNumbers = uniqueStrings(deliveries.map((d) => d.soNumber))
        const customerCodes = uniqueStrings(
            deliveries.map((d) => d.customerCode),
        )

        const [rawSos, rawCustomers] = await Promise.all([
            soNumbers.length > 0
                ? prisma.salesOrder.findMany({
                      where: { soNumber: { in: soNumbers } },
                  })
                : Promise.resolve([]),
            customerCodes.length > 0
                ? prisma.customer.findMany({
                      where: { code: { in: customerCodes } },
                  })
                : Promise.resolve([]),
        ])

        const soSet = new Set(soNumbers)
        const custSet = new Set(customerCodes)
        const soByNo = new Map(
            rawSos.filter((s) => soSet.has(s.soNumber)).map((s) => [s.soNumber, s]),
        )
        const custByCode = new Map(
            rawCustomers
                .filter((c) => custSet.has(c.code))
                .map((c) => [c.code, c]),
        )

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

    // 2. Packaging -> Consolidations
    packageIds = uniqueStrings(packageIds)
    if (packageIds.length > 0) {
        const pkgSet = new Set(packageIds)
        const rawPackages = await prisma.packaging.findMany({
            where: { packageNo: { in: packageIds } },
        })
        const pkgs = rawPackages.filter((p) => pkgSet.has(p.packageNo))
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

    // 3. Consolidations -> ConsolidationSources -> TankPutAways & targeted QA
    clIds = uniqueStrings(clIds)
    ckIds = uniqueStrings(ckIds)
    const batchIdsFromSources: string[] = [...directBatchIds]

    let cls: Awaited<ReturnType<typeof prisma.consolidation.findMany>> = []
    let clSources: Awaited<
        ReturnType<typeof prisma.consolidationSource.findMany>
    > = []
    let fgLotIds: string[] = []
    let tpaByLot = new Map<
        string,
        Awaited<ReturnType<typeof prisma.tankPutAway.findMany>>[number]
    >()

    if (clIds.length > 0) {
        const clSet = new Set(clIds)
        const [rawCls, rawClSources] = await Promise.all([
            prisma.consolidation.findMany({
                where: { clLotNo: { in: clIds } },
            }),
            prisma.consolidationSource.findMany({
                where: { clLotNo: { in: clIds } },
            }),
        ])
        cls = rawCls.filter((c) => clSet.has(c.clLotNo))
        clSources = rawClSources.filter((s) => clSet.has(s.clLotNo))
        fgLotIds = uniqueStrings(clSources.map((s) => s.lotNo))

        if (fgLotIds.length > 0) {
            const fgSet = new Set(fgLotIds)
            const rawTankPutAways = await prisma.tankPutAway.findMany({
                where: { lotNo: { in: fgLotIds } },
            })
            tpaByLot = new Map(
                rawTankPutAways
                    .filter((t) => fgSet.has(t.lotNo))
                    .map((t) => [t.lotNo, t]),
            )
        }
    }

    let cks: Awaited<ReturnType<typeof prisma.cracklingLot.findMany>> = []
    let ckSources: Awaited<ReturnType<typeof prisma.cracklingSource.findMany>> =
        []
    if (ckIds.length > 0) {
        const ckSet = new Set(ckIds)
        const [rawCks, rawCkSources] = await Promise.all([
            prisma.cracklingLot.findMany({
                where: { ckLotNo: { in: ckIds } },
            }),
            prisma.cracklingSource.findMany({
                where: { ckLotNo: { in: ckIds } },
            }),
        ])
        cks = rawCks.filter((c) => ckSet.has(c.ckLotNo))
        ckSources = rawCkSources.filter((s) => ckSet.has(s.ckLotNo))
    }

    const qaTargetLots = uniqueStrings([...clIds, ...fgLotIds, ...ckIds])
    const qaLotSet = new Set(qaTargetLots)
    const rawQa =
        qaTargetLots.length > 0
            ? await prisma.qaInspection.findMany({
                  where: { lotNo: { in: qaTargetLots } },
              })
            : []
    const qaByLot = buildLatestQaSummaryMap(
        rawQa.filter((q) => qaLotSet.has(q.lotNo)),
    )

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

    // 4. Batches -> Requisitions -> RequisitionIssues -> Receivings -> targeted Suppliers
    const batchIds = uniqueStrings(batchIdsFromSources)
    if (batchIds.length > 0) {
        const batchSet = new Set(batchIds)
        const [rawBatches, rawFinishGoods] = await Promise.all([
            prisma.batch.findMany({
                where: { batchNo: { in: batchIds } },
            }),
            prisma.finishGood.findMany({
                where: { batchNo: { in: batchIds } },
            }),
        ])
        const batches = rawBatches.filter((b) => batchSet.has(b.batchNo))
        const fgByBatch = new Map(
            rawFinishGoods
                .filter((f) => batchSet.has(f.batchNo))
                .map((f) => [f.batchNo, f]),
        )

        const reqNos = uniqueStrings(batches.map((b) => b.requisitionNo))
        const reqSet = new Set(reqNos)

        const [rawReqs, rawIssues] =
            reqNos.length > 0
                ? await Promise.all([
                      prisma.requisition.findMany({
                          where: { requisitionNo: { in: reqNos } },
                      }),
                      prisma.requisitionIssue.findMany({
                          where: { requisitionNo: { in: reqNos } },
                      }),
                  ])
                : [[], []]
        const reqs = rawReqs.filter((r) => reqSet.has(r.requisitionNo))
        const issues = rawIssues.filter((i) => reqSet.has(i.requisitionNo))

        const rmLotNos = uniqueStrings(issues.map((i) => i.lotNo))
        const rmLotSet = new Set(rmLotNos)

        const [rawReceivings, rawRecvSuppliers] =
            rmLotNos.length > 0
                ? await Promise.all([
                      prisma.receiving.findMany({
                          where: { lotNo: { in: rmLotNos } },
                      }),
                      prisma.receivingSupplier.findMany({
                          where: { lotNo: { in: rmLotNos } },
                      }),
                  ])
                : [[], []]

        const receivings = rawReceivings.filter((r) => rmLotSet.has(r.lotNo))
        const recvSuppliers = rawRecvSuppliers.filter((rs) =>
            rmLotSet.has(rs.lotNo),
        )

        const supplierCodes = uniqueStrings(
            recvSuppliers.map((rs) => rs.supplierCode),
        )
        const supplierSet = new Set(supplierCodes)
        const rawSuppliers =
            supplierCodes.length > 0
                ? await prisma.supplier.findMany({
                      where: { code: { in: supplierCodes } },
                  })
                : []
        const supplierByCode = new Map(
            rawSuppliers
                .filter((s) => supplierSet.has(s.code))
                .map((s) => [s.code, s]),
        )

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
 * down to `Batch`, `Consolidation`, `CracklingLot`, `Packaging`, `Delivery`, `SalesOrder`, and `Customer`
 * using targeted stage-by-stage queries.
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

    let startRmLots: string[] = []
    let startBatches: string[] = []
    let startCls: string[] = []
    let startCks: string[] = []
    let seededReceivings: Awaited<ReturnType<typeof prisma.receiving.findMany>> =
        []

    if (upper.startsWith('RQ-')) {
        const req = await prisma.requisition.findUnique({
            where: { requisitionNo: key },
        })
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
            meta: { rawMaterialSku: req.rawMaterialSku },
        })
        const rawBatches = await prisma.batch.findMany({
            where: { requisitionNo: req.requisitionNo },
        })
        for (const b of rawBatches.filter(
            (bt) => bt.requisitionNo === req.requisitionNo,
        )) {
            startBatches.push(b.batchNo)
            builder.addEdge({
                from: `REQUISITION:${req.requisitionNo}`,
                to: `BATCH:${b.batchNo}`,
                stage: 'RQ_TO_BT',
                at: toIso(b.startedAt ?? b.batchDate),
            })
        }
    } else if (upper.startsWith('BT-') || upper.startsWith('FG-')) {
        const bNo = batchFromFgLot(key)
        const batch = await prisma.batch.findUnique({
            where: { batchNo: bNo },
        })
        if (!batch) {
            throw new DomainError(404, 'NOT_FOUND', `Batch ${bNo} not found`, {
                key,
            })
        }
        startBatches = [batch.batchNo]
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
        startCls = [cl.clLotNo]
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
        startCks = [ck.ckLotNo]
    } else {
        const matchedSupplier = await prisma.supplier.findUnique({
            where: { code: key },
        })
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
            const rawSupRms = await prisma.receivingSupplier.findMany({
                where: { supplierCode: matchedSupplier.code },
            })
            const supRms = rawSupRms.filter(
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
        } else {
            const directRm = await prisma.receiving.findUnique({
                where: { lotNo: key },
            })
            const matchedRms = directRm
                ? [directRm]
                : (
                      await prisma.receiving.findMany({
                          where: { receivingNo: key },
                          take: 50,
                      })
                  ).filter((r) => r.receivingNo === key)

            if (matchedRms.length === 0) {
                throw new DomainError(
                    404,
                    'NOT_FOUND',
                    `No supplier or lot found matching ${key}`,
                    { key },
                )
            }

            seededReceivings = matchedRms
            startRmLots = matchedRms.map((r) => r.lotNo)
            const lotSet = new Set(startRmLots)
            const rawRecvSups = await prisma.receivingSupplier.findMany({
                where: { lotNo: { in: startRmLots } },
            })
            const recvSups = rawRecvSups.filter((rs) => lotSet.has(rs.lotNo))
            const supCodes = uniqueStrings(recvSups.map((rs) => rs.supplierCode))
            const supSet = new Set(supCodes)
            const rawSuppliers =
                supCodes.length > 0
                    ? await prisma.supplier.findMany({
                          where: { code: { in: supCodes } },
                      })
                    : []
            const supByCode = new Map(
                rawSuppliers
                    .filter((s) => supSet.has(s.code))
                    .map((s) => [s.code, s]),
            )

            for (const rs of recvSups) {
                const sup = supByCode.get(rs.supplierCode)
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
    }

    // 1. Receivings -> RequisitionIssues -> Requisitions -> Batches
    startRmLots = uniqueStrings(startRmLots)
    if (startRmLots.length > 0) {
        const rmLotSet = new Set(startRmLots)
        const receivings =
            seededReceivings.length > 0
                ? seededReceivings
                : (
                      await prisma.receiving.findMany({
                          where: { lotNo: { in: startRmLots } },
                      })
                  ).filter((r) => rmLotSet.has(r.lotNo))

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

        const rawIssues = await prisma.requisitionIssue.findMany({
            where: { lotNo: { in: startRmLots } },
        })
        const matchedIssues = rawIssues.filter((i) => rmLotSet.has(i.lotNo))
        const reqNos = uniqueStrings(matchedIssues.map((i) => i.requisitionNo))
        const reqSet = new Set(reqNos)

        if (reqNos.length > 0) {
            const [rawReqs, rawBatches] = await Promise.all([
                prisma.requisition.findMany({
                    where: { requisitionNo: { in: reqNos } },
                }),
                prisma.batch.findMany({
                    where: { requisitionNo: { in: reqNos } },
                }),
            ])
            const reqByNo = new Map(
                rawReqs
                    .filter((r) => reqSet.has(r.requisitionNo))
                    .map((r) => [r.requisitionNo, r]),
            )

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

            for (const b of rawBatches.filter((bt) =>
                reqSet.has(bt.requisitionNo),
            )) {
                startBatches.push(b.batchNo)
                builder.addEdge({
                    from: `REQUISITION:${b.requisitionNo}`,
                    to: `BATCH:${b.batchNo}`,
                    stage: 'RQ_TO_BT',
                    at: toIso(b.startedAt ?? b.batchDate),
                })
            }
        }
    }

    // 2. Batches -> FinishGoods, TankPutAways, ConsolidationSources, CracklingSources
    startBatches = uniqueStrings(startBatches)
    const fgLots = startBatches.map(fgLotFromBatch)
    const batchSet = new Set(startBatches)
    const fgLotSet = new Set(fgLots)

    let batches: Awaited<ReturnType<typeof prisma.batch.findMany>> = []
    let finishGoods: Awaited<ReturnType<typeof prisma.finishGood.findMany>> = []
    let tankPutAways: Awaited<ReturnType<typeof prisma.tankPutAway.findMany>> = []
    let clSources: Awaited<
        ReturnType<typeof prisma.consolidationSource.findMany>
    > = []
    let ckSources: Awaited<ReturnType<typeof prisma.cracklingSource.findMany>> =
        []

    if (startBatches.length > 0) {
        const [rawBatches, rawFgs, rawTpas, rawClSources, rawCkSources] =
            await Promise.all([
                prisma.batch.findMany({
                    where: { batchNo: { in: startBatches } },
                }),
                prisma.finishGood.findMany({
                    where: { batchNo: { in: startBatches } },
                }),
                prisma.tankPutAway.findMany({
                    where: { lotNo: { in: fgLots } },
                }),
                prisma.consolidationSource.findMany({
                    where: { lotNo: { in: fgLots } },
                }),
                prisma.cracklingSource.findMany({
                    where: { batchNo: { in: startBatches } },
                }),
            ])

        batches = rawBatches.filter((b) => batchSet.has(b.batchNo))
        finishGoods = rawFgs.filter((f) => batchSet.has(f.batchNo))
        tankPutAways = rawTpas.filter((t) => fgLotSet.has(t.lotNo))
        clSources = rawClSources.filter((s) => fgLotSet.has(s.lotNo))
        ckSources = rawCkSources.filter((s) => batchSet.has(s.batchNo))

        for (const cs of clSources) {
            startCls.push(cs.clLotNo)
        }
        for (const cks of ckSources) {
            startCks.push(cks.ckLotNo)
        }
    }

    startCls = uniqueStrings(startCls)
    startCks = uniqueStrings(startCks)
    const clSet = new Set(startCls)
    const ckSet = new Set(startCks)

    // 3. Targeted QA + Consolidations + Packaging + CracklingLots
    const qaTargetLots = uniqueStrings([...fgLots, ...startCls, ...startCks])
    const qaLotSet = new Set(qaTargetLots)

    const [rawCls, rawPackages, rawCks, rawQa] = await Promise.all([
        startCls.length > 0
            ? prisma.consolidation.findMany({
                  where: { clLotNo: { in: startCls } },
              })
            : Promise.resolve([]),
        startCls.length > 0
            ? prisma.packaging.findMany({
                  where: { clLotNo: { in: startCls } },
              })
            : Promise.resolve([]),
        startCks.length > 0
            ? prisma.cracklingLot.findMany({
                  where: { ckLotNo: { in: startCks } },
              })
            : Promise.resolve([]),
        qaTargetLots.length > 0
            ? prisma.qaInspection.findMany({
                  where: { lotNo: { in: qaTargetLots } },
              })
            : Promise.resolve([]),
    ])

    const qaByLot = buildLatestQaSummaryMap(
        rawQa.filter((q) => qaLotSet.has(q.lotNo)),
    )
    const fgByBatch = new Map(finishGoods.map((f) => [f.batchNo, f]))
    const tpaByLot = new Map(tankPutAways.map((t) => [t.lotNo, t]))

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
                oilKg: fg ? round3(Number(fg.oilKg)) : null,
                cracklingKg: fg ? round3(Number(fg.cracklingKg)) : null,
            },
        })

        const fgLot = fgLotFromBatch(b.batchNo)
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

    for (const cs of clSources) {
        builder.addEdge({
            from: `FINISH_GOOD:${cs.lotNo}`,
            to: `CONSOLIDATION:${cs.clLotNo}`,
            stage: 'FG_TO_CL',
            kg: round3(Number(cs.kg)),
        })
    }

    for (const cks of ckSources) {
        builder.addEdge({
            from: `BATCH:${cks.batchNo}`,
            to: `CRACKLING:${cks.ckLotNo}`,
            stage: 'BT_TO_CK',
            kg: round3(Number(cks.kg)),
        })
    }

    for (const cl of rawCls.filter((c) => clSet.has(c.clLotNo))) {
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

    const matchedPackages = rawPackages.filter((p) => clSet.has(p.clLotNo))
    const pkgByNo = new Map(matchedPackages.map((p) => [p.packageNo, p]))
    const pkgIds = uniqueStrings(matchedPackages.map((p) => p.packageNo))
    const pkgSet = new Set(pkgIds)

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

    for (const ck of rawCks.filter((c) => ckSet.has(c.ckLotNo))) {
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

    // 4. Packaging & Crackling -> DeliveryItems -> Deliveries -> SalesOrders & Customers
    const deliveryItemConditions: Array<
        { packageNo: { in: string[] } } | { ckLotNo: { in: string[] } }
    > = []
    if (pkgIds.length > 0) {
        deliveryItemConditions.push({ packageNo: { in: pkgIds } })
    }
    if (startCks.length > 0) {
        deliveryItemConditions.push({ ckLotNo: { in: startCks } })
    }

    const rawDeliveryItems =
        deliveryItemConditions.length > 0
            ? await prisma.deliveryItem.findMany({
                  where: { OR: deliveryItemConditions },
              })
            : []

    const matchedDeliveryItems = rawDeliveryItems.filter(
        (di) =>
            (di.packageNo && pkgSet.has(di.packageNo)) ||
            (di.ckLotNo && ckSet.has(di.ckLotNo)),
    )

    const deliveryIds = uniqueStrings(
        matchedDeliveryItems.map((di) => di.deliveryNo),
    )
    const deliverySet = new Set(deliveryIds)

    if (deliveryIds.length > 0) {
        const rawDeliveries = await prisma.delivery.findMany({
            where: { deliveryNo: { in: deliveryIds } },
        })
        const deliveries = rawDeliveries.filter((d) =>
            deliverySet.has(d.deliveryNo),
        )
        const dnByNo = new Map(deliveries.map((d) => [d.deliveryNo, d]))

        const soNumbers = uniqueStrings(deliveries.map((d) => d.soNumber))
        const customerCodes = uniqueStrings(
            deliveries.map((d) => d.customerCode),
        )
        const [rawSos, rawCustomers] = await Promise.all([
            soNumbers.length > 0
                ? prisma.salesOrder.findMany({
                      where: { soNumber: { in: soNumbers } },
                  })
                : Promise.resolve([]),
            customerCodes.length > 0
                ? prisma.customer.findMany({
                      where: { code: { in: customerCodes } },
                  })
                : Promise.resolve([]),
        ])
        const soSet = new Set(soNumbers)
        const custSet = new Set(customerCodes)
        const soByNo = new Map(
            rawSos.filter((s) => soSet.has(s.soNumber)).map((s) => [s.soNumber, s]),
        )
        const custByCode = new Map(
            rawCustomers
                .filter((c) => custSet.has(c.code))
                .map((c) => [c.code, c]),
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

const SEARCH_TAKE_PER_MODEL = 15

/**
 * Searches across traceability entities (`DN-`, `SO-`, `CL-`, `BT-`, `RM-`, `PK-`, `CK-`, `TH-`)
 * using pushed-down `where` filters and `take` limits.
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
        prisma.supplier.findMany({
            where: {
                OR: [
                    { code: { contains: query } },
                    { name: { contains: query } },
                    { aliases: { contains: query } },
                ],
            },
            take: SEARCH_TAKE_PER_MODEL,
        }),
        prisma.receiving.findMany({
            where: {
                OR: [
                    { lotNo: { contains: query } },
                    { receivingNo: { contains: query } },
                ],
            },
            take: SEARCH_TAKE_PER_MODEL,
        }),
        prisma.salesOrder.findMany({
            where: {
                OR: [
                    { soNumber: { contains: query } },
                    { customerPoRef: { contains: query } },
                ],
            },
            take: SEARCH_TAKE_PER_MODEL,
        }),
        prisma.customer.findMany({
            where: {
                OR: [
                    { code: { contains: query } },
                    { name: { contains: query } },
                ],
            },
            take: SEARCH_TAKE_PER_MODEL,
        }),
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
            prisma.delivery.findMany({
                where: { deliveryNo: { contains: query } },
                take: SEARCH_TAKE_PER_MODEL,
            }),
            prisma.packaging.findMany({
                where: {
                    OR: [
                        { packageNo: { contains: query } },
                        { containerNo: { contains: query } },
                    ],
                },
                take: SEARCH_TAKE_PER_MODEL,
            }),
            prisma.consolidation.findMany({
                where: { clLotNo: { contains: query } },
                take: SEARCH_TAKE_PER_MODEL,
            }),
            prisma.cracklingLot.findMany({
                where: { ckLotNo: { contains: query } },
                take: SEARCH_TAKE_PER_MODEL,
            }),
            prisma.batch.findMany({
                where: { batchNo: { contains: query } },
                take: SEARCH_TAKE_PER_MODEL,
            }),
            prisma.requisition.findMany({
                where: { requisitionNo: { contains: query } },
                take: SEARCH_TAKE_PER_MODEL,
            }),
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
