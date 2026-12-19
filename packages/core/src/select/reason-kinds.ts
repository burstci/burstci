import { z } from "zod";

export const reasonKindSchema = z.enum([
  "self",
  "new",
  "previous-failure",
  "subprocess",
  "config",
  "tsconfig",
  "read",
  "function",
  "generated",
  "owner",
  "exists",
  "list",
  "package",
  "resolve",
]);

export type ReasonKind = z.infer<typeof reasonKindSchema>;

export type Reason = { kind: ReasonKind; subject: string };

export const reasonText = ({ reason }: { reason: Reason }): { text: string } => ({
  text: reason.subject === "" ? reason.kind : `${reason.kind}:${reason.subject}`,
});

export const REASON_KINDS: Record<ReasonKind, string> = {
  self: "The test file itself changed.",
  new: "The test file is new since the record, so nothing is known about what it reads.",
  "previous-failure": "The test failed in the recorded run, so it runs until it passes.",
  subprocess: "The test started a process burstci could not trace, so its reads are unknown.",
  config: "A test tool config in this directory changed; the subject is the directory.",
  tsconfig: "A tsconfig that governs a file the test read changed; the subject is that file.",
  read: "The test read this changed file; the subject is the file.",
  function:
    "The test called a function in this changed file; the subject is file#functionIndex, the index into the record's function map of that file.",
  generated:
    "The test read a generated file whose source changed; the subject is 'generated file <- changed source'.",
  owner:
    "The test read a file outside the repository tree that belongs to a changed package directory; the subject is 'directory via file'.",
  exists:
    "A path whose existence the test checked appeared or disappeared; the subject is the path.",
  list: "A directory the test listed changed its entries; the subject is the directory.",
  package: "A package the test loaded changed its locked version; the subject is the package.",
  resolve:
    "A package.json field that decides module resolution changed for a file the test read; the subject is that file.",
};
