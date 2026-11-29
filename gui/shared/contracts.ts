// Shared types between the bridge (Node) and the client (React).
//
// Provenance rule: a value shown to the operator comes from exactly one link
// whose source is live (hardware now), replay (a recorded file), sim (the
// MANAR C++ core simulation) or none. Nothing here is ever synthesized to fill
// a gap; a missing value is null.

// ---------------------------------------------------------------------------
// Model-level hardware facts (product labels). Unit serials and the CGO3 MAC
// live in the git-ignored config/hardware.local.json, never in the code.
// ---------------------------------------------------------------------------

export const Q500_HARDWARE_PROFILE = {
  model: "TYPHOON Q500 4K",
  firmwareTag: "V 1.07",
  inputRating: "11.1V DC 15A (3S LiPo)",
  sr24FccId: "2ACS5-SR24",
  sr24IcId: "11554B-SR24",
  cmiitId: "2015DJ6537",
  cgo3Model: "CGO3 4K",
  cgo3DefaultIp: "192.168.42.1",
  cgo3DefaultRtsp: "rtsp://192.168.42.1/live",
  st10Model: "ST10+",
  st10Battery: "3.6V 5200mAh 18.72Wh",
} as const;

// ---------------------------------------------------------------------------
// MANAR C++ core (core/apps/control.cpp, core/system/*)
// ---------------------------------------------------------------------------

export type ManarComponentName =
  | "thermal_camera"
  | "rgb_camera"
  | "infrared_camera"
  | "fmcw_radar"
  | "speaker"
  | "microphone"
  | "passive_rf"
  | "amber_beacon"
  | "white_strobe"
  | "downward_spotlight"
  | "smoke_marker";

export const MANAR_COMPONENTS: readonly ManarComponentName[] = [
  "thermal_camera",
  "rgb_camera",
  "infrared_camera",
  "fmcw_radar",
  "speaker",
  "microphone",
  "passive_rf",
  "amber_beacon",
  "white_strobe",
  "downward_spotlight",
  "smoke_marker",
] as const;

/** Actuators the core's responsibility notes reserve for explicit operator approval. */
export const CONSEQUENTIAL_COMPONENTS: readonly ManarComponentName[] = [
  "speaker",
  "amber_beacon",
  "white_strobe",
  "downward_spotlight",
  "smoke_marker",
] as const;

export type ManarFlightMode = "Stall" | "Quick" | "Active" | "Inspect" | "Hover";

/** Mirror of core/runtime/runtime.json. */
export interface ManarRuntimeState {
  battery: {
    mode: "normal" | "batterySaveTriggered" | "rtlWarningTriggered" | "emergencyRTL" | "emergencyLandTriggered" | string;
    percentage: number;
  };
  components: Record<ManarComponentName, boolean>;
  control: {
    last_processed_command: number;
  };
  destination: {
    latitude: number;
    longitude: number;
  };
  drone: {
    latitude: number;
    longitude: number;
    /** Bearing of motion in degrees from north; written by the core motion model while moving. */
    heading?: number;
  };
  flight: {
    altitude: number;
    launched: boolean;
    mode: ManarFlightMode | string;
    speed: number;
  };
  mission: {
    enroute: boolean;
    finished: boolean;
    isdestinationhome: boolean;
    last_saved_latitude: number;
    last_saved_longitude: number;
    rescueefound: boolean;
    started: boolean;
    waitingforhelp: boolean;
  };
  search: {
    current_location_id: number;
    destination_searched: boolean;
    optimization_enabled: boolean;
    plan_locked: boolean;
    planned_route_distance_m: number;
    planning_mode: "none" | "greedy_nearest_neighbor" | "operator_defined" | "rtl_home" | string;
    total_locations: number;
  };
}

export interface SearchWaypoint {
  id?: number;
  input_id?: number;
  latitude: number;
  longitude: number;
}

/** Mirror of core/runtime/search_locations.json. */
export interface ManarSearchPlan {
  locked?: boolean;
  optimization_enabled?: boolean;
  planning_mode?: string;
  total_route_distance_m?: number;
  origin?: { latitude: number; longitude: number };
  home?: { latitude: number; longitude: number };
  locations: SearchWaypoint[];
}

