import assert from "node:assert/strict";
import test from "node:test";
import { measure, summarize, passesTransportGate, passesComparison } from "../scripts/chat-benchmark.mjs";

test("transport gate requires matched successful samples and complete pricing", () => {
  const control = {turns:10, failures:0, medianUsd:0.01};
  const warm = {...control, textP50:1000, textP90:2000};
  assert.ok(passesTransportGate(warm,control));
  for (const bad of [{turns:9}, {failures:1}, {medianUsd:null}, {medianUsd:0.0111}, {textP90:2001}]) {
    assert.ok(!passesTransportGate({...warm,...bad},control));
  }
  assert.ok(!passesTransportGate(warm, {...control,failures:1}));
  assert.ok(passesComparison({quick: control, warm, adaptive: warm}));
  assert.ok(!passesComparison({quick: control, adaptive: warm}));
  assert.ok(!passesComparison({quick: control, warm: {...warm, medianUsd: null}, adaptive: warm}));
  assert.ok(!passesComparison({quick: control, warm, adaptive: {...warm, textP90: 2500}}));
});

test("partial usage can't make a multi-step conversation look cheaper", async () => {
  const sample = {cacheReads:0, newInput:0, output:0};
  await measure([
    { type:"model.requested" },
    { type:"usage.recorded", data:{ kind:"model", usage:{costUsd:0.01} } },
    { type:"model.requested" },
    { type:"content.delta", data:{delta:"Lisbon"} },
    { type:"turn.settled", data:{outcome:"completed"} },
  ], performance.now(), sample);
  assert.equal(sample.ok,true);
  assert.equal(sample.costUsd,null);
  assert.equal(summarize([sample]).medianUsd,null);
});

test("same-session benchmark counts model calls and rejects child sessions", async () => {
  const sample = {scenario:"modes", cacheReads:0, newInput:0, output:0};
  await measure([
    {type:"model.requested"},
    {type:"call.requested",data:{capability:{kind:"tool",name:"eve__search"}}},
    {type:"call.requested",data:{capability:{kind:"tool",name:"web_fetch"}}},
    {type:"usage.recorded",data:{usage:{inputTokens:120,cacheReadTokens:90}}},
    {type:"child.opened"},
    {type:"model.requested"},
    {type:"content.delta",data:{delta:"Result"}},
    {type:"turn.settled",data:{outcome:"completed"}},
  ],performance.now(),sample);
  assert.equal(sample.ok,false);
  assert.equal(sample.childStarts,1);
  assert.equal(sample.modelCalls,2);
  assert.ok(sample.usefulToolMs >= sample.toolMs);
  assert.equal(summarize([sample]).childStarts,1);
  assert.equal(summarize([{...sample,ok:true}]).promptTokens,120);
});

test("benchmark separates reasoning and tools from text and retains only metrics", async () => {
  const sample = {cacheReads:0, newInput:0, output:0};
  await measure([
    { type:"content.delta", data:{kind:"reasoning", delta:"ignored"} },
    { type:"call.requested" },
    { type:"content.delta", data:{delta:"private"} },
    { type:"usage.recorded", data:{usage:{inputTokens:101, cacheReadTokens:100,outputTokens:4,costUsd:0.01}} },
    { type:"turn.settled", data:{outcome:"completed"} },
  ], performance.now(), sample);
  assert.ok(sample.textMs >= sample.toolMs);
  assert.equal(sample.newInput,1);
  assert.equal(sample.costUsd,0.01);
  assert.equal(sample.ok,true);
  assert.doesNotMatch(JSON.stringify(sample),/private|ignored/);
});

test("failed, unpriced or tool-only samples cannot look like fast, free replies", async () => {
  const sample = {};
  await measure([{ type:"tool-start" },{type:"done"}],performance.now(),sample);
  assert.equal(sample.ok,false);
  const stats = summarize([sample,{ok:true,textMs:100},{ok:true,textMs:500}]);
  assert.equal(stats.failures,1);
  assert.equal(stats.textP50,100);
  assert.equal(stats.textP90,500);
  assert.equal(stats.medianUsd,null);
});
