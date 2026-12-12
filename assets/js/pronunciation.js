// Local vocabulary practice only. Never pass microphone samples to the speech
// recognition service or to study progress storage.
(() => {
  const template = `
    <button type="button" class="pr-close" aria-label="Đóng">×</button>
    <h2 id="pr-title">Chấm phát âm</h2>
    <strong class="pr-word" lang="zh-CN"></strong>
    <div class="pr-pinyin"></div>
    <div class="pr-listen">
      <button type="button" class="pr-model" disabled>Nghe mẫu</button>
      <button type="button" class="pr-replay" disabled>Nghe lại mình</button>
    </div>
    <div class="pr-result" hidden>
      <div class="pr-total" aria-live="polite" aria-atomic="true">Độ khớp với mẫu <strong></strong></div>
      <div class="pr-parts">
        <div>Âm đọc<b></b></div><div>Cao độ<b></b></div><div>Nhịp đọc<b></b></div>
      </div>
      <svg viewBox="0 0 300 68" role="img" aria-label="Đường cao độ tương đối từ đầu đến cuối phần có giọng">
        <path d="M0 34H300" stroke="currentColor" opacity=".18" stroke-dasharray="4 4"/>
        <polyline class="pr-ref"/><polyline class="pr-take"/>
      </svg>
      <div class="pr-key"><span class="pr-ref">Mẫu</span> <span class="pr-take">Bạn</span> · Cao độ tương đối</div>
    </div>
    <div class="pr-status" role="status">Đang tải âm mẫu…</div>
    <meter min="0" max="1" value="0" aria-label="Âm lượng micro" hidden></meter>
    <button type="button" class="pr-record" disabled>Ghi âm</button>
    <p>Bản thu chỉ ở trên thiết bị và được xóa khi đóng. Điểm chỉ để tham khảo, không xác nhận đúng từng âm tiết.</p>`;

  function points(contour) {
    return contour.map((v,i) => (2 + 296*i/(contour.length-1)).toFixed(1) + ',' + (34-3.2*v).toFixed(1)).join(' ');
  }

  function tip({sound, tone, rhythm, ratio}) {
    if (Math.min(sound, tone, rhythm) >= 85) return 'Rất gần mẫu. Hãy nghe lại để kiểm tra từng âm.';
    if (rhythm < Math.min(sound, tone) && (ratio < .8 || ratio > 1.25)) {
      return ratio < 1 ? 'Bạn đọc ngắn hơn mẫu. Thử kéo dài từng âm.' : 'Bạn đọc dài hơn mẫu. Thử đọc liền mạch hơn.';
    }
    if (tone < sound) return 'So sánh chỗ lên và xuống giọng trên hai đường cao độ rồi đọc lại.';
    return 'Nghe lại âm đầu và phần vần của từng tiếng, sau đó thử đọc theo mẫu.';
  }

  async function open({word, pinyin, getSource, onScore}) {
    if (!word || document.querySelector('dialog.pr-dialog')) return;
    window.CCAudio?.stop();
    const dialog = document.createElement('dialog');
    dialog.className = 'pr-dialog';
    dialog.setAttribute('aria-labelledby', 'pr-title');
    dialog.innerHTML = template;
    document.body.append(dialog);
    const el = selector => dialog.querySelector(selector);
    el('.pr-word').textContent = word;
    el('.pr-pinyin').textContent = pinyin || '';
    const status = el('.pr-status'), result = el('.pr-result'), meter = el('meter');
    const model = el('.pr-model'), replay = el('.pr-replay'), record = el('.pr-record');
    let engine, reference, sample, take, context, player, mic, input, stream, timer;
    let blocks = [], recording = false;
    const abort = new AbortController();
    const stopPlayback = () => { player?.stop(); player = null; };

    function releaseMic() {
      clearTimeout(timer);
      recording = false;
      if (mic) mic.port.onmessage = null;
      input?.disconnect();
      mic?.disconnect();
      stream?.getTracks().forEach(t => t.stop());
      stream = mic = input = null;
      meter.hidden = true;
      record.classList.remove('pr-active');
    }

    function close() {
      if (!dialog.isConnected) return;
      abort.abort();
      releaseMic();
      stopPlayback();
      context?.close().catch(() => {});
      take = null;
      blocks = [];
      dialog.close();
      dialog.remove();
    }
    el('.pr-close').onclick = close;
    dialog.oncancel = close;
    dialog.onclose = close;
    window.addEventListener('pagehide', close, {signal: abort.signal});
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) close();
    }, {signal: abort.signal});
    dialog.showModal();

    function ready() {
      record.disabled = model.disabled = false;
      replay.disabled = !take;
      record.textContent = take ? 'Ghi âm lại' : 'Ghi âm';
    }

    function playback(buffer) {
      stopPlayback();
      context.resume().catch(() => { status.textContent = 'Không phát được âm thanh.'; });
      player = context.createBufferSource();
      player.buffer = buffer;
      player.connect(context.destination);
      player.start();
    }
    model.onclick = () => playback(sample);
    replay.onclick = () => playback(take);

    function showScore(analysis) {
      const scores = engine.compare(reference, analysis);
      el('.pr-total strong').textContent = scores.score + '%';
      dialog.querySelectorAll('.pr-parts b').forEach((node, i) => {
        node.textContent = [scores.sound, scores.tone, scores.rhythm][i] + '%';
      });
      el('polyline.pr-ref').setAttribute('points', points(reference.contour));
      el('polyline.pr-take').setAttribute('points', points(analysis.contour));
      result.hidden = false;
      status.textContent = tip(scores);
      onScore?.(scores.score);
    }

    async function finish() {
      if (!recording) return;
      releaseMic();
      record.disabled = true;
      status.textContent = 'Đang so sánh với mẫu…';
      try {
        if (!blocks.length) {
          status.textContent = 'Không nhận được âm thanh. Hãy kiểm tra micro.';
          return;
        }
        const length = blocks.length * blocks[0].length;
        take = context.createBuffer(1, length, context.sampleRate);
        blocks.forEach((block, i) => take.copyToChannel(block, 0, i * block.length));
        blocks = [];
        const offline = new OfflineAudioContext(1, Math.ceil(take.duration*engine.rate), engine.rate);
        const source = offline.createBufferSource();
        source.buffer = take;
        source.connect(offline.destination);
        source.start();
        const audio = await offline.startRendering();
        if (!dialog.open) return;
        const analysis = engine.analyze(audio.getChannelData(0));
        if (analysis.error) status.textContent = analysis.error;
        else showScore(analysis);
      } catch {
        status.textContent = 'Không phân tích được bản thu. Hãy thử lại.';
      } finally {
        ready();
      }
    }

    async function start() {
      stopPlayback();
      model.disabled = replay.disabled = record.disabled = true;
      status.textContent = 'Hãy cho phép dùng micro khi trình duyệt hỏi.';
      try {
        await context.resume();
        if (!dialog.open) return;
        const granted = await navigator.mediaDevices.getUserMedia({audio: {
          channelCount: 1, echoCancellation: false, autoGainControl: false, noiseSuppression: false
        }});
        if (!dialog.open) {
          granted.getTracks().forEach(t => t.stop());
          return;
        }
        stream = granted;
        input = context.createMediaStreamSource(stream);
        mic = new AudioWorkletNode(context, 'word-microphone');
        let peak = 0, active = 0, quiet = 0;
        mic.port.onmessage = ({data}) => {
          if (!recording) return;
          blocks.push(data);
          const level = Math.sqrt(data.reduce((s,v) => s + v*v, 0)/data.length);
          meter.value = Math.min(1, level*8);
          peak = Math.max(peak, level);
          if (level > Math.max(.008, peak*.065)) { active++; quiet = 0; }
          else quiet++;
          if ((active >= 4 && quiet >= 22) || blocks.length >= 150) finish();
        };
        input.connect(mic);
        mic.connect(context.destination);
        take = null;
        meter.hidden = false;
        result.hidden = true;
        meter.value = 0;
        recording = true;
        record.disabled = false;
        record.classList.add('pr-active');
        record.textContent = 'Dừng và chấm';
        status.textContent = 'Đang thu · Đọc từ một lần. Tự dừng khi bạn ngừng nói hoặc sau 6 giây.';
        timer = setTimeout(finish, 6000);
      } catch (err) {
        releaseMic();
        ready();
        status.textContent = err.name === 'NotAllowedError'
          ? 'Chưa có quyền dùng micro. Hãy cho phép trong cài đặt trang rồi thử lại.'
          : 'Không mở được micro. Kiểm tra thiết bị rồi thử lại.';
      }
    }
    record.onclick = () => recording ? finish() : start();

    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode || !window.AudioContext || !window.OfflineAudioContext) {
        status.textContent = 'Cần trình duyệt hỗ trợ micro và âm thanh trên kết nối HTTPS.';
        return;
      }
      const url = await getSource?.() || await window.CCAudio.findStaticAudio(word);
      if (!dialog.open) return;
      if (!url) {
        status.textContent = 'Từ này chưa có bản thu mẫu để chấm phát âm.';
        return;
      }
      const response = await fetch(url, {signal: abort.signal});
      if (!response.ok) throw new Error('sample');
      engine = await import('./pronunciation-score.mjs?v=1');
      const decoder = new OfflineAudioContext(1, engine.rate, engine.rate);
      sample = await decoder.decodeAudioData(await response.arrayBuffer());
      if (!dialog.open) return;
      reference = engine.analyze(sample.getChannelData(0));
      if (reference.error) {
        status.textContent = 'Âm mẫu chưa đủ rõ để chấm từ này.';
        return;
      }
      context = new AudioContext();
      await context.audioWorklet.addModule('assets/js/pronunciation-mic.js?v=1');
      if (!dialog.open) return;
      ready();
      status.textContent = 'Nghe mẫu, sau đó bấm Ghi âm và đọc một lần.';
    } catch {
      status.textContent = 'Chưa tải được âm mẫu hoặc bộ chấm. Hãy đóng và thử lại.';
    }
  }
  window.CCPronunciation = {open};
})();
