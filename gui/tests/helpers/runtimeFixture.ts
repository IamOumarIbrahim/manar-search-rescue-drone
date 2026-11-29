import type { ManarRuntimeState } from "../../shared/contracts";

/** A hand-written runtime.json in the shape the core writes after resetRuntime(). */
export function runtimeFixture(patch: {
  flight?: Partial<ManarRuntimeState["flight"]>;
  mission?: Partial<ManarRuntimeState["mission"]>;
  search?: Partial<ManarRuntimeState["search"]>;
  drone?: Partial<ManarRuntimeState["drone"]>;
  destination?: Partial<ManarRuntimeState["destination"]>;
  components?: Partial<ManarRuntimeState["components"]>;
} = {}): ManarRuntimeState {
  return {
    battery: { mode: "normal", percentage: 100 },
    components: {
      amber_beacon: false, downward_spotlight: false, fmcw_radar: false, infrared_camera: false, microphone: false,
      passive_rf: false, rgb_camera: true, smoke_marker: false, speaker: false, thermal_camera: true, white_strobe: false,
      ...patch.components,
    },
    control: { last_processed_command: 0 },
    destination: { latitude: 25.276987, longitude: 55.296249, ...patch.destination },
    drone: { latitude: 25.276987, longitude: 55.296249, ...patch.drone },
    flight: { altitude: 0, launched: false, mode: "Stall", speed: 0, ...patch.flight },
    mission: {
      enroute: false, finished: false, isdestinationhome: false, last_saved_latitude: 0, last_saved_longitude: 0,
      rescueefound: false, started: false, waitingforhelp: false, ...patch.mission,
    },
    search: {
      current_location_id: 0, destination_searched: false, optimization_enabled: false, plan_locked: false,
      planned_route_distance_m: 0, planning_mode: "none", total_locations: 0, ...patch.search,
    },
  };
}
