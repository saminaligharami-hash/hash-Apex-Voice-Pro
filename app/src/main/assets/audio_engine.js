(function() {
  if (window.__APEX_ENGINE_V20__) return;
  window.__APEX_ENGINE_V20__ = true;

  window.__APEX_CFG__ = {
    master: true,
    boostOn: true,
    gain: 18,
    loud: 3.5,
    echoOn: false,
    edepth: 0.25,
    erepeat: 0.35,
    edelay: 0.16,
    drive: 0.4,
    noiseOn: true,
    ncut: -55,
    crisp: 5,
    bassOn: true,
    bass: 6,
    punch: 4,
    fightOn: true
  };

  let audioCtx = null;
  let nodes = null;

  function ensureContext() {
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      audioCtx = new AC();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    return audioCtx;
  }

  function buildChain(rawStream) {
    const ctx = ensureContext();
    const source = ctx.createMediaStreamSource(rawStream);

    // 1. Highpass & Noise Cut Filter
    const hpFilter = ctx.createBiquadFilter();
    hpFilter.type = 'highpass';
    hpFilter.frequency.value = 85;

    // 2. Heavy Bass Filter
    const bassFilter = ctx.createBiquadFilter();
    bassFilter.type = 'lowshelf';
    bassFilter.frequency.value = 180;

    // 3. Vocal Punch & Crisp Clarity
    const midFilter = ctx.createBiquadFilter();
    midFilter.type = 'peaking';
    midFilter.frequency.value = 1800;
    midFilter.Q.value = 1.2;

    const crispFilter = ctx.createBiquadFilter();
    crispFilter.type = 'highshelf';
    crispFilter.frequency.value = 4200;

    // 4. Gain Booster
    const preGain = ctx.createGain();
    const masterGain = ctx.createGain();

    // 5. Echo / Theater Loop
    const delayNode = ctx.createDelay(2.0);
    const feedbackGain = ctx.createGain();
    const wetGain = ctx.createGain();

    // 6. 121 Fight Anti-Choke Compressor / Limiter
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 10;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.002;
    compressor.release.value = 0.12;

    const dest = ctx.createMediaStreamDestination();

    // Routing
    source.connect(hpFilter);
    hpFilter.connect(bassFilter);
    bassFilter.connect(midFilter);
    midFilter.connect(crispFilter);
    crispFilter.connect(preGain);

    // Dry path
    preGain.connect(compressor);

    // Echo path
    preGain.connect(delayNode);
    delayNode.connect(feedbackGain);
    feedbackGain.connect(delayNode);
    delayNode.connect(wetGain);
    wetGain.connect(compressor);

    compressor.connect(masterGain);
    masterGain.connect(dest);

    nodes = {
      hpFilter, bassFilter, midFilter, crispFilter,
      preGain, masterGain, delayNode, feedbackGain, wetGain, compressor
    };

    applyNodes();
    return dest.stream;
  }

  function applyNodes() {
    if (!nodes) return;
    const c = window.__APEX_CFG__;

    if (!c.master) {
      nodes.preGain.gain.value = 1.0;
      nodes.masterGain.gain.value = 1.0;
      nodes.bassFilter.gain.value = 0;
      nodes.midFilter.gain.value = 0;
      nodes.crispFilter.gain.value = 0;
      nodes.wetGain.gain.value = 0;
      nodes.feedbackGain.gain.value = 0;
      return;
    }

    // Gain & Loudness
    if (c.boostOn) {
      const dbFactor = Math.pow(10, c.gain / 20);
      nodes.preGain.gain.value = Math.min(dbFactor, 15);
      nodes.masterGain.gain.value = c.loud;
    } else {
      nodes.preGain.gain.value = 1.0;
      nodes.masterGain.gain.value = 1.0;
    }

    // Bass & Punch
    nodes.bassFilter.gain.value = c.bassOn ? c.bass : 0;
    nodes.midFilter.gain.value = c.bassOn ? c.punch : 0;

    // Crisp & Noise
    nodes.crispFilter.gain.value = c.noiseOn ? c.crisp : 0;
    nodes.hpFilter.frequency.value = c.noiseOn ? Math.max(60, 140 + c.ncut) : 40;

    // Echo
    if (c.echoOn) {
      nodes.delayNode.delayTime.value = c.edelay;
      nodes.feedbackGain.gain.value = c.erepeat;
      nodes.wetGain.gain.value = c.edepth;
    } else {
      nodes.feedbackGain.gain.value = 0;
      nodes.wetGain.gain.value = 0;
    }

    // Fight Limiter Lock
    if (c.fightOn) {
      nodes.compressor.threshold.value = -10;
      nodes.compressor.ratio.value = 16;
    } else {
      nodes.compressor.threshold.value = -24;
      nodes.compressor.ratio.value = 4;
    }
  }

  window.__UPDATE_APEX_CFG__ = function(jsonStr) {
    try {
      const parsed = typeof jsonStr === 'string' ? JSON.parse(jsonStr) : jsonStr;
      Object.assign(window.__APEX_CFG__, parsed);
      applyNodes();
    } catch (e) {}
  };

  // Hook getUserMedia for WhatsApp Web Calls & Voice Notes
  if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
    const origGetUserMedia = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async function(constraints) {
      const stream = await origGetUserMedia(constraints);
      if (constraints && constraints.audio) {
        try {
          const processed = buildChain(stream);
          const outStream = new MediaStream();
          processed.getAudioTracks().forEach(t => outStream.addTrack(t));
          stream.getVideoTracks().forEach(t => outStream.addTrack(t));
          return outStream;
        } catch (err) {
          return stream;
        }
      }
      return stream;
    };
  }
})();
        
