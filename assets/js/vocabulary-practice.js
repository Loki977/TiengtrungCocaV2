/* Vocabulary practice: sentence creation + microphone pronunciation.
   Isolated from authentication and lesson flow to avoid regressions. */
(function () {
  'use strict';


  function normalize(text = '') {
    return String(text).trim().replace(/[\s。！？?!，,.、；;：:“”"'（）()]/g, '').toLowerCase();
  }

  function hasChinese(text = '') {
    return /[\u3400-\u9fff]/.test(String(text));
  }

  function getRecordKey(card) {
    const level = card.dataset.level || 'hsk';
    const lessonId = card.dataset.lessonId || '0';
    const wordKey = card.dataset.wordKey || card.dataset.word || 'word';
    return `${level}:${lessonId}:${wordKey}`;
  }

  const uid = () => window.CCFirebase?.auth?.currentUser?.uid || null;

  async function persistRecord(card, patch, owner = uid()) {
    if (!owner || owner !== uid() || !card.isConnected) return;
    const key = getRecordKey(card);
    const level = /^hsk[1-6]$/.test(card.dataset.level) ? card.dataset.level : 'hsk1';
    try {
      const { changeStudyData } = await import('./account-study-data.js?v=1');
      await changeStudyData(owner, 'wordPractice-' + level, previous => {
        const records = previous.records || {};
        const record = { ...records[key], ...patch, updatedAt: new Date().toISOString() };
        const recent = Object.entries(records).filter(([id]) => id !== key)
          .sort((a, b) => String(a[1].updatedAt || '').localeCompare(String(b[1].updatedAt || ''))).slice(-299);
        return { records: Object.fromEntries([...recent, [key, record]]) };
      });
    } catch (error) {
      if (owner === uid() && card.isConnected) {
        window.CCFirebase?.showToast?.('Chưa lưu được kết quả luyện từ. Vui lòng thử lại.', 'error');
      }
    }
  }

  let restoredUid;
  let restoreRequest = 0;

  async function restorePractice() {
    const owner = uid();
    if (!owner) return;
    const cards = [...document.querySelectorAll('.gt-vocab-card')].filter(card => card.querySelector('.gt-practice-input'));
    if (!cards.length) return;
    const level = cards[0].dataset.level;
    if (!/^hsk[1-6]$/.test(level)) return;
    const request = ++restoreRequest;
    restoredUid = owner;
    try {
      const { readStudyData } = await import('./account-study-data.js?v=1');
      const { records = {} } = await readStudyData(owner, 'wordPractice-' + level);
      if (request !== restoreRequest || restoredUid !== uid()) return;
      for (const card of cards) {
        const record = records[getRecordKey(card)];
        const input = card.querySelector('.gt-practice-input');
        const mic = card.querySelector('[data-practice-speak-word]');
        if (mic && !mic.dataset.scored && record?.wordScoreMethod === 'acoustic-v1' && Number.isInteger(record.wordPronunciationScore)) {
          mic.textContent = '🎙 Chấm phát âm · ' + record.wordPronunciationScore + '%';
        }
        if (!card.isConnected || !input || input.value || !record?.sentence) continue;
        input.value = record.sentence;
        setFeedback(card, record.sentenceValid ? 'correct' : 'wrong', `Điểm lần trước: ${Number(record.sentenceScore) || 0}/100.`);
      }
    } catch {
      // Examples and pronunciation remain available during a connection problem.
    }
  }

  window.addEventListener('cc:learning-progress', event => {
    if (event.detail?.kind === 'course') queueMicrotask(restorePractice);
  });
  window.addEventListener('cc-auth-state-changed', () => {
    if (restoredUid !== uid()) restoreRequest++;
  });

  function setFeedback(card, type, message) {
    const box = card.querySelector('.gt-practice-feedback');
    if (!box) return;
    box.className = `gt-practice-feedback show ${type || ''}`;
    box.textContent = message;
  }

  function evaluateSentence(sentence, word) {
    const cleanSentence = normalize(sentence);
    const cleanWord = normalize(word);
    if (!sentence.trim()) return { valid: false, score: 0, message: 'Bạn chưa nhập câu.' };
    if (!hasChinese(sentence)) return { valid: false, score: 10, message: 'Hãy nhập một câu bằng tiếng Trung.' };
    if (!cleanSentence.includes(cleanWord)) return { valid: false, score: 30, message: `Câu cần có từ “${word}”.` };
    if (cleanSentence === cleanWord || cleanSentence.length < cleanWord.length + 2) {
      return { valid: false, score: 45, message: 'Câu còn quá ngắn. Hãy bổ sung chủ ngữ, thời gian, địa điểm hoặc đối tượng.' };
    }
    if (/(.)\1\1\1/.test(cleanSentence)) return { valid: false, score: 35, message: 'Câu có dấu hiệu lặp ký tự bất thường.' };

    let score = 75;
    if (cleanSentence.length >= 6) score += 8;
    if (cleanSentence.length >= 10) score += 7;
    if (/[。！？?!]$/.test(sentence.trim())) score += 5;
    score = Math.min(score, 95);
    return {
      valid: true,
      score,
      message: `Câu hợp lệ ở mức cơ bản (${score}/100). Bạn đã dùng đúng từ “${word}”.`
    };
  }

  function getRecognition() {
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    return Recognition ? new Recognition() : null;
  }

  async function requestMicrophonePermission() {
    if (!navigator.mediaDevices?.getUserMedia) return true;
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach(track => track.stop());
    return true;
  }

  async function startSentenceRecognition(card, targetText) {
    const owner = uid();
    const recognition = getRecognition();
    if (!recognition) {
      setFeedback(card, 'wrong', 'Trình duyệt này chưa hỗ trợ nhận diện giọng nói. Hãy thử Chrome hoặc Edge và mở web bằng HTTPS.');
      return;
    }

    try {
      await requestMicrophonePermission();
    } catch (error) {
      setFeedback(card, 'wrong', 'Bạn chưa cấp quyền micro. Hãy cho phép micro trong cài đặt trình duyệt rồi thử lại.');
      return;
    }

    const button = card.querySelector('[data-practice-speak-sentence]');
    if (button) {
      button.disabled = true;
      button.classList.add('listening');
      button.textContent = '🎙️ Đang nghe…';
    }
    setFeedback(card, '', 'Đang nghe, hãy đọc rõ ràng…');

    recognition.lang = 'zh-CN';
    recognition.interimResults = false;
    recognition.continuous = false;
    recognition.maxAlternatives = 3;

    recognition.onresult = async event => {
      if (owner !== uid() || !card.isConnected) return;
      const alternatives = Array.from(event.results?.[0] || []).map(item => item.transcript || '');
      const target = normalize(targetText);
      let bestText = alternatives[0] || '';
      let bestScore = 0;

      alternatives.forEach(text => {
        const heard = normalize(text);
        let score = 0;
        if (heard === target) score = 100;
        else if (heard.includes(target) || target.includes(heard)) score = 82;
        else {
          const targetChars = [...new Set(target)];
          const matched = targetChars.filter(char => heard.includes(char)).length;
          score = targetChars.length ? Math.round((matched / targetChars.length) * 70) : 0;
        }
        if (score > bestScore) { bestScore = score; bestText = text; }
      });

      const passed = bestScore >= 75;
      setFeedback(card, passed ? 'correct' : 'wrong', `${passed ? 'Đọc đạt' : 'Cần đọc lại'}: ${bestScore}/100. Nhận diện được: ${bestText || 'không rõ'}.`);
      await persistRecord(card, { sentencePronunciationScore: bestScore, recognizedSentence: bestText }, owner);
    };

    recognition.onerror = event => {
      const messages = {
        'not-allowed': 'Quyền micro đã bị từ chối.',
        'no-speech': 'Không nghe thấy giọng nói. Hãy thử lại ở nơi yên tĩnh.',
        'audio-capture': 'Không tìm thấy micro hoạt động.',
        'network': 'Dịch vụ nhận diện giọng nói đang gặp lỗi mạng.'
      };
      setFeedback(card, 'wrong', messages[event.error] || 'Không thể nhận diện giọng nói. Hãy thử lại.');
    };

    recognition.onend = () => {
      if (button) {
        button.disabled = false;
        button.classList.remove('listening');
        button.textContent = '🎤 Đọc câu';
      }
    };

    recognition.start();
  }

  document.addEventListener('click', async event => {
    const card = event.target.closest('.gt-vocab-card');
    if (!card) return;

    if (event.target.closest('[data-practice-check]')) {
      const input = card.querySelector('.gt-practice-input');
      const word = card.dataset.word || '';
      const result = evaluateSentence(input?.value || '', word);
      setFeedback(card, result.valid ? 'correct' : 'wrong', result.message);
      await persistRecord(card, {
        word,
        sentence: input?.value?.trim() || '',
        sentenceScore: result.score,
        sentenceValid: result.valid
      });
      return;
    }

    if (event.target.closest('[data-practice-speak-word]')) {
      const owner = uid();
      const button = card.querySelector('[data-practice-speak-word]');
      if (document.querySelector('[data-practice-speak-sentence].listening')) {
        setFeedback(card, '', 'Hãy chờ phần đọc câu kết thúc.');
        return;
      }
      await window.CCPronunciation.open({
        word: card.dataset.word,
        pinyin: card.querySelector('.gt-pinyin')?.textContent,
        onScore(score) {
          if (owner !== uid() || !card.isConnected) return;
          button.dataset.scored = 'true';
          button.textContent = '🎙 Chấm phát âm · ' + score + '%';
          void persistRecord(card, { wordPronunciationScore: score, wordScoreMethod: 'acoustic-v1' }, owner);
        }
      });
      return;
    }

    if (event.target.closest('[data-practice-speak-sentence]')) {
      const sentence = card.querySelector('.gt-practice-input')?.value?.trim() || '';
      const result = evaluateSentence(sentence, card.dataset.word || '');
      if (!result.valid) {
        setFeedback(card, 'wrong', 'Hãy nhập và kiểm tra một câu hợp lệ trước khi luyện đọc câu.');
        return;
      }
      await startSentenceRecognition(card, sentence);
    }
  });

  window.CCVocabularyPractice = { evaluateSentence };
})();