/** Mirror of core/configs/slotN/config.json. */
export interface ManarConfigSlot {
  slot_name: string;
  home_base_name: string;
  home_base_latitude: number;
  home_base_longitude: number;
  maximum_altitude: number;
  maximum_speed: number;
  launch_altitude: number;
  quick_speed: number;
  active_speed: number;
  inspect_speed: number;
  hover_speed: number;
  home_arrival_radius: number;
  battery_warning: number;
  battery_rtl_warning: number;
  battery_emergency_rtl: number;
  battery_emergency_land: number;
  starting_battery_percent: number;
  reached_radius: number;
  search_width: number;
  search_height: number;
  row_spacing: number;
}

/** The 13 commands control.cpp understands. CHANGE_MODE: 1 Quick, 2 Active, 3 Inspect, 4 Hover. */
export type ManarCommandPayload =
  | { command: "SET_SEARCH_LOCATIONS"; arguments: { optimize: boolean; locations: Array<{ latitude: number; longitude: number }> } }
  | { command: "START_MISSION" }
  | { command: "LAUNCH_DRONE" }
  | { command: "CHANGE_MODE"; arguments: { value: 1 | 2 | 3 | 4 } }
  | { command: "CHANGE_ALTITUDE"; arguments: { value: number } }
  | { command: "CHANGE_DEST"; arguments: { latitude: number; longitude: number } }
  | { command: "STOP_FLIGHT" }
  | { command: "CHANGE_COMPONENT"; arguments: { component: ManarComponentName; enabled: boolean } }
  | { command: "CHANGE_COMPONENTS"; arguments: { components: ManarComponentName[]; enabled: boolean } }
  | { command: "RESCUEE_FOUND" }
  | { command: "TRANSMIT_INFO" }
  | { command: "RTL" }
  | { command: "RESET_MISSION" };

export type ManarCommandName = ManarCommandPayload["command"];

/** Result of one operator command, from the bridge's point of view. */
export type CommandOutcome =
  | "pending"
  | "rejected_invalid"
  | "rejected_precondition"
  | "acked_applied"
  | "acked_no_effect"
  | "timeout";

export interface CommandStatus {
  /** Bridge-local sequence number (stable React key). */
  seq: number;
  /** Id written to commands.json, or null if the command never reached the core. */
  id: number | null;
  command: string;
  outcome: CommandOutcome;
  note: string | null;
  enqueuedAt: string;
  settledAt: string | null;
}

// ---------------------------------------------------------------------------
// Provenance
// ---------------------------------------------------------------------------

/** live = hardware now; replay = a recorded file; sim = MANAR core simulation; none = no source. */
export type LinkSource = "live" | "replay" | "sim" | "none";

export interface LinkStatus {
  source: LinkSource;
  connected: boolean;
  /** When this link last delivered data (ms since epoch), or null. */
  lastUpdateMs: number | null;
  stale: boolean;
  /** Short operator-facing description, e.g. "MANAR SIM · 2.0 Hz". */
  detail: string;
}

// ---------------------------------------------------------------------------
// CGO3 camera (HTTP CGI at 192.168.42.1, documented in racerxdl/CGO Docs/commands.md)
// ---------------------------------------------------------------------------

/**
 * Ambarella-style result codes. They are NOT in the cited CGO3 documentation;
 * treat every name here as unverified until a real camera returns it.
 */
export const CGO3_RVAL_CODES: Record<number, { name: string; description: string }> = {
  0: { name: "RESULT_OK", description: "Command succeeded" },
  [-1]: { name: "RESULT_UNKNOWN_ERROR", description: "Unknown camera error (unverified code)" },
  [-3]: { name: "RESULT_SESSION_START_FAIL", description: "Session failed to start (unverified code)" },
  [-5]: { name: "RESULT_REACH_MAX_CLNT", description: "Too many Wi-Fi clients (unverified code)" },
  [-7]: { name: "RESULT_JSON_PACKAGE_ERROR", description: "Malformed request (unverified code)" },
  [-8]: { name: "RESULT_JSON_PACKAGE_TIMEOUT", description: "Request timed out in the camera (unverified code)" },
  [-9]: { name: "RESULT_JSON_SYNTAX_ERROR", description: "Response was not valid JSON" },
  [-13]: { name: "RESULT_INVALID_OPTION_VALUE", description: "Unsupported parameter value (unverified code)" },
  [-14]: { name: "RESULT_INVALID_OPERATION", description: "Operation not valid now (unverified code)" },
  [-15]: { name: "RESULT_OPERATION_MISMATCH", description: "Camera state does not allow this (unverified code)" },
  [-16]: { name: "RESULT_HDMI_INSERTED", description: "Blocked while HDMI is connected (unverified code)" },
  [-17]: { name: "RESULT_NO_MORE_SPACE", description: "SD card full (unverified code)" },
  [-18]: { name: "RESULT_CARD_PROTECTED", description: "SD card write-protected (unverified code)" },
  [-20]: { name: "RESULT_PIV_NOT_ALLOWED", description: "Photo during video not allowed (unverified code)" },
  [-21]: { name: "RESULT_SYSTEM_BUSY", description: "Camera busy (unverified code)" },
  [-22]: { name: "RESULT_APP_NOT_READY", description: "Camera app not ready (unverified code)" },
};

