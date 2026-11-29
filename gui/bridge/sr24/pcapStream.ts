/** One IEEE 802.15.4 MAC frame from a pcap stream, without the FCS. */
export interface Frame802154 {
  timestampMs: number;
  data: Buffer;
  linkType: number;
}

const LINKTYPE_WITH_FCS = 195;
const LINKTYPE_NO_FCS = 230;

/**
 * Incremental pcap reader for whsniff's stdout (link type 195 with FCS, or
 * 230 without). Chunks may split headers and records anywhere.
 */
export class PcapStreamParser {
  private buffer = Buffer.alloc(0);
  private littleEndian: boolean | null = null;
  private nanos = false;
  private linkType: number | null = null;

  push(chunk: Buffer): Frame802154[] {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    const out: Frame802154[] = [];
    if (this.linkType === null) {
      if (this.buffer.length < 24) return out;
      const magicLe = this.buffer.readUInt32LE(0);
      if (magicLe === 0xa1b2c3d4 || magicLe === 0xa1b23c4d) this.littleEndian = true;
      else if (this.buffer.readUInt32BE(0) === 0xa1b2c3d4 || this.buffer.readUInt32BE(0) === 0xa1b23c4d) this.littleEndian = false;
      else throw new Error("Not a pcap stream (bad magic number).");
      const magic = this.littleEndian ? magicLe : this.buffer.readUInt32BE(0);
      this.nanos = magic === 0xa1b23c4d;
      const linkType = this.u32(20);
      if (linkType !== LINKTYPE_WITH_FCS && linkType !== LINKTYPE_NO_FCS) {
        throw new Error(`Capture link type ${linkType} is not IEEE 802.15.4 (expected 195 or 230).`);
      }
      this.linkType = linkType;
      this.buffer = this.buffer.subarray(24);
    }
    while (this.buffer.length >= 16) {
      const included = this.u32(8);
      if (this.buffer.length < 16 + included) break;
      const seconds = this.u32(0);
      const fraction = this.u32(4);
      const frame = this.buffer.subarray(16, 16 + included);
      this.buffer = this.buffer.subarray(16 + included);
      const data = this.linkType === LINKTYPE_WITH_FCS && frame.length >= 2 ? frame.subarray(0, frame.length - 2) : frame;
      out.push({
        timestampMs: seconds * 1000 + Math.floor(this.nanos ? fraction / 1e6 : fraction / 1e3),
        data: Buffer.from(data),
        linkType: this.linkType,
      });
    }
    return out;
  }

  private u32(offset: number): number {
    return this.littleEndian ? this.buffer.readUInt32LE(offset) : this.buffer.readUInt32BE(offset);
  }
}
