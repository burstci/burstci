import { existsSync, readFileSync } from "./original-fs";

export type Setting = { name: string; value: string };
type SettingsFile = { settings: Setting[]; understood: boolean };

const SETTINGS_THAT_START_NOTHING = new Set([
  "author.email",
  "author.name",
  "branch.merge",
  "branch.rebase",
  "branch.remote",
  "committer.email",
  "committer.name",
  "core.abbrev",
  "core.autocrlf",
  "core.bare",
  "core.checkstat",
  "core.eol",
  "core.filemode",
  "core.ignorecase",
  "core.logallrefupdates",
  "core.longpaths",
  "core.precomposeunicode",
  "core.quotepath",
  "core.repositoryformatversion",
  "core.safecrlf",
  "core.symlinks",
  "core.trustctime",
  "credential.interactive",
  "diff.algorithm",
  "diff.noprefix",
  "diff.relative",
  "diff.renames",
  "extensions.objectformat",
  "fetch.prune",
  "gc.auto",
  "gc.autodetach",
  "init.defaultbranch",
  "maintenance.auto",
  "maintenance.autodetach",
  "merge.conflictstyle",
  "merge.ff",
  "protocol.version",
  "pull.ff",
  "pull.rebase",
  "push.autosetupremote",
  "push.default",
  "push.followtags",
  "push.negotiate",
  "receive.denycurrentbranch",
  "remote.fetch",
  "remote.pushurl",
  "remote.tagopt",
  "remote.url",
  "user.email",
  "user.name",
]);
const SIGNING_SETTINGS = new Set(["commit.gpgsign", "tag.forcesignannotated", "tag.gpgsign"]);
const REMOTE_SETTINGS = new Set(["branch.remote", "remote.pushurl", "remote.url"]);
const SUBSECTION = /\..*\./s;
const SECTION_START = /^(?=[^\S\n]*\[)/m;
const BLANK_LINE = /^\s*(?:[#;].*)?$/;
const SECTION_LINE = /^\s*\[([\w-]+)(?:\s+"[^"\\]*")?\]\s*$/;
const VALUE_LINE = /^\s*([\w-]+)\s*=\s*(?:"([^"\\]*)"|([^"\\#;]*?))\s*$/;

const plainNameOf = ({ name }: { name: string }): string =>
  name.toLowerCase().replace(SUBSECTION, ".");

export const isHarmlessSetting = ({ name, value }: Setting): boolean =>
  SETTINGS_THAT_START_NOTHING.has(plainNameOf({ name })) ||
  (SIGNING_SETTINGS.has(plainNameOf({ name })) && value === "false");

export const namesRemote = ({ name }: { name: string }): boolean =>
  REMOTE_SETTINGS.has(plainNameOf({ name }));

const settingsIn = ({ text }: { text: string }): SettingsFile => {
  const sections = text
    .split(SECTION_START)
    .map((section) => section.split("\n").filter((line) => !BLANK_LINE.test(line)))
    .filter((lines) => lines.length > 0)
    .map(([header, ...lines]) => ({
      section: SECTION_LINE.exec(header)?.[1],
      values: lines.map((line) => VALUE_LINE.exec(line)),
    }));
  return {
    understood: sections.every(
      ({ section, values }) => section !== undefined && !values.includes(null),
    ),
    settings: sections.flatMap(({ section, values }) =>
      values
        .filter((value) => value !== null)
        .map(([, key, quoted, plain]) => ({ name: `${section}.${key}`, value: quoted ?? plain })),
    ),
  };
};

export const readSettings = ({ filePath }: { filePath: string }): SettingsFile =>
  existsSync(filePath)
    ? settingsIn({ text: readFileSync(filePath, "utf8") })
    : { settings: [], understood: true };
