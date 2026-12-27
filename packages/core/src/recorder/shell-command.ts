const INNERMOST_SUBSTITUTION = /\$\(([^()]*)\)|`([^`]*)`/;
export const SUBSTITUTED = "\u0002";
const COMMAND_BREAK = "\u0000";
const WORD_BREAK = "\u0001";
const TOKEN =
  /'[^']*'|"(?:\\.|[^"\\])*"|\\.|&&|\|\||[;|()\n]|(?:[<>]&|&>|[^\s'"\\;|&()])+|&|[^\S\n]+/gs;
const ASSIGNMENT = /^\w+=/;
const REDIRECTION = /^(?:\d+|&)?[<>]/;
const REDIRECTION_WITHOUT_TARGET = /^(?:\d+|&)?[<>]+&?$/;

const substitutions = ({ command }: { command: string }): { outer: string; inner: string[] } => {
  const match = INNERMOST_SUBSTITUTION.exec(command);
  if (match === null) return { outer: command, inner: [] };
  const replaced = `${command.slice(0, match.index)}${SUBSTITUTED}${command.slice(match.index + match[0].length)}`;
  const rest = substitutions({ command: replaced });
  return { outer: rest.outer, inner: [match[1] ?? match[2], ...rest.inner] };
};

const tokenText = ({ token }: { token: string }): { text: string } => {
  if (token.startsWith("'")) return { text: token.slice(1, -1) };
  if (token.startsWith('"')) return { text: token.slice(1, -1).replace(/\\(.)/gs, "$1") };
  if (token.startsWith("\\")) return { text: token.slice(1) };
  if (/^(?:&&|\|\||[;|()\n&])$/.test(token)) return { text: COMMAND_BREAK };
  if (/^\s+$/.test(token)) return { text: WORD_BREAK };
  return { text: token };
};

const commandsOf = ({ command }: { command: string }): { commands: string[][] } => ({
  commands: [...command.matchAll(TOKEN)]
    .map(([token]) => tokenText({ token }).text)
    .join("")
    .split(COMMAND_BREAK)
    .map((text) => text.split(WORD_BREAK).filter((word) => word !== ""))
    .filter((words) => words.length > 0),
});

export const shellCommands = ({ command }: { command: string }): { commands: string[][] } => {
  const { outer, inner } = substitutions({ command });
  return {
    commands: [outer, ...inner].flatMap((text) => commandsOf({ command: text }).commands),
  };
};

export const programOf = ({ words }: { words: string[] }): { program?: string } => ({
  program: words.find(
    (word, index) =>
      !ASSIGNMENT.test(word) &&
      !REDIRECTION.test(word) &&
      !REDIRECTION_WITHOUT_TARGET.test(words[index - 1] ?? ""),
  ),
});
