import { EventEmitter } from "node:events";
import type { CandidateDetection, LinkSource } from "../../shared/contracts.js";

export interface AircraftPosition {
  latitude: number;
  longitude: number;
  source: LinkSource;
}

const LIMIT = 50;
let counter = 0;

export function newCandidateId(): string {
  counter += 1;
  return `cand-${Date.now().toString(36)}-${counter}`;
}

/** A candidate raised by the operator. It claims no sensor readings and no target fix. */
export function operatorFlag(position: AircraftPosition | null): CandidateDetection {
  return {
    id: newCandidateId(),
    createdAt: new Date().toISOString(),
    detector: "OPERATOR_FLAG",
    confidence: null,
    bbox: null,
    frameSource: null,
    sourceLabel: null,
    position: position ? { latitude: position.latitude, longitude: position.longitude, basis: "aircraft_position_at_detection", source: position.source } : null,
    sensorSupport: { rgb: null, thermal: null, fmcw: null, acoustic: null, passiveRf: null },
    status: "pending_review",
    reviewedAt: null,
    snapshotUrl: null,
  };
}

/** Candidates awaiting or past operator review, newest first. */
export class DetectionStore extends EventEmitter {
  private readonly items: CandidateDetection[] = [];
  /** The JPEG each candidate was raised on, so the operator reviews what the detector saw. */
  private readonly frames = new Map<string, Buffer>();

  add(candidate: CandidateDetection, frame?: Buffer | null): CandidateDetection {
    if (frame && frame.length > 0) {
      this.frames.set(candidate.id, frame);
      candidate.snapshotUrl = `/api/detections/${encodeURIComponent(candidate.id)}/snapshot`;
    }
    this.items.unshift(candidate);
    if (this.items.length > LIMIT) {
      for (const dropped of this.items.splice(LIMIT)) this.frames.delete(dropped.id);
    }
    this.emit("change");
    return candidate;
  }

  snapshot(id: string): Buffer | null {
    return this.frames.get(id) ?? null;
  }

  all(): CandidateDetection[] {
    return this.items.map((c) => ({ ...c }));
  }

  pending(): CandidateDetection[] {
    return this.items.filter((c) => c.status === "pending_review").map((c) => ({ ...c }));
  }

  get(id: string): CandidateDetection | null {
    const found = this.items.find((c) => c.id === id);
    return found ? { ...found } : null;
  }

  review(id: string, decision: "approved" | "rejected"): CandidateDetection {
    const candidate = this.items.find((c) => c.id === id);
    if (!candidate) throw new Error(`Candidate ${id} not found.`);
    if (candidate.status !== "pending_review") throw new Error(`Candidate ${id} was already ${candidate.status}.`);
    candidate.status = decision;
    candidate.reviewedAt = new Date().toISOString();
    this.emit("change");
    return { ...candidate };
  }
}
