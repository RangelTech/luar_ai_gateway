/**
 * claude -> claude sem tradução (passthrough): o pedido sai com as ferramentas renomeadas (sufixo "_ide", cloaking da conta OAuth)
 * e o stream de volta precisa trazer o nome original. Antes o passthrough não recebia o mapa: o cliente via "Write_ide", recusava
 * a chamada e o histórico seguinte virava "Write_ide_ide" (achado no Cérebro Pro, 17/12/2026).
 */
import { describe, it, expect } from "vitest";
import { createPassthroughStreamWithLogger } from "../../open-sse/utils/stream.js";
import { CLAUDE_TOOL_SUFFIX } from "../../open-sse/config/appConstants.js";

function sse(events) {
  const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join("");
  return new ReadableStream({
    start(c) {
      c.enqueue(new TextEncoder().encode(body));
      c.close();
    },
  });
}

async function drain(stream) {
  const reader = stream.getReader();
  const dec = new TextDecoder();
  let t = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    t += typeof value === "string" ? value : dec.decode(value, { stream: true });
  }
  return t + dec.decode();
}

const cloaked = `Write${CLAUDE_TOOL_SUFFIX}`;
const EVENTS = [
  { type: "message_start", message: { id: "m1", type: "message", role: "assistant", model: "claude-sonnet-5-5", content: [], usage: { input_tokens: 10, output_tokens: 1 } } },
  { type: "content_block_start", index: 0, content_block: { type: "tool_use", id: "t1", name: cloaked, input: {} } },
  { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"file_path":"a.txt"}' } },
  { type: "content_block_stop", index: 0 },
  { type: "message_delta", delta: { stop_reason: "tool_use" }, usage: { output_tokens: 20 } },
  { type: "message_stop" },
];

describe("passthrough claude->claude", () => {
  it("devolve o nome original da ferramenta com o mapa", async () => {
    const out = await drain(sse(EVENTS).pipeThrough(createPassthroughStreamWithLogger("claude", null, "claude-sonnet-5-5", null, null, null, null, new Map([[cloaked, "Write"]]))));
    expect(out).toContain('"name":"Write"');
    expect(out).not.toContain(cloaked);
    expect(out).toContain("input_json_delta"); // o resto do stream segue igual
  });

  it("sem mapa não mexe em nada (outros provedores)", async () => {
    const out = await drain(sse(EVENTS).pipeThrough(createPassthroughStreamWithLogger("openai", null, "x")));
    expect(out).toContain(cloaked);
  });
});
