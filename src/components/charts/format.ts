export function formatKg(value: number): string {
    if (!Number.isFinite(value)) return '—'
    return new Intl.NumberFormat('en-US', {
        maximumFractionDigits: 1,
    }).format(value)
}

export function formatThb(value: number): string {
    if (!Number.isFinite(value)) return '—'
    return new Intl.NumberFormat('en-US', {
        maximumFractionDigits: 2,
    }).format(value)
}

export function formatPctValue(value: number | null, digits = 2): string {
    if (value === null || !Number.isFinite(value)) return '—'
    return value.toFixed(digits)
}
