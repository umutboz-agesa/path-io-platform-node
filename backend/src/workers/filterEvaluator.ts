// Recursively flatten a nested JSON object into dot-notation string keys.
// { data: { payload: { value: 42 } } } → { 'data.payload.value': '42' }
export function flattenJson(obj: Record<string, unknown>, prefix = ''): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, val] of Object.entries(obj)) {
    if (val === null || val === undefined) continue
    const path = prefix ? `${prefix}.${key}` : key
    if (typeof val === 'object' && !Array.isArray(val)) {
      Object.assign(result, flattenJson(val as Record<string, unknown>, path))
    } else {
      result[path] = String(val)
    }
  }
  return result
}

export function evaluateFilterExpression(expr: string, ctx: Record<string, string>): boolean {
  try {
    const tokens = tokenize(expr)
    return new ExprParser(tokens, ctx).parseOr()
  } catch {
    return true
  }
}

function tokenize(expr: string): string[] {
  const re = /"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\bAND\b|\bOR\b|>=|<=|!=|[=><]|[\w.]+/g
  return expr.match(re) ?? []
}

class ExprParser {
  private pos = 0
  constructor(private tokens: string[], private ctx: Record<string, string>) {}

  parseOr(): boolean {
    let result = this.parseAnd()
    while (this.peek()?.toUpperCase() === 'OR') {
      this.consume()
      result = this.parseAnd() || result
    }
    return result
  }

  parseAnd(): boolean {
    let result = this.parsePrimary()
    while (this.peek()?.toUpperCase() === 'AND') {
      this.consume()
      result = this.parsePrimary() && result
    }
    return result
  }

  parsePrimary(): boolean {
    const field = this.consume() ?? ''
    const op    = this.consume() ?? '='
    const raw   = this.consume() ?? ''
    const value = raw.startsWith('"') || raw.startsWith("'") ? raw.slice(1, -1) : raw
    const ctxVal = this.ctx[field] ?? ''

    switch (op) {
      case '=':  return ctxVal === value
      case '!=': return ctxVal !== value
      case '>':  return cmpVersion(ctxVal, value) > 0
      case '>=': return cmpVersion(ctxVal, value) >= 0
      case '<':  return cmpVersion(ctxVal, value) < 0
      case '<=': return cmpVersion(ctxVal, value) <= 0
      default:   return false
    }
  }

  private peek()    { return this.tokens[this.pos] }
  private consume() { return this.tokens[this.pos++] }
}

function cmpVersion(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (diff !== 0) return diff
  }
  return 0
}