export interface Cgo3Status {
  connected: boolean;
  simulated: boolean;
  host: string;
  rtspUrl: string;
  model: string | null;
  fwVersion: string | null;
  camMode: "photo" | "video" | "unknown";
  /** cam_mode exactly as the camera reported it (meaning unverified; see audit F1). */
  rawCamMode: string | null;
  recording: boolean;
  recordTimeSec: number | null;
  videoMode: string | null;
  photoFormat: string | null;
  iqType: string | null;
  whiteBalance: number | null;
  exposureValue: string | null;
  isoValue: string | null;
  shutterTime: string | null;
  aeEnable: boolean | null;
  audioEnabled: boolean | null;
  sharpness: number | null;
  /** Free SD space as the camera reports it (sdfree / param). Unit unverified. */
  sdFree: number | null;
  /** Total SD size as the camera reports it (sdtotal). Unit unverified. */
  sdTotal: number | null;
  lastRval: number | null;
  lastCommand: string | null;
  lastError: string | null;
  lastUpdatedAt: string | null;
  /** Command name the client sends for white balance; spelling to be confirmed on hardware. */
  whiteBalanceCommand: string;
}

export const CGO3_IQ_LABELS: Record<string, string> = {
  "0": "Nature",
  "1": "Gorgeous",
  "2": "RAW",
  "3": "Night",
};

export const CGO3_WB_LABELS: Record<number, string> = {
  0: "Auto",
  1: "Incandescent",
  2: "Sunset",
  3: "Sunny",
  5: "Cloudy",
  6: "Lock WB",
  7: "Fluorescent",
};

export interface Cgo3EndpointSpec {
  cmd: string;
  category: "init" | "read" | "capture" | "settings" | "storage";
  params: Array<{ name: string; example: string; note?: string }>;
  description: string;
  /** Destructive commands need a typed confirmation in live mode. */
  destructive?: boolean;
}

