// MD5, which the game writes into a save's header as the checksum of its database. The browser's
// own crypto has no MD5. This is the algorithm of RFC 1321.

const SHIFTS = [[7, 12, 17, 22], [5, 9, 14, 20], [4, 11, 16, 23], [6, 10, 15, 21]];
const SINES = Int32Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);

/** The MD5 of some bytes, as 32 lower-case hex digits. */
export function md5Hex(bytes) {
  // The message ends with a 1 bit, zeros, and its length in bits as 64 bits
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const tailStart = Math.floor(bytes.length / 64) * 64;
  const tail = new Uint8Array(paddedLength - tailStart);
  tail.set(bytes.subarray(tailStart));
  tail[bytes.length - tailStart] = 0x80;
  const tailView = new DataView(tail.buffer);
  tailView.setUint32(tail.length - 8, (bytes.length * 8) >>> 0, true);
  tailView.setUint32(tail.length - 4, Math.floor(bytes.length / 2 ** 29), true);

  const state = Int32Array.of(0x67452301, 0xefcdab89 | 0, 0x98badcfe | 0, 0x10325476);
  const words = new Int32Array(16);
  const addBlocks = (source, end) => {
    const view = new DataView(source.buffer, source.byteOffset, source.byteLength);
    for (let start = 0; start < end; start += 64) {
      for (let i = 0; i < 16; i++) words[i] = view.getInt32(start + i * 4, true);
      let [a, b, c, d] = state;
      for (let i = 0; i < 64; i++) {
        const round = i >> 4;
        const mix = round === 0 ? (b & c) | (~b & d) : round === 1 ? (d & b) | (~d & c) : round === 2 ? b ^ c ^ d : c ^ (b | ~d);
        const word = round === 0 ? i : round === 1 ? (5 * i + 1) & 15 : round === 2 ? (3 * i + 5) & 15 : (7 * i) & 15;
        const sum = (a + mix + SINES[i] + words[word]) | 0;
        const shift = SHIFTS[round][i & 3];
        a = d;
        d = c;
        c = b;
        b = (b + ((sum << shift) | (sum >>> (32 - shift)))) | 0;
      }
      state[0] += a;
      state[1] += b;
      state[2] += c;
      state[3] += d;
    }
  };
  addBlocks(bytes, tailStart);
  addBlocks(tail, tail.length);
  return Array.from(new Uint8Array(state.buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
