/**
 * Stateful stand-in for the CGO3 CGI API, answering in the field shapes of
 * racerxdl/CGO Docs/commands.md. Everything it returns is synthetic.
 */
export class Cgo3Simulator {
  private camMode: "photo" | "video" = "video";
  private recordingSince: number | null = null;
  private iqType = "0";
  private whiteBalance = 0;
  private exposure = "0.0";
  private iso = "ISO_100";
  private shutter = "60";
  private aeEnable = true;
  private audio = true;
  private videoMode = "4096x2160F24";
  private photoFormat = "jpg";
  private sdFree = 28416;
  private readonly sdTotal = 30528;

  handle(cmd: string, params: Record<string, string>): Record<string, unknown> {
    switch (cmd) {
      case "INDEX_PAGE":
        return {
          rval: 0, iq_type: Number(this.iqType), white_balance: String(this.whiteBalance), exposure_value: this.exposure,
          sharpness: 6, sdfree: String(this.sdFree), sdtotal: String(this.sdTotal), video_mode: this.videoMode,
          fw_ver: "SIMULATOR", cam_mode: this.recordingSince ? "1" : "0", ae_enable: this.aeEnable ? "1" : "0",
          shutter_time: this.shutter, iso_value: this.iso,
          ...(this.recordingSince ? { status: "record", record_time: hms((Date.now() - this.recordingSince) / 1000) } : {}),
        };
      case "GET_STATUS":
        return { rval: 0, sdfree: this.sdFree, exposure_value: this.exposure, iso_value: this.iso, shutter_time: this.shutter, white_balance: String(this.whiteBalance), video_mode: this.videoMode };
      case "GET_FW_VERSION":
        return { rval: 0, model: "CGO3 (simulator)", YUNEEC_ver: "SIMULATOR" };
      case "GET_CAM_MODE":
        return { rval: 0, mode: this.camMode };
      case "GET_SPACE_FREE":
        return { rval: 0, param: this.sdFree };
      case "GET_VIDEO_MODE":
        return { rval: 0, video_mode: this.videoMode };
      case "GET_PHOTO_FORMAT":
        return { rval: 0, photo_format: this.photoFormat };
      case "GET_IQ_TYPE":
        return { rval: 0, IQ_type: this.iqType };
      case "GET_AUDIO_SW":
        return { rval: 0, audio_sw: this.audio };
      case "SET_CAM_MODE":
        if (params.mode !== "photo" && params.mode !== "video") return { rval: -13 };
        if (this.recordingSince && params.mode === "photo") return { rval: -14 };
        this.camMode = params.mode;
        return { rval: 0 };
      case "SET_VIDEO_MODE":
        if (!params.vidoe_mode) return { rval: -13 };
        this.videoMode = params.vidoe_mode;
        return { rval: 0 };
      case "SET_IQ_TYPE":
        if (!["0", "1", "2", "3"].includes(params.mode ?? "")) return { rval: -13 };
        this.iqType = params.mode!;
        return { rval: 0 };
      case "SET_WHITEBALANCE_MODE":
      case "SET_WHITEBLANCE_MODE": {
        const wb = Number(params.mode);
        if (![0, 1, 2, 3, 5, 6, 7].includes(wb)) return { rval: -13 };
        this.whiteBalance = wb;
        return { rval: 0 };
      }
      case "SET_EXPOSURE_VALUE":
        this.exposure = params.mode ?? "0.0";
        return { rval: 0 };
      case "SET_SH_TM_ISO":
        this.aeEnable = false;
        this.shutter = params.time ?? this.shutter;
        this.iso = `ISO_${(params.value ?? "100").replace(/^ISO_/, "")}`;
        return { rval: 0 };
      case "SET_AE_ENABLE":
        this.aeEnable = params.mode === "1";
        return { rval: 0 };
      case "SET_PHOTO_FORMAT":
        if (!["jpg", "raw"].includes(params.value ?? "")) return { rval: -13 };
        this.photoFormat = params.value!;
        return { rval: 0 };
      case "SET_AUDIO_SW":
        this.audio = params.mode === "1";
        return { rval: 0 };
      case "START_RECORD":
        if (this.recordingSince) return { rval: -15 };
        this.camMode = "video";
        this.recordingSince = Date.now();
        return { rval: 0 };
      case "STOP_RECORD":
        if (!this.recordingSince) return { rval: -15 };
        this.recordingSince = null;
        this.sdFree = Math.max(0, this.sdFree - 42);
        return { rval: 0 };
      case "TAKE_PHOTO":
        this.sdFree = Math.max(0, this.sdFree - 4);
        return { rval: 0 };
      case "SET_TIME":
        return { rval: 0 };
      case "RESET_DEFAULT":
        Object.assign(this, { iqType: "0", whiteBalance: 0, exposure: "0.0", aeEnable: true, videoMode: "4096x2160F24" });
        return { rval: 0 };
      case "FORMAT_CARD":
        this.sdFree = this.sdTotal;
        return { rval: 0 };
      default:
        return { rval: -14 };
    }
  }
}

function hms(seconds: number): string {
  const s = Math.floor(seconds);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}