/** Commands documented in racerxdl/CGO Docs/commands.md. */
export const CGO3_COMMAND_CATALOG: Cgo3EndpointSpec[] = [
  { cmd: "INDEX_PAGE", category: "init", params: [], description: "Initialise the camera and return its consolidated status" },
  { cmd: "GET_FW_VERSION", category: "read", params: [], description: "Camera model and YUNEEC_ver firmware version" },
  { cmd: "GET_STATUS", category: "read", params: [], description: "SD free space, EV, ISO, shutter, white balance, video mode" },
  { cmd: "GET_CAM_MODE", category: "read", params: [], description: "Camera mode (field meaning to be confirmed)" },
  { cmd: "GET_SPACE_FREE", category: "read", params: [], description: "Free SD space, returned in 'param'" },
  { cmd: "GET_VIDEO_MODE", category: "read", params: [], description: "Current video mode, e.g. 4096x2160F24" },
  { cmd: "GET_PHOTO_FORMAT", category: "read", params: [], description: "Photo format (jpg or raw)" },
  { cmd: "GET_IQ_TYPE", category: "read", params: [], description: "Image profile (0 Nature, 1 Gorgeous, 2 RAW, 3 Night)" },
  { cmd: "GET_AUDIO_SW", category: "read", params: [], description: "Whether audio recording is enabled" },
  { cmd: "START_RECORD", category: "capture", params: [], description: "Start recording to the CGO3 SD card" },
  { cmd: "STOP_RECORD", category: "capture", params: [], description: "Stop recording" },
  { cmd: "TAKE_PHOTO", category: "capture", params: [], description: "Take a photo" },
  { cmd: "SET_CAM_MODE", category: "settings", params: [{ name: "mode", example: "video", note: "photo or video" }], description: "Switch between photo and video" },
  {
    cmd: "SET_VIDEO_MODE",
    category: "settings",
    params: [{ name: "vidoe_mode", example: "4096x2160F24", note: "The firmware really expects the misspelled key 'vidoe_mode'" }],
    description: "Set video resolution and frame rate",
  },
  { cmd: "SET_IQ_TYPE", category: "settings", params: [{ name: "mode", example: "3" }], description: "Image profile (0 Nature, 1 Gorgeous, 2 RAW, 3 Night)" },
  {
    cmd: "SET_WHITEBALANCE_MODE",
    category: "settings",
    params: [{ name: "mode", example: "0", note: "Documented spelling; confirm on hardware (some sources write SET_WHITEBLANCE_MODE)" }],
    description: "White balance (0 Auto, 1 Incandescent, 2 Sunset, 3 Sunny, 5 Cloudy, 6 Lock WB, 7 Fluorescent)",
  },
  { cmd: "SET_AE_ENABLE", category: "settings", params: [{ name: "mode", example: "1" }], description: "Auto exposure (1 on, 0 off)" },
  {
    cmd: "SET_SH_TM_ISO",
    category: "settings",
    params: [
      { name: "time", example: "60", note: "Shutter, e.g. 30 for 1/30" },
      { name: "value", example: "100", note: "ISO as a plain number per the docs" },
    ],
    description: "Manual shutter time and ISO",
  },
  { cmd: "SET_EXPOSURE_VALUE", category: "settings", params: [{ name: "mode", example: "0.0" }], description: "Exposure compensation" },
  { cmd: "SET_PHOTO_FORMAT", category: "settings", params: [{ name: "value", example: "jpg", note: "jpg or raw" }], description: "Photo format" },
  { cmd: "SET_AUDIO_SW", category: "settings", params: [{ name: "mode", example: "0" }], description: "Audio recording (1 on, 0 off)" },
  { cmd: "SET_TIME", category: "settings", params: [{ name: "time", example: "2026-11-29_10:30:00", note: "yyyy-MM-dd_HH:mm:ss" }], description: "Set the camera clock" },
  { cmd: "RESET_DEFAULT", category: "settings", params: [], description: "Restore camera defaults", destructive: true },
  { cmd: "FORMAT_CARD", category: "storage", params: [], description: "Format the CGO3 SD card", destructive: true },
];

// ---------------------------------------------------------------------------
// Q500 telemetry: only from a FlightLog replay or the SR24 sniffer
// ---------------------------------------------------------------------------

/** Yuneec f_mode codes as documented for Q500/Typhoon logs; labels are descriptive. */
export const YUNEEC_FMODE_TABLE: Record<number, { label: string; badge: string; severity: "ok" | "caution" | "critical" | "info" }> = {
  0: { label: "Stability Mode", badge: "STAB", severity: "info" },
  1: { label: "Stability (Flashing)", badge: "STAB*", severity: "info" },
  2: { label: "Stability (No GPS)", badge: "STAB-NOGPS", severity: "caution" },
  3: { label: "Angle Mode", badge: "ANGLE", severity: "ok" },
  4: { label: "Angle (Flashing)", badge: "ANGLE*", severity: "caution" },
  5: { label: "Angle (No GPS)", badge: "ANGLE-NOGPS", severity: "caution" },
  6: { label: "Smart Mode", badge: "SMART", severity: "ok" },
  7: { label: "Smart (No GPS)", badge: "SMART-NOGPS", severity: "caution" },
  8: { label: "Motors Starting", badge: "START", severity: "info" },
  9: { label: "Temp Calibration", badge: "TEMP-CAL", severity: "info" },
  10: { label: "Pressure Calibration", badge: "BARO-CAL", severity: "info" },
  11: { label: "Accel Calibration", badge: "ACC-CAL", severity: "info" },
  12: { label: "Emergency / Killed", badge: "EMER", severity: "critical" },
  13: { label: "RTH Coming Home", badge: "HOME", severity: "caution" },
  14: { label: "RTH Landing", badge: "LAND", severity: "caution" },
  15: { label: "Binding", badge: "BIND", severity: "info" },
  16: { label: "Ready to Start", badge: "READY", severity: "ok" },
  17: { label: "Waiting for RC", badge: "NO-RC", severity: "critical" },
  18: { label: "Magnetometer Calibration", badge: "MAG-CAL", severity: "info" },
  19: { label: "Unknown Mode", badge: "UNK", severity: "caution" },
  20: { label: "Agility (Rate) Mode", badge: "RATE", severity: "critical" },
  21: { label: "Smart Follow Me", badge: "FOLLOW", severity: "ok" },
  22: { label: "Follow Me (No GPS)", badge: "FOLLOW-NOGPS", severity: "critical" },
  23: { label: "Smart Watch Me", badge: "WATCH", severity: "ok" },
  24: { label: "Watch Me (No GPS)", badge: "WATCH-NOGPS", severity: "critical" },
  26: { label: "Task: Curve Cable Cam", badge: "CCC", severity: "ok" },
  27: { label: "Task: Journey", badge: "JOUR", severity: "ok" },
  28: { label: "Task: Point of Interest", badge: "POI", severity: "ok" },
  29: { label: "Task: Orbit", badge: "ORBIT", severity: "ok" },
  31: { label: "WLAN Only / RC Lost", badge: "NO-RC-WLAN", severity: "critical" },
  32: { label: "IPS Angle Mode", badge: "IPS", severity: "info" },
  33: { label: "Waypoint Mission", badge: "WAYPOINT", severity: "ok" },
};

