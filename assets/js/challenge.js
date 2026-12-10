(function(){'use strict';
const $=s=>document.querySelector(s); const state={level:1,questions:[],index:0,lives:3,correct:0,wrong:0,time:300,timer:null,locked:false,sessionId:''};
const BEGINNER_EASE_FACTOR=.65;
const challengeOwner = () => window.CCFirebase?.auth?.currentUser?.uid || null;
let activeOwner = challengeOwner();
let requestId = 0;

window.addEventListener('cc-auth-state-changed', () => {
  const owner = challengeOwner();
  if (owner === activeOwner) return;
  activeOwner = owner;
  requestId++;
  clearInterval(state.timer);
  state.sessionId = '';
  state.locked = true;
  els.answer.value = '';
  els.feedback.textContent = '';
  els.game.classList.remove('active');
  els.result.classList.remove('active');
  els.setup.classList.add('active');
  els.begin.disabled = false;
  $('#challengeLoader').hidden = true;
  renderLevels();
});
const els={setup:$('#setup'),game:$('#game'),result:$('#result'),grid:$('#levelGrid'),begin:$('#beginBtn'),timer:$('#timer'),lives:$('#lives'),fill:$('#progressFill'),count:$('#questionCount'),difficulty:$('#difficulty'),chinese:$('#chinese'),answer:$('#answer'),submit:$('#submitBtn'),speak:$('#speakBtn'),feedback:$('#feedback'),retry:$('#retryBtn')};
function detectLevel(){const label=window.CCFirebase?.getCurrentStats?.().currentLevel||'HSK 1';const m=String(label).match(/[1-6]/);return m?Number(m[0]):1}
function renderLevels(){state.level=detectLevel();els.grid.innerHTML='';for(let i=1;i<=6;i++){const b=document.createElement('button');b.type='button';b.className='level-btn'+(i===state.level?' active':'');b.textContent='HSK '+i;b.setAttribute('aria-pressed',String(i===state.level));b.onclick=()=>{state.level=i;document.querySelectorAll('.level-btn').forEach(x=>{x.classList.remove('active');x.setAttribute('aria-pressed','false')});b.classList.add('active');b.setAttribute('aria-pressed','true')};els.grid.appendChild(b)}}
const shuffle=a=>{a=[...a];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a};
function normalize(s){return String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d').replace(/[^a-z0-9\s]/g,' ').replace(/\s+/g,' ').trim()}
function tokens(s){return new Set(normalize(s).split(' ').filter(x=>x.length>1))}
function similarity(a,b){const A=tokens(a),B=tokens(b);if(!A.size||!B.size)return 0;let hit=0;A.forEach(x=>{if(B.has(x))hit++});return (2*hit)/(A.size+B.size)}
function isCorrect(input,q){const a=normalize(input),b=normalize(q.answer);if(!a)return false;if(a===b)return true;const keyWords=(q.answer.match(/[A-Za-zÀ-ỹĐđ]+/g)||[]).filter(w=>w.length>=4);const keyHit=keyWords.length?keyWords.filter(w=>a.includes(normalize(w))).length/keyWords.length:0;const ease=state.level<=3?BEGINNER_EASE_FACTOR:1;return similarity(a,b)>=.72*ease||(similarity(a,b)>=.58*ease&&keyHit>=.65*ease)}
async function begin() {
  if (els.begin.disabled) return;
  const request = ++requestId;
  activeOwner = challengeOwner();
  const loader = $('#challengeLoader');
  els.begin.disabled = true;
  els.setup.classList.remove('active');
  loader.hidden = false;
  try {
    const response = await fetch(`assets/data/translation-challenge/hsk${state.level}.json`);
    if (!response.ok) throw new Error('Không tải được dữ liệu');
    const questions = shuffle(await response.json()).slice(0, 10);
    if (request !== requestId) return;
    window.dispatchEvent(new Event('cc:practice-reset'));
    state.questions = questions;
    Object.assign(state, { index: 0, lives: 3, correct: 0, wrong: 0, time: 300, locked: false,
      sessionId: Date.now() + '-' + Math.random().toString(36).slice(2, 10) });
    els.result.classList.remove('active');
    els.game.classList.add('active');
    startTimer();
    renderQuestion();
  } catch (error) {
    if (request === requestId) alert('Không thể bắt đầu thử thách. ' + error.message);
  } finally {
    if (request === requestId) {
      els.begin.disabled = false;
      loader.hidden = true;
      if (!els.game.classList.contains('active')) els.setup.classList.add('active');
    }
  }
}

function renderQuestion(){const q=state.questions[state.index];state.locked=false;els.submit.disabled=false;els.answer.disabled=false;els.answer.value='';els.answer.focus();els.feedback.className='feedback';els.count.textContent=`Câu ${state.index+1}/10`;const shownDifficulty=Math.max(1,Math.round((q.difficulty||1)*(state.level<=3?BEGINNER_EASE_FACTOR:1)));els.difficulty.textContent='Độ khó '+'★'.repeat(shownDifficulty);els.chinese.textContent=q.chinese;els.fill.style.width=`${state.index*10}%`;els.lives.textContent='❤️'.repeat(state.lives)+'🖤'.repeat(3-state.lives)}
function speak(){const q=state.questions[state.index];if(q)window.CCAudio?.speak({text:q.chinese,mode:'sentence',rate:.78,lang:'zh-CN'}).catch(()=>{})}
function submit(){if(state.locked||activeOwner!==challengeOwner())return;const request=requestId;const q=state.questions[state.index];const input=els.answer.value.trim();if(!input){els.answer.focus();return}state.locked=true;els.submit.disabled=true;els.answer.disabled=true;const ok=isCorrect(input,q);window.dispatchEvent(new CustomEvent('cc:learning-answer',{detail:{correct:ok}}));if(ok){state.correct++;els.feedback.className='feedback show correct';els.feedback.innerHTML=`✅ Chính xác!<br><strong>${q.answer}</strong>`}else{state.wrong++;state.lives--;els.lives.textContent='❤️'.repeat(state.lives)+'🖤'.repeat(3-state.lives);els.feedback.className='feedback show wrong';els.feedback.innerHTML=`❌ Chưa đúng. Đáp án tham khảo:<br><strong>${q.answer}</strong>`}setTimeout(()=>{if(request!==requestId||!els.game.classList.contains('active'))return;if(state.lives<=0)return finish(false,'Bạn đã hết 3 mạng.');state.index++;if(state.index>=10)return finish(true,'Bạn đã dịch đúng đủ 10 câu!');renderQuestion()},ok?1800:2300)}
function startTimer(){clearInterval(state.timer);updateTimer();state.timer=setInterval(()=>{state.time--;updateTimer();if(state.time<=0)finish(false,'Đã hết thời gian 5 phút.')},1000)}
function updateTimer(){const m=Math.floor(state.time/60),s=state.time%60;els.timer.textContent=`${String(m).padStart(2,'0')}:${String(s).padStart(2,'0')}`;els.timer.classList.toggle('danger',state.time<=30)}
async function finish(won, msg) {
  if (activeOwner !== challengeOwner() || !els.game.classList.contains('active')) return;
  const request = requestId;
  clearInterval(state.timer);
  window.dispatchEvent(new Event('cc:practice-reset'));
  state.locked = true;
  els.game.classList.remove('active');
  els.result.classList.add('active');
  $('#resultIcon').textContent = won ? '🏆' : '💪';
  $('#resultTitle').textContent = won ? '666' : 'Thử lại nhé!';
  $('#resultText').textContent = `${msg} Kết quả: ${state.correct}/10 câu đúng.`;
  const reward = $('#rewardText');
  reward.textContent = won ? 'Đang lưu phần thưởng…' : 'Chưa nhận được phần thưởng.';
  try {
    const result = await window.CCFirebase?.completeTranslationChallenge?.({
      sessionId: state.sessionId, hsk: state.level, score: state.correct,
      correct: state.correct, wrong: state.wrong, won
    });
    if (request !== requestId) return;
    if (won && !result) reward.textContent = 'Chưa đồng bộ được phần thưởng.';
    else if (won) reward.textContent = result.lastXp ? `+${result.lastXp} XP · +30 xu` : 'Đã nhận phần thưởng.';
  } catch (error) {
    console.error(error);
    if (won && request === requestId) reward.textContent = 'Đã hoàn thành nhưng chưa đồng bộ được phần thưởng.';
  }
  if (won && request === requestId) { confetti(); victorySound(); }
}
function confetti(){const box=$('#confetti');box.innerHTML='';for(let i=0;i<100;i++){const p=document.createElement('i');p.style.left=Math.random()*100+'vw';p.style.setProperty('--h',Math.random()*360);p.style.setProperty('--d',(2+Math.random()*3)+'s');p.style.setProperty('--r',(Math.random()*360)+'deg');box.appendChild(p)}setTimeout(()=>box.innerHTML='',5500)}
function victorySound(){try{const A=window.AudioContext||window.webkitAudioContext,c=new A();[523,659,784,1047].forEach((f,i)=>{const o=c.createOscillator(),g=c.createGain();o.connect(g);g.connect(c.destination);o.frequency.value=f;g.gain.setValueAtTime(.09,c.currentTime+i*.12);g.gain.exponentialRampToValueAtTime(.001,c.currentTime+i*.12+.28);o.start(c.currentTime+i*.12);o.stop(c.currentTime+i*.12+.3)})}catch(e){}}
els.begin.onclick=begin;els.submit.onclick=submit;els.speak.onclick=speak;els.retry.onclick=()=>{els.result.classList.remove('active');els.setup.classList.add('active')};els.answer.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();submit()}});window.addEventListener('firebase-ready',renderLevels);setTimeout(renderLevels,300);renderLevels();
})();
