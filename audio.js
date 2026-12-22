'use strict';
class Soundscape {
  constructor(onError) {
    this.onError = onError;
    this.ctx = null;
    this.master = null;
    this.envelope = null;
    this.channels = {};
    this.buffers = new Map();
    this.running = false;
    this.generation = 0;
    this.fade = 1;
    this.mute = false;
    this.volumes = { nature: 0.55, music: 0.35 };
    this.custom = null;
  }
  async unlock() {
    if (!this.ctx) {
      const BrowserAudio = window.AudioContext || window.webkitAudioContext;
      if (!BrowserAudio || location.protocol === 'file:') return;
      try {
        this.ctx = new BrowserAudio({ sampleRate: 32000 });
      } catch {
        this.ctx = new BrowserAudio();
      }
      this.master = this.ctx.createGain();
      this.envelope = this.ctx.createGain();
      this.master.gain.value = 0;
      this.master.connect(this.envelope);
      this.envelope.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }
  async load(id) {
    if (this.buffers.has(id)) return this.buffers.get(id);
    const promise = (async () => {
      const array =
        id === 'custom'
          ? await this.custom.arrayBuffer()
          : await (await fetch(assetAudio(id))).arrayBuffer();
      const buffer = await this.ctx.decodeAudioData(array);
      // Make a seamless loop by crossfading matching ends into a shorter buffer.
      const fade = Math.min(
        Math.floor(buffer.sampleRate * 1.35),
        Math.floor(buffer.length / 5),
      );
      const result = this.ctx.createBuffer(
        buffer.numberOfChannels,
        buffer.length - fade,
        buffer.sampleRate,
      );
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const input = buffer.getChannelData(c),
          output = result.getChannelData(c);
        output.set(input.subarray(fade, buffer.length - fade));
        for (let i = 0; i < fade; i++) {
          const blend = i / Math.max(1, fade - 1);
          output[buffer.length - 2 * fade + i] =
            input[buffer.length - fade + i] * (1 - blend) + input[i] * blend;
        }
      }
      return result;
    })();
    this.buffers.set(id, promise);
    promise.catch(() => {
      if (this.buffers.get(id) === promise) this.buffers.delete(id);
    });
    return promise;
  }
  changeCustom(file) {
    this.custom = file;
    this.buffers.delete('custom');
  }
  async setChannel(kind, tracks) {
    const previous = this.channels[kind];
    const key = JSON.stringify(tracks);
    if (previous?.key === key) return;
    const channel = { key, tracks, nodes: [], gain: null };
    this.channels[kind] = channel;
    const activeTracks = new Set(
      Object.values(this.channels).flatMap((item) => item.tracks.map(([id]) => id)),
    );
    for (const id of this.buffers.keys()) {
      if (!activeTracks.has(id)) this.buffers.delete(id);
    }
    if (previous) this.retire(previous);
    if (!this.running || !tracks.length) return;
    if (this.ctx) {
      const gate = this.ctx.createGain();
      channel.gain = gate;
      gate.gain.value = 0;
      gate.connect(this.master);
      await Promise.all(
        tracks.map(async ([id, volume]) => {
          try {
            const buffer = await this.load(id);
            if (this.channels[kind] !== channel || !this.running) return;
            const src = this.ctx.createBufferSource(),
              gain = this.ctx.createGain();
            src.buffer = buffer;
            src.loop = true;
            gain.gain.value = channel.tracks.find((track) => track[0] === id)?.[1] ?? volume;
            src.connect(gain);
            gain.connect(gate);
            src.start();
            channel.nodes.push({ src, gain, id });
          } catch (e) {
            if (this.channels[kind] === channel && this.running)
              this.onError('Cette piste audio n’a pas pu être lue.');
          }
        }),
      );
      if (this.channels[kind] === channel && this.running) this.refresh();
    } else {
      // Direct file opening uses native audio. The localhost/PWA version uses Web Audio.
      for (const [id, volume] of tracks) {
        if (id === 'custom' && !this.custom) continue;
        const url = id === 'custom' ? URL.createObjectURL(this.custom) : assetAudio(id);
        const el = new Audio(url);
        el.loop = true;
        el.volume = 0;
        channel.nodes.push({ el, volume, id, url: id === 'custom' ? url : null });
        el.play().catch(() =>
          this.onError('Lecture audio indisponible : ouvrez CardioZen via le lanceur.'),
        );
      }
      this.refresh();
    }
  }
  retire(channel, seconds = 0.65) {
    if (channel.gain && this.ctx) {
      const now = this.ctx.currentTime;
      channel.gain.gain.cancelScheduledValues(now);
      channel.gain.gain.setTargetAtTime(0, now, Math.max(0.03, seconds / 4));
      for (const { src } of channel.nodes) {
        try {
          src.stop(now + seconds + 0.08);
        } catch {}
      }
      setTimeout(() => channel.gain.disconnect(), (seconds + 0.3) * 1000);
    } else
      for (const item of channel.nodes) {
        if (!item.el) continue;
        const initial = item.el.volume,
          start = performance.now();
        const interval = setInterval(() => {
          const t = Math.min(1, (performance.now() - start) / (seconds * 1000));
          item.el.volume = initial * (1 - t);
          if (t === 1) {
            clearInterval(interval);
            item.el.pause();
            if (item.url) URL.revokeObjectURL(item.url);
          }
        }, 45);
      }
  }
  async start(nature, music, remaining) {
    const requested = performance.now();
    const generation = ++this.generation;
    this.running = true;
    this.fade = 1;
    this.channels = {};
    try {
      await this.unlock();
    } catch {
      this.onError('Le navigateur n’a pas autorisé la lecture audio.');
    }
    if (!this.running || generation !== this.generation) return;
    if (this.envelope && this.ctx) {
      const now = this.ctx.currentTime,
        left = Math.max(0, remaining - (performance.now() - requested) / 1000),
        gain = this.envelope.gain;
      gain.cancelScheduledValues(now);
      gain.setValueAtTime(Math.min(1, left / 7), now);
      if (left > 7) gain.setValueAtTime(1, now + left - 7);
      gain.linearRampToValueAtTime(0, now + Math.max(0.001, left));
    }
    this.setChannel('nature', nature);
    this.setChannel('music', music);
    this.refresh();
  }
  stop(seconds = 0.8) {
    this.running = false;
    ++this.generation;
    for (const channel of Object.values(this.channels)) this.retire(channel, seconds);
    this.channels = {};
    this.buffers.clear();
    if (this.master && this.ctx)
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, Math.max(0.025, seconds / 4));
  }
  setTrackVolume(kind, id, value) {
    const channel = this.channels[kind];
    if (!channel) return;
    const track = channel.tracks.find((track) => track[0] === id);
    if (track) track[1] = value;
    channel.key = JSON.stringify(channel.tracks);
    for (const node of channel.nodes) {
      if (node.id !== id) continue;
      if (node.gain && this.ctx)
        node.gain.gain.setTargetAtTime(value, this.ctx.currentTime, 0.15);
      if (node.el) node.volume = value;
    }
    this.refresh();
  }
  refresh() {
    const target = this.running && !this.mute ? this.fade : 0;
    if (this.master && this.ctx) {
      const now = this.ctx.currentTime;
      this.master.gain.setTargetAtTime(this.running && !this.mute ? 1 : 0, now, 0.13);
      for (const [kind, channel] of Object.entries(this.channels))
        if (channel.gain)
          channel.gain.gain.setTargetAtTime(this.volumes[kind] * 0.72, now, 0.2);
    } else
      for (const [kind, channel] of Object.entries(this.channels))
        for (const item of channel.nodes) {
          if (item.el)
            item.el.volume = Math.min(1, target * this.volumes[kind] * item.volume * 0.72);
        }
  }
}
