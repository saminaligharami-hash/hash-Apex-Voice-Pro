(() => {
  if (window.__micMaxInjectorReady) return;
  window.__micMaxInjectorReady = true;

  const DEFAULTS = {
    enabled: true,
    gainDb: 24,
    thresholdDb: -24,
    knee: 40,
    ratio: 6,
    attack: 0.0001,
    release: 0.03,
    lowShelfDb: 10,
    presenceDb: 8,
    highShelfDb: 9,
    noiseGateDb: -52,
    limiterDb: -0.5,
    drive: 2.5,
    loudness: 12.0,
    maxBoost: 24,
    sustain: true,
    sustainTargetDb: -4,
    sustainMaxGain: 40,
    forceRawMic: true,
    reverbEnabled: false,
    reverbDelay: 0.08,
    reverbFeedback: 0.35,
    reverbWet: 0.25,
    voiceMode: 'natural'
  };

  const state = {
    config: { ...DEFAULTS },
    pipelines: new Set(),
    bgAudioEl: null,
    bgMediaGainVal: 1.2
  };

  const clamp = (v, min, max) => Math.min(max, Math.max(min, Number.isFinite(Number(v)) ? Number(v) : min));
  const dbToLinear = (db) => Math.pow(10, db / 20);

  function makeSaturationCurve(amount = 0.5) {
    const k = Math.max(0.0001, amount * 120);
    const n = 4096;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((Math.PI + k) * x) / (Math.PI + k * Math.abs(x));
    }
    return curve;
  }

  function applyPipeline(pipeline, raw) {
    if (!pipeline || !raw) return;
    const c = raw.enabled ? raw : {
      ...raw, lowShelfDb: 0, presenceDb: 0, highShelfDb: 0,
      loudness: 1, gainDb: 0, drive: 0, reverbEnabled: false, voiceMode: 'natural'
    };
    const { ctx, nodes } = pipeline;
    const now = ctx.currentTime;

    let low = c.lowShelfDb;
    let pres = c.presenceDb;
    let high = c.highShelfDb;
    let formantFreq = 1200;
    let formantGain = 0;
    let modGainVal = 0;
    let modFreq = 45;

    // Smooth Zero-Pop Voice FX Presets
    switch (c.voiceMode) {
      case 'anime':
        low = -14; pres = 12; high = 18; formantFreq = 2600; formantGain = 14;
        break;
      case 'baby':
        low = -18; pres = 15; high = 22; formantFreq = 3100; formantGain = 16;
        break;
      case 'deep':
        low = 22; pres = -6; high = -16; formantFreq = 320; formantGain = 12;
        break;
      case 'chipmunk':
        low = -24; pres = 18; high = 24; formantFreq = 3600; formantGain = 18;
        break;
      case 'robot':
        low = 6; pres = 10; high = 8; modGainVal = 0.45; modFreq = 55;
        break;
      case 'helium':
        low = -22; pres = 14; high = 26; formantFreq = 4100; formantGain = 16;
        break;
      case 'radio':
        low = -20; pres = 20; high = -18; formantFreq = 1600; formantGain = 15;
        break;
    }

    nodes.low.gain.setTargetAtTime(low, now, 0.01);
    nodes.pres.gain.setTargetAtTime(pres, now, 0.01);
    nodes.high.gain.setTargetAtTime(high, now, 0.01);
    nodes.formant.frequency.setTargetAtTime(formantFreq, now, 0.01);
    nodes.formant.gain.setTargetAtTime(formantGain, now, 0.01);
    nodes.modOsc.frequency.setTargetAtTime(modFreq, now, 0.01);
    nodes.modDepth.gain.setTargetAtTime(modGainVal, now, 0.01);

    nodes.loudness.gain.setTargetAtTime(clamp(c.loudness, 0.5, 24), now, 0.01);
    nodes.gain.gain.setTargetAtTime(dbToLinear(clamp(c.gainDb, 0, 36)), now, 0.01);
    nodes.saturator.curve = makeSaturationCurve(c.drive);

    nodes.reverbDelay.delayTime.setTargetAtTime(clamp(c.reverbDelay, 0.01, 0.45), now, 0.01);
    nodes.reverbFeedback.gain.setTargetAtTime(c.reverbEnabled ? clamp(c.reverbFeedback, 0, 0.75) : 0, now, 0.01);
    nodes.reverbWet.gain.setTargetAtTime(c.reverbEnabled ? clamp(c.reverbWet, 0, 0.65) : 0, now, 0.01);
    nodes.limiter.threshold.setTargetAtTime(clamp(c.limiterDb, -24, 0), now, 0.01);
    if (nodes.bgGain) {
      nodes.bgGain.gain.setTargetAtTime(state.bgMediaGainVal, now, 0.01);
    }
  }

  function build(stream) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC || !stream.getAudioTracks().length) return stream;

    const ctx = new AC({ latencyHint: 'interactive' });
    const source = ctx.createMediaStreamSource(stream);

    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 75;

    const low = ctx.createBiquadFilter();
    low.type = 'lowshelf';
    low.frequency.value = 200;

    const pres = ctx.createBiquadFilter();
    pres.type = 'peaking';
    pres.frequency.value = 3200;
    pres.Q.value = 1.4;

    const formant = ctx.createBiquadFilter();
    formant.type = 'peaking';
    formant.frequency.value = 1200;
    formant.Q.value = 2.2;

    const high = ctx.createBiquadFilter();
    high.type = 'highshelf';
    high.frequency.value = 6000;

    // Smooth Ring Modulator for Robot FX (Zero Pop)
    const modOsc = ctx.createOscillator();
    modOsc.type = 'sine';
    modOsc.frequency.value = 55;
    const modDepth = ctx.createGain();
    modDepth.gain.value = 0;
    const modVca = ctx.createGain();
    modVca.gain.value = 1.0;
    modOsc.connect(modDepth);
    modDepth.connect(modVca.gain);
    modOsc.start();

    const comp1 = ctx.createDynamicsCompressor();
    comp1.threshold.value = -24;
    comp1.knee.value = 40;
    comp1.ratio.value = 8;
    comp1.attack.value = 0.0005;
    comp1.release.value = 0.03;

    const loudness = ctx.createGain();
    const gain = ctx.createGain();
    const saturator = ctx.createWaveShaper();
    saturator.oversample = '4x';
    const sustain = ctx.createGain();
    sustain.gain.value = 1;

    const reverbDelay = ctx.createDelay(0.5);
    const reverbFeedback = ctx.createGain();
    const reverbWet = ctx.createGain();

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -0.5;
    limiter.knee.value = 0;
    limiter.ratio.value = 20;
    limiter.attack.value = 0.0001;
    limiter.release.value = 0.015;

    const meter = ctx.createAnalyser();
    meter.fftSize = 512;

    const dst = ctx.createMediaStreamDestination();

    // Background Media Mixer Node
    const bgGain = ctx.createGain();
    bgGain.gain.value = state.bgMediaGainVal;
    if (state.bgAudioEl) {
      try {
        const bgSrc = ctx.createMediaElementSource(state.bgAudioEl);
        bgSrc.connect(bgGain);
        bgGain.connect(limiter);
      } catch (_) {}
    }

    source.connect(hp);
    hp.connect(low);
    low.connect(pres);
    pres.connect(formant);
    formant.connect(high);
    high.connect(modVca);
    modVca.connect(comp1);
    comp1.connect(loudness);
    loudness.connect(gain);
    gain.connect(saturator);
    saturator.connect(sustain);

    saturator.connect(reverbDelay);
    reverbDelay.connect(reverbFeedback);
    reverbFeedback.connect(reverbDelay);
    reverbDelay.connect(reverbWet);
    reverbWet.connect(sustain);

    sustain.connect(limiter);
    limiter.connect(meter);
    meter.connect(dst);

    const pipeline = {
      ctx, dst,
      nodes: { low, pres, formant, high, modOsc, modDepth, loudness, gain, saturator, sustain, reverbDelay, reverbFeedback, reverbWet, limiter, meter, bgGain }
    };
    applyPipeline(pipeline, state.config);
    state.pipelines.add(pipeline);

    // Anti-duck Sustain Loop
    const buf = new Uint8Array(meter.fftSize);
    let curSustain = 1;
    setInterval(() => {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      if (!state.config.enabled || !state.config.sustain) {
        sustain.gain.setTargetAtTime(1, ctx.currentTime, 0.02);
        return;
      }
      meter.getByteTimeDomainData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) {
        const s = (buf[i] - 128) / 128;
        sum += s * s;
      }
      const db = 20 * Math.log10(Math.max(Math.sqrt(sum / buf.length), 0.00001));
      if (db > state.config.noiseGateDb && db < -4) {
        curSustain = Math.min(state.config.sustainMaxGain, curSustain * 1.15);
      } else {
        curSustain = Math.max(1, curSustain * 0.85);
      }
      sustain.gain.setTargetAtTime(curSustain, ctx.currentTime, 0.02);
    }, 65);

    return new MediaStream([
      ...dst.stream.getAudioTracks(),
      ...stream.getVideoTracks()
    ]);
  }

  window.__UPDATE_APEX_CFG__ = function(jsonStr) {
    try {
      const parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      Object.assign(state.config, parsed);
      for (const p of state.pipelines) applyPipeline(p, state.config);
    } catch (_) {}
  };

  window.__PLAY_BG_MEDIA__ = function(dataUrl) {
    try {
      if (!state.bgAudioEl) {
        state.bgAudioEl = document.createElement('video');
        state.bgAudioEl.loop = true;
        state.bgAudioEl.playsInline = true;
        state.bgAudioEl.style.display = 'none';
        document.body.appendChild(state.bgAudioEl);
      }
      state.bgAudioEl.src = dataUrl;
      state.bgAudioEl.play().catch(() => {});
      for (const p of state.pipelines) {
        try {
          const bgSrc = p.ctx.createMediaElementSource(state.bgAudioEl);
          bgSrc.connect(p.nodes.bgGain);
          p.nodes.bgGain.connect(p.nodes.limiter);
        } catch (_) {}
      }
    } catch (_) {}
  };

  window.__SET_BG_GAIN__ = function(g) {
    state.bgMediaGainVal = parseFloat(g) || 1.0;
    for (const p of state.pipelines) {
      if (p.nodes.bgGain) p.nodes.bgGain.gain.value = state.bgMediaGainVal;
    }
  };

  window.__STOP_BG_MEDIA__ = function() {
    if (state.bgAudioEl) {
      state.bgAudioEl.pause();
      state.bgAudioEl.src = '';
    }
  };

  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async function(constraints) {
      const next = constraints ? { ...constraints } : { audio: true };
      if (next.audio) {
        next.audio = {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false
        };
      }
      const stream = await orig(next);
      return next.audio ? build(stream) : stream;
    };
  }
})();
                  
