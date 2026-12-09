import assert from "node:assert/strict";
import { test } from "node:test";
import { groupModelsByProvider, isSameModel, modelKey, parseScopedModels } from "./models.ts";

const model = (provider: string, id: string, name = id) => ({ provider, id, name });

test("groupModelsByProvider separates duplicate ids and names under provider headings", () => {
  const groups = groupModelsByProvider([
    model("zai", "glm-5.3", "GLM-5.3"),
    model("neuralwatt", "glm-5.3", "GLM 5.3"),
    model("neuralwatt", "kimi-k3.1-pro", "Kimi K3.1 Pro"),
    model("zai", "glm-5.4", "GLM-5.4"),
  ]);
  assert.deepEqual(
    groups.map((g) => [g.provider, g.models.map((m) => m.id)]),
    [
      ["neuralwatt", ["glm-5.3", "kimi-k3.1-pro"]],
      ["zai", ["glm-5.3", "glm-5.4"]],
    ],
  );
});

test("groupModelsByProvider preserves scoped order within each provider", () => {
  const groups = groupModelsByProvider([
    model("p", "third"),
    model("p", "first"),
    model("p", "second"),
  ]);
  assert.deepEqual(groups[0].models.map((m) => m.id), ["third", "first", "second"]);
});

test("model identity includes provider, not just id", () => {
  const a = model("zai", "glm-5.3");
  const b = model("neuralwatt", "glm-5.3");
  assert.equal(modelKey(a), "zai/glm-5.3");
  assert.equal(isSameModel(a, b), false);
  assert.equal(isSameModel(a, model("zai", "glm-5.3")), true);
});

test("parseScopedModels accepts the bridge shape and rejects malformed data", () => {
  assert.deepEqual(parseScopedModels({ models: [model("zai", "glm-5.4")] }), [model("zai", "glm-5.4")]);
  assert.deepEqual(parseScopedModels({ models: [{ id: "missing-provider" }, null, "x"] }), []);
  assert.deepEqual(parseScopedModels(null), []);
  assert.deepEqual(parseScopedModels({}), []);
});