/** 12-bit ST10+ channel values, only from real Len-29/52 radio frames. */
export interface YuneecRcChannels {
  ch0ThrottleStartStop: number;
  ch1Roll: number;
  ch2Pitch: number;
  ch3Yaw: number;
  ch4FlightSwitch: number;
  ch5HomeSwitch: number;
  ch6CameraTilt: number;
  ch7Sensitivity: number;
}

/** One Q500 telemetry sample. Every numeric field is null when the source did not carry it. */
export interface Q500Frame {
  /** Timestamp exactly as recorded (FlightLog local time) or ISO time for the sniffer. */
  timestamp: string;
  /** Parsed time in ms (FlightLog times are naive local time), or null. */
  timeMs: number | null;
  source: "flightlog_csv" | "sr24_sniffer";
  fskRssiDbm: number | null;
  voltageV: number | null;
  currentA: number | null;
  altitudeM: number | null;
  latitude: number | null;
  longitude: number | null;
  groundSpeedMs: number | null;
  gpsUsed: boolean | null;
  fixType: number | null;
  satellitesNum: number | null;
  /** gps_accH: horizontal accuracy in metres (not HDOP). */
  gpsAccH: number | null;
  rollDeg: number | null;
  pitchDeg: number | null;
  yawDeg: number | null;
  motorStatus: number | null;
  imuStatus: number | null;
  gpsStatus: number | null;
  pressCompassStatus: number | null;
  fMode: number | null;
  fModeLabel: string | null;
  vehicleType: number | null;
  errorFlags1: number | null;
  decodedFlags: string[];
  rc: YuneecRcChannels | null;
}

export interface FlightLogPlaybackState {
  loaded: boolean;
  filename: string | null;
  /** True for the bundled synthetic sample, which is not a real flight. */
  synthetic: boolean;
  totalRows: number;
  currentIndex: number;
  playing: boolean;
  speedMultiplier: number;
  stats: {
    durationSec: number;
    maxAltitudeM: number | null;
    minVoltageV: number | null;
    maxSpeedMs: number | null;
    errorRows: number;
    medianDtMs: number | null;
    missingColumns: string[];
  } | null;
}

// ---------------------------------------------------------------------------
// SR24 / 802.15.4 frame decoder
// ---------------------------------------------------------------------------

export interface DecodedHexField {
  name: string;
  startBit: number;
  bitLength: number;
  rawHex: string;
  value: number | string;
  unit: string;
  notes?: string;
}

export interface DecodedHexPacketResult {
  evidenceId: string;
  frameLengthBytes: number;
  header: {
    len: number;
    /** IEEE 802.15.4 frame control field (0x8841 on Yuneec frames). */
    fcf: string;
    sequenceNum: number;
    destPan: string;
    destAddr: string;
    src: number;
  };
  matchedGroup: string;
  fields: DecodedHexField[];
  decodedFlags: string[];
  limitations: string[];
}

// ---------------------------------------------------------------------------
// Evidence (REA-style: every conclusion carries its evidence and limitations)
// ---------------------------------------------------------------------------

/** synthetic = produced by a simulator, fixture or sample, never by hardware. */
export type EpistemicClass = "observation" | "inference" | "unknown" | "synthetic";

