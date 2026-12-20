import fs from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { createWorkspace, installBurstci } from "../../helpers/workspace";
import { RUNNER } from "./helpers/fixture";

const LISTENERS_TEST = `import { activeRecorder } from '@burstci/core/recorder-handle'
activeRecorder().recorder.finishOnSignals()
const handler = () => {}
process.on('SIGTERM', handler)
console.log('own: ' + process.listenerCount('SIGTERM', handler))
process.removeListener('SIGTERM', handler)
console.log('visible: ' + JSON.stringify([process.eventNames().includes('SIGTERM'), process.listenerCount('SIGTERM'), process.listeners('SIGINT').length]))
activeRecorder().recorder.addFinisher({ finish: () => console.log('finished on the signal') })
process.kill(process.pid, 'SIGTERM')
await new Promise((resolve) => setTimeout(resolve, 1000))
console.log('still running')
`;

describe("core signal listeners on the latest Node", () => {
  const workspace = createWorkspace({ name: "core-signals", node: "current" });

  beforeAll(() => {
    workspace.reset();
    workspace.write({
      files: {
        "package.json": '{ "name": "fixture", "private": true, "type": "module" }\n',
        ".gitignore": "node_modules/\n.burstci/\n",
        "runner.mjs": fs.readFileSync(RUNNER, "utf8"),
        "test/listeners.test.mjs": LISTENERS_TEST,
      },
    });
    installBurstci({ workspace, packages: ["core"] });
    workspace.commit();
  });

  test("the listeners the recorder adds for signals stay hidden and keep working", () => {
    const { output } = workspace.run({
      command: "node",
      args: ["runner.mjs"],
      environment: { FIXTURE_MODE: "all" },
    });
    expect(output).toContain("own: 1");
    expect(output).toContain("visible: [false,0,0]");
    expect(output).toContain("finished on the signal");
    expect(output).not.toContain("still running");
  });
});
