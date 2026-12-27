type Shape = { source: string; use: string; edits: { title: string; from: string; to: string }[] };

export const SHAPES: Record<string, Shape> = {
  "bag.ts": {
    source: `class Bag { static size = 0; static { Bag.size = 1 }; [key: string]: unknown }
export const bag = () => Bag
`,
    use: "bag",
    edits: [{ title: "a static block", from: "size = 1", to: "size = 2" }],
  },
  "erased.ts": {
    source: "import { type Setup } from './setup'\nexport const erased = () => 1 as Setup\n",
    use: "erased",
    edits: [
      {
        title: "a type-only import that starts to load its module",
        from: "import { type Setup } from",
        to: "import",
      },
    ],
  },
  "user.ts": {
    source: `const seen: string[] = []
const column = (_target: object, key: string) => { seen.push(key) }
const track = (name: string) => () => { seen.push(name) }
type Id = string
declare namespace Api.V1 { interface Row { id: Id } }
class Handler { on(@track('open') _input: string) {} }
export class User { @column id?: Id }
export const users = () => [seen, Handler]
`,
    use: "users",
    edits: [
      {
        title: "a type that a decorated class names",
        from: "type Id = string",
        to: "type Id = number",
      },
      { title: "a decorator on a parameter", from: "'open'", to: "'close'" },
    ],
  },
  "evaluated.ts": {
    source: "const RATE = 3\nexport const evaluated = eval('1') + 1\n",
    use: "evaluated",
    edits: [
      { title: "a constant that eval may read while loading", from: "RATE = 3", to: "RATE = 4" },
    ],
  },
  "shadowed.ts": {
    source: `import { config } from './setup'
export const read = (config: number) => config
export const other = () => 1
`,
    use: "other",
    edits: [
      { title: "the first real use of a shadowed import", from: "() => 1", to: "() => config" },
    ],
  },
  "destructured.ts": {
    source: `const { Set } = { Set: class { constructor(names: string[]) { seen.push(...names) } } }
var seen: string[] = []
const known = new Set(['tea'])
export const destructured = () => typeof known
`,
    use: "destructured",
    edits: [{ title: "a class that shadows a built-in", from: "'tea'", to: "'mug'" }],
  },
  "component.ts": {
    source: `const defineComponent = <Props>(setup: (props: Props) => number) => setup
export const component = defineComponent((props: { price: number }) => props.price)
`,
    use: "component",
    edits: [{ title: "the types of a component", from: "price: number", to: "price: string" }],
  },
};

export const LIST = `/** @jsx make @jsxFrag Group */
/** @jsxRuntime classic */
const make = (type: unknown, _props: unknown, ...children: unknown[]) => [type, ...children]
const Group = 'group'
const unused = 1
export const list = () => <>tea</>
export const plain = () => 1
`;

export const SUM = "const note = 1\nexport const sum = (a, b) => { return a + b }\n";
