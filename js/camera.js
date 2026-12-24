import { uid } from './lib/utils.js';

/** 摄像头取景、视觉参考线、抓拍与录像 */
export class CameraController {
  constructor(video, overlay) {
    this.video = video;
    this.overlay = overlay;
    this.ctx = overlay.getContext('2d');
    this.stream = null;
    this.facing = 'environment';
    this.recorder = null;
    this.chunks = [];
    this.guide = 'none';
    this.calibration = { scale: 1, offsetX: 0, offsetY: 0, opacity: 0.75 };
    this.onStatus = () => {};
    this.onRecTick = () => {};
    this._recTimer = null;
    this._recStart = 0;
  }

  async start(facing = this.facing) {
    this.stop();
    this.facing = facing;
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error('当前环境不支持摄像头（需要 HTTPS 或 localhost）');
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
    this.stream = stream;
    this.video.srcObject = stream;
    await this.video.play().catch(() => {});
    this.resizeOverlay();
    this.onStatus({ active: true, facing, torch: this.hasTorch() });
    return stream;
  }

  stop() {
    if (this._recTimer) { clearInterval(this._recTimer); this._recTimer = null; }
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video.srcObject = null;
    this.onStatus({ active: false, facing: this.facing, torch: false });
  }

  hasTorch() {
    const t = this.stream?.getVideoTracks?.()[0];
    return !!t?.getCapabilities?.().torch;
  }

  async toggleTorch() {
    const t = this.stream?.getVideoTracks?.()[0];
    if (!t) return false;
    const caps = t.getCapabilities();
    if (!caps.torch) return false;
    const next = !t.getSettings().torch;
    await t.applyConstraints({ advanced: [{ torch: next }] });
    return next;
  }

  async setZoom(value) {
    const t = this.stream?.getVideoTracks?.()[0];
    if (!t?.getCapabilities?.().zoom) return false;
    await t.applyConstraints({ advanced: [{ zoom: value }] });
    return true;
  }

  resizeOverlay() {
    const w = this.video.videoWidth || 1280;
    const h = this.video.videoHeight || 720;
    if (this.overlay.width !== w || this.overlay.height !== h) {
      this.overlay.width = w;
      this.overlay.height = h;
    }
    this.drawOverlay();
  }

  setGuide(guide) { this.guide = guide; this.drawOverlay(); }
  setCalibration(patch) { Object.assign(this.calibration, patch); this.drawOverlay(); }

  drawOverlay(ctx = this.ctx, w = this.overlay.width, h = this.overlay.height) {
    ctx.clearRect(0, 0, w, h);
    if (this.guide === 'none') return;
    const { scale, offsetX, offsetY, opacity } = this.calibration;
    ctx.save();
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = '#ff8a3d';
    ctx.fillStyle = '#ff8a3d';
    ctx.lineWidth = Math.max(2, w * 0.0028);
    ctx.setLineDash([w * 0.012, w * 0.008]);

    // 以半场为基准：宽 15m，半场长 14m；按画面高度自适应
    const unit = (h * 0.46 / 14) * scale;
    const cx = w / 2 + offsetX * w;
    const baseY = h * 0.90 + offsetY * h;
    const m = v => v * unit;
    const rimY = baseY - m(1.575);
    const arc = (x, y, r, a0, a1) => { ctx.beginPath(); ctx.arc(x, y, r, a0, a1); ctx.stroke(); };

    if (this.guide === 'three') {
      // 篮筐中心距端线 1.575m；三分弧半径 6.75m，底角直线距边线 0.9m
    const cornerX = m(6.6);
      const arcHalf = Math.sqrt(6.75 * 6.75 - 5.4 * 5.4) * unit;
      ctx.strokeRect(cx - m(7.5), baseY - m(14), m(15), m(14));
      ctx.beginPath();
      ctx.moveTo(cx - cornerX, baseY);
      ctx.lineTo(cx - cornerX, rimY - arcHalf);
      ctx.moveTo(cx + cornerX, baseY);
      ctx.lineTo(cx + cornerX, rimY - arcHalf);
      ctx.stroke();
      arc(cx, rimY, m(6.75), Math.PI + Math.asin(arcHalf / m(6.75)), -Math.asin(arcHalf / m(6.75)));
      // 篮板与篮圈
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.moveTo(cx - m(0.9), baseY - m(1.2));
      ctx.lineTo(cx + m(0.9), baseY - m(1.2));
      ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, rimY, m(0.225), 0, Math.PI * 2); ctx.stroke();
      this.label(ctx, 'FIBA 3PT 6.75m / 底角 6.60m', cx + m(2.2), rimY - m(6.3), w);
    } else if (this.guide === 'key') {
      // 罚球区 4.9m 宽 × 5.8m 长；限制区半径 1.25m
      ctx.strokeRect(cx - m(2.45), baseY - m(5.8), m(4.9), m(5.8));
      arc(cx, baseY - m(1.575), m(1.25), Math.PI, 0);
      ctx.setLineDash([]);
      arc(cx, baseY - m(1.575), m(1.8), Math.PI, 0); // 罚球圈
      ctx.beginPath(); ctx.arc(cx, rimY, m(0.225), 0, Math.PI * 2); ctx.stroke();
      this.label(ctx, '限制区 R=1.25m / 3秒区', cx - m(4.6), baseY - m(2.2), w);
    } else if (this.guide === 'halftime') {
      const midY = baseY - m(14);
      ctx.beginPath(); ctx.moveTo(0, midY); ctx.lineTo(w, midY); ctx.stroke();
      ctx.setLineDash([]);
      arc(cx, midY, m(1.8), 0, Math.PI * 2);
      this.label(ctx, '中线 / 8秒线 · 中圈 1.8m', cx + m(2.2), midY - m(0.5), w);
    } else if (this.guide === 'sideline') {
      ctx.setLineDash([]);
      ctx.strokeRect(cx - m(7.5), baseY - m(28), m(15), m(28));
      this.label(ctx, 'FIBA 场地 28m × 15m（示意）', cx - m(6.8), baseY - m(27.2), w);
    }
    ctx.restore();
  }

  label(ctx, text, x, y, w) {
    ctx.save();
    ctx.setLineDash([]);
    ctx.font = `600 ${Math.max(12, w * 0.016)}px system-ui, sans-serif`;
    ctx.fillStyle = '#ffb27a';
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  capture(withGuide = true) {
    const w = this.video.videoWidth || 1280;
    const h = this.video.videoHeight || 720;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    if (this.stream) ctx.drawImage(this.video, 0, 0, w, h);
    else {
      ctx.fillStyle = '#0d1422';
      ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#94a3b8';
      ctx.font = `500 ${Math.round(w * 0.026)}px system-ui`;
      ctx.textAlign = 'center';
      ctx.fillText('无摄像头信号 · 请使用「导入画面」', w / 2, h / 2);
      ctx.textAlign = 'left';
    }
    if (withGuide) this.drawOverlay(ctx, w, h);
    return new Promise(resolve => c.toBlob(b => resolve(b), 'image/jpeg', 0.9));
  }

  startRecording(withGuide = true) {
    if (!this.stream && !this.video.srcObject) throw new Error('请先开启摄像头或导入视频');
    const w = this.video.videoWidth || 1280;
    const h = this.video.videoHeight || 720;
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    this._drawFrame = () => {
      if (this.video.readyState >= 2) ctx.drawImage(this.video, 0, 0, w, h);
      if (withGuide) this.drawOverlay(ctx, w, h);
      requestAnimationFrame(this._drawFrame);
    };
    this._drawFrame();
    const canvasStream = c.captureStream(30);
    const types = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'];
    const mimeType = types.find(t => MediaRecorder.isTypeSupported?.(t)) || '';
    this.recorder = new MediaRecorder(canvasStream, mimeType ? { mimeType } : undefined);
    this.chunks = [];
    this.recorder.ondataavailable = e => { if (e.data?.size) this.chunks.push(e.data); };
    this.recorder.start(250);
    this._recStart = Date.now();
    this._recTimer = setInterval(() => this.onRecTick((Date.now() - this._recStart) / 1000), 200);
    this.onStatus({ recording: true });
  }

  stopRecording() {
    return new Promise(resolve => {
      if (!this.recorder || this.recorder.state === 'inactive') return resolve(null);
      const mimeType = this.recorder.mimeType || 'video/webm';
      this.recorder.onstop = () => {
        if (this._recTimer) { clearInterval(this._recTimer); this._recTimer = null; }
        if (this._drawFrame) cancelAnimationFrame(this._drawFrame);
        const blob = new Blob(this.chunks, { type: mimeType });
        this.chunks = [];
        this.recorder = null;
        this.onStatus({ recording: false });
        resolve(blob);
      };
      this.recorder.stop();
    });
  }
}

