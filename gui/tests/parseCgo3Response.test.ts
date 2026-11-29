import { describe, expect, it } from "vitest";
import { parseCgo3Response } from "../bridge/cgo3/parseCgo3Response";

// Field names and types follow racerxdl/CGO Docs/commands.md.
describe("parseCgo3Response", () => {
  it("reads INDEX_PAGE status and treats record_time as an active recording", () => {
    const out = parseCgo3Response("INDEX_PAGE", {
      rval: 0, iq_type: 3, white_balance: "5", exposure_value: "0.5", sharpness: 6, sdfree: "28416", sdtotal: "30528",
      video_mode: "4096x2160F24", fw_ver: "v1.8.00(A)", cam_mode: "1", status: "record", record_time: "00:01:05",
      ae_enable: "1", shutter_time: "60", iso_value: "ISO_100",
    });
    expect(out).toMatchObject({
      iqType: "3", whiteBalance: 5, exposureValue: "0.5", sharpness: 6, sdFree: 28416, sdTotal: 30528,
      videoMode: "4096x2160F24", fwVersion: "v1.8.00(A)", rawCamMode: "1", recording: true, recordTimeSec: 65,
      aeEnable: true, shutterTime: "60", isoValue: "ISO_100", lastRval: 0,
    });
  });

  it("reports no recording when INDEX_PAGE has no record_time", () => {
    expect(parseCgo3Response("INDEX_PAGE", { rval: 0, cam_mode: "0" })).toMatchObject({ recording: false, recordTimeSec: null, rawCamMode: "0" });
  });

  it("takes free space from GET_SPACE_FREE's 'param' field", () => {
    expect(parseCgo3Response("GET_SPACE_FREE", { rval: 0, param: 27310.5 })).toMatchObject({ sdFree: 27310.5 });
  });

  it("reads model and firmware from GET_FW_VERSION", () => {
    expect(parseCgo3Response("GET_FW_VERSION", { rval: 0, model: "CGO3", YUNEEC_ver: "1.9.3" })).toMatchObject({ model: "CGO3", fwVersion: "1.9.3" });
  });

  it("reads the IQ profile from GET_IQ_TYPE's IQ_type field", () => {
    expect(parseCgo3Response("GET_IQ_TYPE", { rval: 0, IQ_type: "2" })).toMatchObject({ iqType: "2" });
  });

  it("ignores a white balance value that is not a number", () => {
    expect(parseCgo3Response("GET_STATUS", { rval: 0, white_balance: "auto" }).whiteBalance).toBeUndefined();
  });
});
