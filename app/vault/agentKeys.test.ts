import { expect, test } from "nsh/test";

import { parseAgentKeys } from "./agentKeys";

test("parseAgentKeys accepts valid listings and rejects malformed payloads", () => {
  const valid = parseAgentKeys(
    JSON.stringify([
      {
        label: "deploy@laptop",
        algorithm: "ssh-ed25519",
        fingerprint: "SHA256:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo=",
      },
    ]),
  );
  expect(valid).toEqual([
    {
      label: "deploy@laptop",
      algorithm: "ssh-ed25519",
      fingerprint: "SHA256:Zm9vYmFyYmF6cXV4MTIzNDU2Nzg5MGFiY2RlZmdoaWo=",
    },
  ]);
  expect(parseAgentKeys("[]")).toEqual([]);
  expect(parseAgentKeys("not json")).toBeNull();
  expect(parseAgentKeys("{}")).toBeNull();
  expect(
    parseAgentKeys(JSON.stringify([{ label: "", algorithm: "ssh-rsa", fingerprint: "SHA256:x" }])),
  ).toBeNull();
  expect(
    parseAgentKeys(JSON.stringify([{ label: "a", algorithm: 1, fingerprint: "SHA256:x" }])),
  ).toBeNull();
  expect(
    parseAgentKeys(JSON.stringify([{ label: "a", algorithm: "ssh-rsa", fingerprint: "SHA256:x" }]))
      ?.length,
  ).toBe(1);
});