export interface EvidenceRecord {
  evidence_id: string;
  timestamp: string;
  source_type: "cgo3_http" | "cgo3_rtsp" | "sr24_frame" | "flightlog_csv" | "manar_core" | "system_scope" | "detector" | "rea_import";
  epistemic_class: EpistemicClass;
  summary: string;
  sha256: string;
  raw_payload: unknown;
  limitations: string[];
  repro_command?: string;
}

// ---------------------------------------------------------------------------
// Candidate detections (operator flag or the YOLO11n detector only)
// ---------------------------------------------------------------------------

export interface CandidateDetection {
  id: string;
  createdAt: string;
  detector: "OPERATOR_FLAG" | "YOLO11N";
  /** Model confidence for YOLO11N; null for an operator flag. */
  confidence: number | null;
  /** Normalised 0..1 box in the source frame; only for YOLO11N. */
  bbox: { x: number; y: number; w: number; h: number } | null;
  /** Which video produced the detection: live camera or a recorded/training file. */
  frameSource: "live" | "replay" | null;
  sourceLabel: string | null;
  /** Aircraft position when the candidate was raised (not a target fix) and which link it came from. */
  position: { latitude: number; longitude: number; basis: "aircraft_position_at_detection"; source: LinkSource } | null;
  /** Per-sensor support scores; null means not measured. */
  sensorSupport: {
    rgb: number | null;
    thermal: number | null;
    fmcw: number | null;
    acoustic: number | null;
    passiveRf: number | null;
  };
  status: "pending_review" | "approved" | "rejected";
  reviewedAt: string | null;
  snapshotUrl: string | null;
}

// ---------------------------------------------------------------------------
// Logs, video, envelope
// ---------------------------------------------------------------------------

export interface LogEntry {
  id: string;
  timestamp: string;
  /** Core subsystems (MISSION, BATTERY, PAYLOAD, NAV, FLIGHT, CORE) plus bridge ones (BRIDGE, CGO3, VIDEO, SR24, DETECT, REA). */
  subsystem: string;
  level: "INFO" | "WARN" | "CRITICAL";
  message: string;
}

export interface VideoState {
  source: LinkSource;
  kind: "rtsp" | "file" | "none";
  /** e.g. "CGO3 live RTSP" or "RGB Partially Concealed Rescuee.mp4 (training video, not live)". */
  label: string;
  fpsEstimate: number;
  hasFrame: boolean;
  viewers: number;
  lastFrameAt: number | null;
  error: string | null;
}

/** State of the YOLO11n detector that runs on the active video source. */
export interface DetectorState {
  enabled: boolean;
  running: boolean;
  modelReady: boolean;
  framesProcessed: number;
  framesDropped: number;
  lastInferenceMs: number | null;
  error: string | null;
  input: string | null;
}

/** State of the SR24 (802.15.4) sniffer: a CC2531 dongle read through whsniff. */
export interface SnifferState {
  /** false once starting whsniff failed; null until it was tried. */
  available: boolean | null;
  running: boolean;
  channel: number | null;
  framesTotal: number;
  framesMatched: number;
  lastFrameAt: number | null;
  capturePath: string | null;
  error: string | null;
  scan: { running: boolean; results: Array<{ channel: number; frames: number; matched: number }> } | null;
}

export interface CoreSection {
  runtime: ManarRuntimeState;
  searchPlan: ManarSearchPlan;
  activeSlot: number | null;
  config: ManarConfigSlot | null;
  configError: string | null;
  measuredTickHz: number | null;
}

export interface TelemetryEnvelope {
  serverTime: string;
  /** True only when the bridge runs with MANAR_DEV_SIM=1 (camera simulator, demo data). */
  devSimulators: boolean;
  links: { core: LinkStatus; cgo3: LinkStatus; video: LinkStatus; q500: LinkStatus };
  /** Null until the core has written runtime.json. */
  core: CoreSection | null;
  coreProcess: {
    running: boolean;
    ready: boolean;
    lastExit: { code: number | null; signal: string | null; at: number } | null;
    error: string | null;
  };
  cgo3: Cgo3Status | null;
  video: VideoState | null;
  q500: Q500Frame | null;
  flightLog: FlightLogPlaybackState;
  detections: CandidateDetection[];
  detector: DetectorState | null;
  sniffer: SnifferState | null;
  commands: CommandStatus[];
}
