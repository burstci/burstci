const CALLS = {
  folder: "fs.cpSync(pathToFileURL(path.resolve('shop')), target, { recursive: true })",
  later: "await fs.promises.cp('shop', target, { recursive: true })",
  opened: "fs.closeSync(fs.openSync('shop/shelf/cup.txt'))",
  single: "fs.copyFileSync('shop/shelf/cup.txt', target)",
};

const WRITES = `const target = path.join('dist', 'report.txt')
  fs.mkdirSync('dist', { recursive: true })
  fs.closeSync(fs.openSync(target, 'w'))
  fs.closeSync(fs.openSync(target, fs.constants.O_WRONLY))
  await new Promise((resolve) => fs.createWriteStream(target).end('report', resolve))`;

export const COPIED_FILE = "shop/shelf/cup.txt";
export const NEW_FILE = "shop/shelf/pot.txt";
export const COPIED_FILES = { "shop/tea.txt": "tea\n", [COPIED_FILE]: "cup\n" };

export const copyTests = ({ extension, header }: { extension: string; header: string }) =>
  Object.fromEntries(
    Object.entries(CALLS).map(([name, call]) => [
      `test/${name}.test.${extension}`,
      `${header}
test('${name}', async () => {
  const target = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'burstci-copy-')), 'shop')
  ${call}
})
`,
    ]),
  );

export const otherTests = ({ extension, header }: { extension: string; header: string }) => ({
  [`test/written.test.${extension}`]: `${header}
test('written', async () => {
  ${WRITES}
})
`,
  [`test/walked.test.${extension}`]: `${header}
test('walked', () => fs.opendirSync('shop/shelf').closeSync())
`,
});
