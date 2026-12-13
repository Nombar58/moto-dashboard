import type { DbTx } from '@/lib/db'

export type DocumentPrefix =
    | 'RCV'
    | 'RM'
    | 'RQ'
    | 'BT'
    | 'CK'
    | 'CL'
    | 'SO'
    | 'DN'
    | 'COA'
    | 'PLAN'

const BANGKOK_YYMMDD_FORMATTER = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Bangkok',
    year: '2-digit',
    month: '2-digit',
    day: '2-digit',
})

function formatBangkokYymmdd(date: Date): string {
    if (!(date instanceof Date) || Number.isNaN(date.getTime())) {
        throw new Error('Invalid date provided to nextDocumentNo')
    }

    const parts = BANGKOK_YYMMDD_FORMATTER.formatToParts(date)
    const yy = parts.find((part) => part.type === 'year')?.value
    const mm = parts.find((part) => part.type === 'month')?.value
    const dd = parts.find((part) => part.type === 'day')?.value

    if (!yy || !mm || !dd) {
        throw new Error('Failed to format Asia/Bangkok YYMMDD date parts')
    }

    return `${yy}${mm}${dd}`
}

/**
 * Atomically generates the next sequential document number inside an active Prisma transaction.
 * Locks the `document_sequences` row for `{prefix}-{YYMMDD}` in `Asia/Bangkok` time before incrementing.
 */
export async function nextDocumentNo(
    tx: DbTx,
    prefix: DocumentPrefix,
    date: Date,
    padLength = 2,
): Promise<string> {
    if (!Number.isInteger(padLength) || padLength < 1) {
        throw new Error('padLength must be a positive integer')
    }

    const yymmdd = formatBangkokYymmdd(date)
    const prefixDate = `${prefix}-${yymmdd}`

    // No-op duplicate update ensures an X-lock without gap-lock/S-to-X deadlock on concurrent first inserts.
    await tx.$executeRaw`
        INSERT INTO document_sequences (prefix_date, last_seq)
        VALUES (${prefixDate}, 0)
        ON DUPLICATE KEY UPDATE last_seq = last_seq
    `

    const rows = await tx.$queryRaw<Array<{ last_seq: number | bigint }>>`
        SELECT last_seq
        FROM document_sequences
        WHERE prefix_date = ${prefixDate}
        FOR UPDATE
    `

    if (rows.length === 0) {
        throw new Error(`Document sequence row missing for ${prefixDate}`)
    }

    const nextSeq = Number(rows[0].last_seq) + 1

    await tx.documentSequence.update({
        where: { prefixDate },
        data: { lastSeq: nextSeq },
    })

    const seqStr = String(nextSeq).padStart(padLength, '0')
    return `${prefixDate}-${seqStr}`
}