/** 抓拍画面标注（画笔 / 圆圈 / 箭头 / 撤销） */
export class Annotator {
  constructor(canvas, image) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.image = image;
    this.tool = 'circle';
    this.color = '#ff5a1f';
    this.strokes = [];
    this.current = null;
    this.canvas.width = image.naturalWidth || image.width;
    this.canvas.height = image.naturalHeight || image.height;
    this.redraw();
    this._bind();
  }

  _pos(e) {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * this.canvas.width / r.width,
      y: (e.clientY - r.top) * this.canvas.height / r.height,
    };
  }

  _bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', e => {
      c.setPointerCapture(e.pointerId);
      this.current = { tool: this.tool, color: this.color, points: [this._pos(e)] };
      this.strokes.push(this.current);
      this.redraw();
    });
    c.addEventListener('pointermove', e => {
      if (!this.current) return;
      this.current.points.push(this._pos(e));
      this.redraw();
    });
    c.addEventListener('pointerup', () => { this.current = null; });
    c.addEventListener('pointercancel', () => { this.current = null; });
  }

  setTool(tool) { this.tool = tool; }
  setColor(color) { this.color = color; }
  undo() { this.strokes.pop(); this.redraw(); }
  clear() { this.strokes = []; this.redraw(); }

  redraw() {
    const { ctx, canvas, image } = this;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const lw = Math.max(3, canvas.width * 0.004);
    for (const s of this.strokes) {
      const pts = s.points;
      if (!pts?.length) continue;
      ctx.save();
      ctx.strokeStyle = s.color;
      ctx.lineWidth = lw;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (s.tool === 'pen') {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      } else if (s.tool === 'circle') {
        const a = pts[0], b = pts[pts.length - 1];
        const r = Math.hypot(b.x - a.x, b.y - a.y);
        ctx.beginPath(); ctx.arc(a.x, a.y, Math.max(r, lw), 0, Math.PI * 2); ctx.stroke();
      } else if (s.tool === 'arrow') {
        const a = pts[0], b = pts[pts.length - 1];
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const head = lw * 4;
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(ang - 0.45), b.y - head * Math.sin(ang - 0.45));
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - head * Math.cos(ang + 0.45), b.y - head * Math.sin(ang + 0.45));
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  toBlob() {
    return new Promise(resolve => this.canvas.toBlob(b => resolve(b), 'image/jpeg', 0.92));
  }
}

export function createMediaId() { return uid('ev'); }
