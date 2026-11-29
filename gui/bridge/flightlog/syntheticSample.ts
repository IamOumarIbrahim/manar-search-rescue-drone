/**
 * A made-up Q500 flight in the Telemetry_*.csv format, for trying the replay
 * UI without a real log. It is not a recording of any aircraft.
 */
export function generateSyntheticSampleCsv(): string {
  const header =
    ",fsk_rssi,voltage,current,altitude,latitude,longitude,tas,gps_used,fix_type,satellites_num,roll,yaw,pitch,motor_status,imu_status,gps_status,cgps_used,press_compass_status,f_mode,gps_pos_used,vehicle_type,error_flags1,gps_accH";
  const rows: string[] = [header];
  const baseLat = 25.276987;
  const baseLon = 55.296249;
  const total = 240;
  for (let i = 0; i < total; i++) {
    const tMs = i * 500;
    const d = new Date(Date.UTC(2026, 10, 29, 16, 14, 0, 0) + tMs);
    const pad = (n: number, w = 2) => String(n).padStart(w, "0");
    const ts = `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}:${pad(d.getUTCMilliseconds(), 3)}`;
    const phase = i / total;
    const alt = phase < 0.1 ? phase * 350 : phase > 0.9 ? (1 - phase) * 350 : 35 + Math.sin(i * 0.15) * 1.4;
    const latOffset = phase < 0.8 ? Math.sin(phase * Math.PI * 2.2) * 0.0011 : (1 - phase) * 0.002;
    const lonOffset = phase < 0.8 ? phase * 0.0018 : (1 - phase) * 0.0018;
    const voltage = (12.4 - phase * 1.45).toFixed(2);
    const rssi = Math.round(-44 - phase * 18 + Math.sin(i * 0.3) * 3);
    const yaw = ((90 + i * 2.8) % 360).toFixed(2);
    const roll = (Math.sin(i * 0.25) * 4.2).toFixed(2);
    const pitch = (-3.5 + Math.cos(i * 0.2) * 1.8).toFixed(2);
    const speed = (phase < 0.06 || phase > 0.94 ? 0.2 : 7.8 + Math.sin(i * 0.2) * 0.9).toFixed(2);
    const fMode = i < 4 ? 16 : phase > 0.82 ? 13 : i % 30 < 15 ? 3 : 6;
    const err = Number(voltage) < 11.15 ? 1 : 0;
    rows.push(`${ts},${rssi},${voltage},0.0,${alt.toFixed(2)},${(baseLat + latOffset).toFixed(6)},${(baseLon + lonOffset).toFixed(6)},${speed},true,3,15,${roll},${yaw},${pitch},15,97,1,1,21,${fMode},true,2,${err},1.25`);
  }
  return rows.join("\n");
}
