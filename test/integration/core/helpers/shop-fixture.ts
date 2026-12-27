export const SHOP = `import { join } from 'node:path'
import type { Stats } from 'node:fs'

/** Shop rates. */
const RATE = 3
const BASE = -(RATE * 2), SPARE_BASE = 0
const LABEL = \`base \${BASE}\`
const table = { base: BASE, [LABEL]: RATE, 'plain key': undefined, read() { return 1 } }
const list = [table, , RATE > 1 ? 'high' : 'low']
const known = new Set(['tea', 'mug'])
const cache = new Map()
let opened
const limit = known && RATE
type Price = number
interface Item { price: Price }

class Missing extends Error { name = 'Missing'; code() { return RATE } }
class Counter { static step = 2; #count = 0; add() { this.#count += Counter.step; return this.#count } }

function fee(price: number) { return price * RATE }
function square(value: number) { return value * value }

export const total = (price: Price) => price + fee(price)
export const area = (side: number) => square(side)
export const row = () => table.base
export const rows = () => list.length
export const isKnown = (name: string) => known.has(name)
export const cached = (name: string) => cache.get(name) ?? limit
export const missing = () => new Missing('gone').code()
export const count = () => new Counter().add()
export const open = () => { opened = (opened ?? 0) + 1; return opened }
export const evaluated = (code: string) => eval(code)
export const place = (item: Item) => join('shop', String(item.price))
export const stock = { tea: () => [1].map((n) => n * 2), mug: () => 5 }
export { square as power, square as "to the second" }
export default function shop() { return 'shop' }
globalThis.shopLoaded = shop()
`;

export const CALLS = {
  area: "area(2)",
  cached: "cached('tea')",
  count: "count()",
  evaluated: "evaluated('1')",
  open: "open()",
  "is-known": "isKnown('tea')",
  missing: "missing()",
  place: "place({ price: 1 })",
  row: "row()",
  rows: "rows()",
  "stock-mug": "stock.mug()",
  "stock-tea": "stock.tea()",
  total: "total(1)",
};

export const NAMES = Object.keys(CALLS).sort();

export const testOf = ({ name }: { name: string }) => `test/${name}.test.mjs`;

export const EDITS: { title: string; from: string; to: string; tests: string[] }[] = [
  { title: "a comment", from: "/** Shop rates. */", to: "/* Rates */ // now", tests: [] },
  {
    title: "formatting",
    from: "{ return price * RATE }",
    to: "{\n  return price*RATE;\n}",
    tests: [],
  },
  { title: "a type", from: "type Price = number", to: "type Price = number | bigint", tests: [] },
  {
    title: "an interface",
    from: "{ price: Price }",
    to: "{ price: Price; name?: string }",
    tests: [],
  },
  { title: "a parameter type", from: "value: number", to: "value: any", tests: [] },
  { title: "a type-only import", from: "{ Stats }", to: "{ Dirent, Stats }", tests: [] },
  { title: "a cast", from: "table.base", to: "(table.base as Price)!", tests: [] },
  {
    title: "a constant nothing uses",
    from: "type Price",
    to: "const SPARE = 1\ntype Price",
    tests: ["evaluated"],
  },
  {
    title: "a function nothing calls",
    from: "type Price",
    to: "function spare() { return 1 }\ntype Price",
    tests: ["evaluated"],
  },
  {
    title: "a constant others are built from",
    from: "RATE = 3",
    to: "RATE = 4",
    tests: ["cached", "evaluated", "missing", "row", "rows", "total"],
  },
  {
    title: "a function added inside another",
    from: "(n) => n * 2",
    to: "(n) => { const twice = () => 5; return n * twice() }",
    tests: ["stock-tea"],
  },
  {
    title: "a function removed from another",
    from: "[1].map((n) => n * 2)",
    to: "[2]",
    tests: ["stock-tea"],
  },
  { title: "a table", from: "base: BASE", to: "base: 0", tests: ["evaluated", "row", "rows"] },
  { title: "a list", from: "'high'", to: "'top'", tests: ["evaluated", "rows"] },
  { title: "a set", from: "'mug'", to: "'cup'", tests: ["cached", "evaluated", "is-known"] },
  { title: "an empty map", from: "new Map()", to: "new WeakMap()", tests: ["cached", "evaluated"] },
  { title: "a class field", from: "step = 2", to: "step = 3", tests: ["count", "evaluated"] },
  { title: "a class method", from: "{ return RATE }", to: "{ return 0 }", tests: ["missing"] },
  {
    title: "the parameters of a file-private function",
    from: "fee(price: number)",
    to: "fee(price: number, _extra = 1)",
    tests: ["evaluated", "total"],
  },
  {
    title: "a removed constant",
    from: ", SPARE_BASE = 0",
    to: "",
    tests: ["evaluated", "row", "rows"],
  },
];

export const WHOLE_FILE_EDITS = [
  { title: "a decorated class", from: "const cache", to: "@known class Tagged {}\nconst cache" },
  { title: "a class built with a decorated method", from: "add() {", to: "@known add() {" },
  {
    title: "a parameter that Node cannot strip",
    from: "class Counter {",
    to: "class Counter { constructor(private from = 0) {}",
  },
  { title: "an import", from: "from 'node:path'", to: "from 'node:path/posix'" },
  {
    title: "the last use of an import",
    from: "join('shop', String(item.price))",
    to: "String(item.price)",
  },
  {
    title: "an exported function's parameters",
    from: "area = (side: number)",
    to: "area = (side: number, _extra = 1)",
  },
  {
    title: "a constant an export is built from",
    from: "export const area",
    to: "export const SHOWN = RATE\nexport const area",
  },
  { title: "a statement that runs code", from: "= shop()", to: "= shop() + 1" },
  { title: "an unknown name", from: "const cache", to: "const spare = missingName\nconst cache" },
  { title: "a call", from: "const cache", to: "const spare = fee(1)\nconst cache" },
  {
    title: "a name used before it is ready",
    from: "const RATE = 3",
    to: "const EARLY = RATE\nconst RATE = 3",
  },
  { title: "destructuring", from: "const cache", to: "const { spare } = table\nconst cache" },
  { title: "a name declared twice", from: "type Price", to: "const RATE = 1\ntype Price" },
  { title: "a removed constant that is still used", from: "const RATE = 3\n", to: "" },
  { title: "a comment that tools read", from: "Shop rates.", to: "@jsx shop" },
  { title: "an export list", from: "square as power", to: "square as squared" },
  {
    title: "a class built from another",
    from: "class Counter {",
    to: "class Counter extends Missing {",
  },
];
