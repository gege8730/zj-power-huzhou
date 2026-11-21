import type { Plugin } from 'vite'

const METHODS = ['log', 'warn', 'error', 'debug', 'info', 'trace', 'dir', 'table']

/**
 * 生产构建时移除源码里的 console.* 调用（dev 保留便于调试）。
 * 字符级扫描，能跳过字符串里的括号、处理嵌套调用；若调用出现在
 * `return console.xxx()` 这种语法位置，则替换为 `void 0` 而不是删除。
 */
export function stripConsole(): Plugin {
  return {
    name: 'strip-console',
    apply: 'build',
    transform(code, id) {
      if (!/\.(?:[cm]?[jt]sx?|vue)(\?|$)/.test(id)) return null
      if (id.includes('node_modules')) return null
      if (!code.includes('console.')) return null

      type Span = { start: number; end: number; replacement: string }
      const spans: Span[] = []
      let i = 0

      while (i < code.length) {
        const hit = matchConsoleCall(code, i)
        if (!hit) {
          i++
          continue
        }

        let start = i
        while (start > 0 && (code[start - 1] === ' ' || code[start - 1] === '\t')) start--
        const prefix = code.slice(Math.max(0, start - 8), start)
        const needsValue = /return\s*$/.test(prefix)

        let end = hit.end
        if (code[end] === ';') end++

        spans.push({ start, end, replacement: needsValue ? 'void 0' : '' })
        i = end
      }

      if (!spans.length) return null

      let out = ''
      let cursor = 0
      for (const span of spans) {
        if (span.start < cursor) continue
        out += code.slice(cursor, span.start) + span.replacement
        cursor = span.end
      }
      out += code.slice(cursor)
      return out
    },
  }
}

/** pos 处若是 console.<method>(...) 调用，返回右括号后的下标 */
function matchConsoleCall(code: string, pos: number): { end: number } | null {
  if (!code.startsWith('console.', pos)) return null
  const mStart = pos + 'console.'.length
  const method = METHODS.find((m) => code.startsWith(m, mStart))
  if (!method) return null
  let p = mStart + method.length
  if (code[p] !== '(') return null

  let depth = 0
  let quote: string | null = null
  for (; p < code.length; p++) {
    const c = code[p]
    if (quote) {
      if (c === '\\') {
        p++
        continue
      }
      if (c === quote) quote = null
      continue
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c
      continue
    }
    if (c === '(') depth++
    else if (c === ')') {
      depth--
      if (depth === 0) return { end: p + 1 }
    }
  }
  return null
}
