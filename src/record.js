// Saves the picture as an MP4. Frames are timed by the game, not the clock, so the video is
// a steady 60 frames a second however slowly they were drawn.
import { Muxer, ArrayBufferTarget } from 'mp4-muxer';

export const FPS = 60;

export class Recorder {
  constructor(canvas) { this.canvas = canvas; this.active = false; this.starting = false; }
  get busy() { return this.encoder.encodeQueueSize > 3; }

  // Resolves to false when this browser cannot encode video.
  async start() {
    if (this.active || this.starting) return true;
    this.starting = true;
    const width = this.canvas.width & ~1, height = this.canvas.height & ~1;
    const base = { width, height, framerate: FPS, bitrate: Math.min(80e6, Math.round(width * height * FPS * 0.16)) };
    let pick = null;
    if (typeof VideoEncoder !== 'undefined')
      for (const [codec, name] of [['avc1.640034', 'avc'], ['avc1.4d0034', 'avc'], ['vp09.00.51.08', 'vp9']]) {
        try { if ((await VideoEncoder.isConfigSupported({ ...base, codec })).supported) { pick = { codec, name }; break; } } catch { /* try the next one */ }
      }
    this.starting = false;
    if (!pick) return false;
    this.size = [this.canvas.width, this.canvas.height];
    this.muxer = new Muxer({ target: new ArrayBufferTarget(), fastStart: 'in-memory', video: { codec: pick.name, width, height, frameRate: FPS } });
    this.encoder = new VideoEncoder({ output: (chunk, meta) => this.muxer.addVideoChunk(chunk, meta), error: e => { console.error(e); this.active = false; } });
    this.encoder.configure({ ...base, codec: pick.codec });
    this.rect = { x: 0, y: 0, width, height };
    this.frames = 0;
    this.active = true;
    return true;
  }

  // Call straight after drawing.
  add() {
    const frame = new VideoFrame(this.canvas, { timestamp: this.frames * 1e6 / FPS, duration: 1e6 / FPS, visibleRect: this.rect });
    this.encoder.encode(frame, { keyFrame: this.frames % FPS === 0 });
    frame.close();
    this.frames++;
  }
  get resized() { return this.canvas.width !== this.size[0] || this.canvas.height !== this.size[1]; }

  async stop() {
    if (!this.active) return null;
    this.active = false;
    await this.encoder.flush();
    this.encoder.close();
    this.muxer.finalize();
    return new Blob([this.muxer.target.buffer], { type: 'video/mp4' });
  }
}
