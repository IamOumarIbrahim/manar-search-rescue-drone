import { describe, expect, it } from "vitest";
import { DetectionStore, operatorFlag } from "../bridge/detector/detectionStore";

describe("operatorFlag", () => {
  it("records the aircraft position as the basis and claims no sensor readings", () => {
    const flag = operatorFlag({ latitude: 25.3, longitude: 55.3, source: "sim" });
    expect(flag.detector).toBe("OPERATOR_FLAG");
    expect(flag.confidence).toBeNull();
    expect(flag.bbox).toBeNull();
    expect(flag.position).toEqual({ latitude: 25.3, longitude: 55.3, basis: "aircraft_position_at_detection", source: "sim" });
    expect(Object.values(flag.sensorSupport).every((v) => v === null)).toBe(true);
    expect(flag.status).toBe("pending_review");
  });

  it("allows a flag without any known position", () => {
    expect(operatorFlag(null).position).toBeNull();
  });
});

describe("DetectionStore", () => {
  it("lists pending candidates and records the operator's decision once", () => {
    const store = new DetectionStore();
    const a = store.add(operatorFlag(null));
    const b = store.add(operatorFlag(null));
    expect(store.pending().map((d) => d.id)).toEqual([b.id, a.id]);
    const reviewed = store.review(a.id, "rejected");
    expect(reviewed.status).toBe("rejected");
    expect(reviewed.reviewedAt).not.toBeNull();
    expect(store.pending().map((d) => d.id)).toEqual([b.id]);
    expect(() => store.review(a.id, "approved")).toThrow(/already/i);
    expect(() => store.review("nope", "approved")).toThrow(/not found/i);
  });

  it("keeps the frame that raised a candidate and forgets it with the candidate", () => {
    const store = new DetectionStore();
    const jpeg = Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9]);
    const first = store.add(operatorFlag(null), jpeg);
    expect(first.snapshotUrl).toBe(`/api/detections/${first.id}/snapshot`);
    expect(store.snapshot(first.id)).toEqual(jpeg);
    expect(store.add(operatorFlag(null), null).snapshotUrl).toBeNull();
    for (let i = 0; i < 50; i++) store.add(operatorFlag(null));
    expect(store.snapshot(first.id)).toBeNull();
  });

  it("keeps at most 50 entries, dropping the oldest", () => {
    const store = new DetectionStore();
    const first = store.add(operatorFlag(null));
    for (let i = 0; i < 50; i++) store.add(operatorFlag(null));
    expect(store.all()).toHaveLength(50);
    expect(store.all().some((d) => d.id === first.id)).toBe(false);
  });
});
