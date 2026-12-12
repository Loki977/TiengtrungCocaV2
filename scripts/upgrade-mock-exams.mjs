// Run after build_mock_exams.py. All exam content is local and reproducible.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
const read = path => fs.readFileSync(path, 'utf8');
const json = path => JSON.parse(read(path));
const write = (path, value) => fs.writeFileSync(path, JSON.stringify(value,null,2)+'\n');
const bank = name => read('scripts/mock-hsk/'+name+'.txt').trim().split(/\r?\n/).map(row => row.split('|'));
const root = './assets/data/mock-tests/';
const index = json(root+'exams/index.json');
const range = n => Array.from({length:n},(_,i)=>i);
const lesson = (n,i) => json('./assets/giaotrinhhsk/hsk'+n+'/lesson-'+String(i).padStart(2,'0')+'.json');
const textOf = lesson => lesson.lessonText[0].chinese.split(/\n\n/)[1].trim();
const orders = bank('order'), short = bank('short'), errors = bank('errors'), pairs = bank('pairs');
const dialogues = bank('dialogues'), pictures = bank('pictures'), judgments = bank('judgments');
const passages = bank('reading').map((row,i)=>{
  const item = i<25 ? lesson(5,i+1) : lesson(6,i-14);
  return { row, text:textOf(item), title:item.chineseTitle };
});
const phonetic = str => [str.slice(0,str.indexOf(' ')),str.slice(str.indexOf(' ')+1)];
const images = pictures.map(([label,...lines])=>{
  const [,symbol,word] = phonetic(label)[0].match(/^(.+?)(\p{Script=Han}+)$/u);
  return {symbol,word,py:phonetic(label)[1],lines:lines.map(phonetic)};
});
const cam=[];
for (const v of [1,2]) {
  const folder = 'assets/courses/cam/'+v+'/';
  for (const file of fs.readdirSync(folder).sort().filter(f=>/^lesson-.*json$/.test(f))) {
    const lines = json(folder+file).lessonText;
    lines.slice(0,-1).forEach((a,i)=>{
      const b=lines[i+1];
      if (!a.chinese.endsWith('？') || !a.pinyin || !b.pinyin) return;
      const clean = s => s.split(/[：:]/).at(-1).trim();
      cam.push([clean(a.chinese),clean(b.chinese),clean(a.pinyin),clean(b.pinyin)]);
    });
  }
}
const basic = [
  0,5,11,22,16, 1,10,18,31,48, 2,12,20,35,52, 4,14,23,33,40, 8,17,21,36,51,
  9,15,28,37,54, 19,30,38,100,55, 34,41,45,50,57, 47,53,56,84,90, 86,91,95,99,44
].map(i=>cam[i]);
const words = [,,json('assets/data/hsk2.json'), ...[3,4].map(n=>range(20).flatMap(i=>
  lesson(n,i+1).vocabulary.filter(w=>w.example?.includes(w.hanzi) && w.hanzi.length>=2 && w.example.length>=9 && !/[课词表达]/.test(w.example)).slice(0,3)))];
const targets = [,, '欢迎 次 教室 穿 所以 回答 身体 小时 公斤 因为 介绍 生日 自行车 件 比 问题 晚上 离 鸡蛋 起床 意思 机场 报纸 考试 上班',
  '变化 结婚 出来 会议室 亲手 一样 旅游团 电池 协奏曲 越来越 暑假 马马虎虎 护照 打的 特色 增加 历史 上来 骨头 办理 故事 照片 办法 喘气 迷路 着急 黄河 听说 座位 登机 规定 旅行 要紧 出租车 品尝 声音 一年比一年 通知 演员 警察 东西 上街 国际 做客 吉利 缆车 一下子 困难 演出 打算',
  '法律 适应 提供 袜子 紧张 印象 短信 调查 打扰 完全 不仅 聚会 以为 价格 气候 估计 巧克力 放弃 方向 准确 亲戚 饼干 空儿 流利 可惜 国际 不过 规定 出差 闹钟 演出 偶尔 报名 老虎 是否 批评 博士 活泼 社会 打印 技术 作者 出生 道歉 航班 家具 打折 果汁 流血 抱歉'
].map(s=>s.split(' '));
const snippets = orders.map(row=>row.join('，')+'。');
const symbols = 'ABCDEF';
function mix(arr,seed) {
  return [...arr].sort((a,b)=>hash(a).localeCompare(hash(b)));
  function hash(x){return createHash('sha256').update(seed+JSON.stringify(x)).digest('hex');}
}
function multiple(prompt, right, wrong, why, extra={}) {
  const texts=[right,...wrong];
  assert.equal(new Set(texts).size,texts.length,prompt+texts);
  const options=mix(texts,prompt+why).map((text,i)=>({id:symbols[i],text}));
  return [{questionType:'single_choice',prompt,options,...extra},{correctAnswer:options.find(o=>o.text===right).id,explanation:why}];
}
function choicePy(result,lookup){
  for (const o of result[0].options) o.pinyin=lookup(o.text);
  return result;
}
function judge(prompt,context,py,contextPy,yes,why){
  return [{questionType:'true_false',prompt,context,promptPinyin:py,contextPinyin:contextPy},{correctAnswer:String(yes),explanation:why}];
}
function picture(n,j) {
  const img = images[j], [text,py] = img.lines[n-1];
  const group = images.slice(j-j%5,j-j%5+5);
  return multiple(text,img.symbol,group.filter(x=>x!==img).map(x=>x.symbol),'Từ khóa trong hình: '+img.word+' ('+img.py+').',{promptPinyin:py,visual:true});
}
function conversation(n,j) {
  const rows=n===2?basic:dialogues;
  const [q,a,py]=rows[j];
  const group=rows.slice(j-j%5,j-j%5+5);
  const res=multiple(q,a,group.filter(t=>t!==rows[j]).map(t=>t[1]),q+' — '+a);
  if(n===2){
    res[0].promptPinyin=py;
    choicePy(res,text=>group.find(t=>t[1]===text)[3]);
  }
  return res;
}
function gap(n,j) {
  const word=targets[n][j];
  const source=words[n].find(w=>w.hanzi===word);
  assert(source,word);
  const text=n===2?source.examples[0].hanzi:source.example;
  const prompt=text.replace(word,'（　）');
  const others=targets[n].slice(j-j%5,j-j%5+5).filter(w=>w!==word);
  const res=multiple(prompt,word,others,'Câu hoàn chỉnh: '+text);
  if(n===2) {
    res[0].promptPinyin=source.examples[0].pinyin.replace(new RegExp(source.pinyin,'i'),'（　）');
    choicePy(res,t=>words[n].find(w=>w.hanzi===t).pinyin);
  }
  return res;
}
function sequence(j){
  const parts=orders[j];
  const tokens=mix(parts,'clause');
  if(tokens[0]===parts[0] && tokens[1]===parts[1]) tokens.reverse();
  return [{questionType:'reorder',prompt:'排列顺序',tokens,unit:'clause'},
    {acceptedAnswers:[snippets[j]],explanation:'Trật tự đúng: '+snippets[j]}];
}
function errorQuestion(j){
  const [bad,fix,why]=errors[j];
  // Include intact sentences of similar length so the longest choice is not a giveaway.
  const pool = statements.map(([s])=>s).concat(snippets,errors.map(row=>row[1]));
  const choices = mix(pool.filter(s=>s!==fix),'grammar'+j)
    .sort((a,b)=>Math.abs(a.length-bad.length)-Math.abs(b.length-bad.length));
  return multiple('下列哪一句有语病？',bad,choices.slice(0,3),why+' Sửa: '+fix);
}
function paired(j) {
  const [prompt,a,b,c,d]=pairs[j];
  const join=(x,y)=>x+'　…　'+y;
  return multiple(prompt.replaceAll('___','（　）'),join(a,b),[join(c,d),join(b,a),join(a,d)],
    prompt.replace('___',a).replace('___',b));
}
function vignette(j,size=4) {
  const [prompt,answer,...rest]=short[j];
  return multiple(prompt,answer,rest.slice(0,size-1),'Căn cứ: '+snippets[j],{context:snippets[j]});
}
function completion(j) {
  return multiple('根据上文，最合适的下文是哪一句？',orders[j][2],[11,23,39].map(k=>orders[(j+k)%50][2]),snippets[j],{context:orders[j].slice(0,2).join('，')+'，______。'});
}

const terms=bank('terms'), statements=bank('statements');
function paragraphItem(n,j,type) {
  const {text,title,row} = passages[j];
  const [question,answer,b,c,d,moral,falseClaim] = row;
  const peers = [1,9,17].map(k=>passages[(n===5?0:25)+(j+k)%25]);
  const context = {context:text, passageId:'hsk'+n+'-lesson-'+(n===5?j+1:j-14)};
  const sentences = text.split(/(?<=。)/).filter(x=>x.length>7);
  if (type===0) return multiple(question,answer,[b,c,d],'Đáp án: '+answer+'。 '+sentences.slice(0,3).join(''),context);
  if (type===1) return multiple('下列哪种理解符合作者的观点？',moral,[falseClaim,...peers.slice(0,2).map(p=>p.row[5])],
    'Ý chính: '+moral+'。 '+sentences.at(-1),context);
  if (type===2) return multiple('给这段文字选择一个最合适的标题。',title,peers.map(p=>p.title),
    title+' — '+moral,context);
  if(type===3) {
    const [word,meaning,...others]=terms[j];
    assert(text.includes(word),word);
    return multiple('文中“'+word+'”的意思最接近哪一项？',meaning,others,word+' → '+meaning,context);
  }
}
const cloze = bank('cloze').map(([text])=>({text,words:[...text.matchAll(/（([^）]+)）/g)].map(m=>m[1])}));
function clozeItem(block,i) {
  const {text,words}=cloze[block];
  const clean=text.replace(/[（）]/g,'');
  const other=words.filter(w=>w!==words[i]);
  let k=0;
  const context=text.replace(/（[^）]+）/g,()=> '（'+(++k)+'）');
  return multiple('请选择第（'+(i+1)+'）处的答案。',words[i],mix(other,text+i).slice(0,3),
    'Đọc trong ngữ cảnh: '+clean.split('。').find(s=>s.includes(words[i]))+'。',{context,gapNumber:i+1});
}
const missing = [1,4,5,6,7,8,36,37,38,39].map(i=>{
  const text=textOf(lesson(6,i));
  const clauses=text.split(/(?<=[，。；])/u);
  const usable=clauses.flatMap((s,i)=>i && s.length>=7 && !/[“”]/.test(s)?[i]:[]);
  assert(usable.length>=5,text);
  const ids=range(5).map(k=>usable[Math.floor((k+.5)*usable.length/5)]);
  const removed=ids.map(i=>clauses[i].slice(0,-1));
  const context=clauses.map((s,i)=>ids.includes(i)?'（'+(ids.indexOf(i)+1)+'）'+s.at(-1):s).join('');
  return {removed,context,clauses,ids};
});
function sentenceGap(block,i) {
  const {removed,context,clauses,ids}=missing[block];
  return multiple('第（'+(i+1)+'）处应填入哪一句？',removed[i],removed.filter((_,j)=>i!==j),
    'Liên kết với câu bên cạnh: '+clauses.slice(ids[i]-1,ids[i]+2).join(''),{context,gapNumber:i+1});
}
const prompts = {
  1:['Nhìn biểu tượng và xác định từ bên dưới có phù hợp không.', 'Đọc câu và chọn hình phù hợp.','Chọn câu đáp phù hợp.','Chọn từ điền vào chỗ trống.'],
  2:['Đọc câu và chọn hình phù hợp.','Chọn từ điền vào chỗ trống.','Đọc thông tin và xác định nhận định bên dưới đúng hay sai.','Chọn lời đáp phù hợp nhất.'],
  3:['Ghép lời thoại với câu đáp phù hợp.', 'Chọn từ phù hợp với ngữ cảnh.', 'Đọc đoạn ngắn và chọn đáp án đúng.'],
  4:['Chọn từ điền vào chỗ trống.', 'Sắp xếp ba vế để tạo thành một câu có nghĩa.', 'Đọc đoạn văn và chọn đáp án đúng.'],
  5:['Đọc đoạn văn và chọn từ cho vị trí được hỏi.', 'Chọn nhận định phù hợp với đoạn văn.', 'Đọc bài và chọn đáp án phù hợp nhất.'],
  6:['Chọn câu mắc lỗi ngữ pháp hoặc diễn đạt.', 'Chọn một cặp từ để điền lần lượt vào hai chỗ trống.', 'Chọn câu thích hợp cho vị trí được hỏi.', 'Đọc bài và chọn đáp án phù hợp nhất.']
};
const titles = {
  1:['Nhận diện từ','Chọn hình','Hội thoại','Điền từ'],
  2:['Chọn hình','Điền từ','Đúng hoặc sai','Hội thoại'],
  3:['Ghép hội thoại','Điền từ','Đọc hiểu'],
  4:['Điền từ','Sắp xếp thứ tự','Đọc hiểu'],
  5:['Điền từ theo đoạn','Chọn nhận định','Đọc hiểu bài dài'],
  6:['Tìm câu sai','Chọn cặp từ','Điền câu vào đoạn','Đọc hiểu bài dài']
};
function reading(n,v,p,i) {
  const j=v*10+i, k=v*5+i;
  if(n===1){
    if(p===0){
      const yes=[1,0,0,1,1,0,1,0,0,1,1,1,0,1,0,0,1,1,0,0,1,0,1,0,1][k];
      const img=images[k], label=images[yes?k:(k+7)%25];
      return judge(label.word,img.symbol,label.py,'',!!yes,img.symbol+' — '+img.word+' ('+img.py+')');
    }
    return picture(1,(k+10)%25);
  }
  if(n===2){
    if(!p)return picture(2,k);
    if(p===1)return gap(2,k);
    if(p===2){
      const [a,b,yes]=judgments[k];
      const [src,py]=phonetic(a),[claim,py2]=phonetic(b);
      return judge(claim,src,py2,py,yes==='1',(yes==='1'?'Đúng':'Sai')+' · '+src);
    }
    return conversation(2,j);
  }
  if(n===3)return [conversation,gap,(_,i)=>vignette(i,3)][p](3,j);
  if(n===4){
    if(!p)return gap(4,j);
    if(p===1)return sequence(j);
    return i<10?vignette((j+13)%50):completion((j+17)%50);
  }
  if(n===5){
    if(!p)return clozeItem(v*3+Math.floor(i/5),i%5);
    if(p===1){
      const [context,answer,...wrong]=statements[j];
      return multiple('根据这段话，可以知道什么？',answer,wrong,'Đoạn văn cho thấy: '+answer+'。',{context});
    }
  }else{
    if(!p)return errorQuestion(j);
    if(p===1)return paired(j);
    if(p===2)return sentenceGap(v*2+Math.floor(i/5),i%5);
  }
  return paragraphItem(n,(n===6?25:0)+v*5+Math.floor(i/4),[0,3,1,2][i%4]);
}
const writingRows=bank('writing');
assert.equal(writingRows.length,115);
const blanks='字zì 身shēn 气qì 馆guǎn 关guān 影yǐng 词cí 游yóu 贵guì 水shuǐ 房fáng 桌zhuō 车chē 雨yǔ 备bèi 清qīng 近jìn 忘wàng 历lì 次cì 末mò 发fā 忙máng 业yè 伞sǎn'.split(' ');
const scenes={library:'图书馆里的书架和读者',bicycle:'骑自行车出行',rain:'雨天出行',cooking:'在厨房准备饭菜',meeting:'开会讨论工作','community-garden':'大家一起照料社区花园'};
function writing(n,v,p,i,q,key){
  q.scoreWeight=({3:[12,8],4:[6,8],5:[5,30],6:[100]})[n][p];
  if(q.questionType==='reorder'){
    q.instruction='用所给词语完成句子。 · Dùng hết các thẻ từ để tạo một câu hoàn chỉnh.';
    const start={3:0,4:25,5:75}[n];
    const [line,...extra]=writingRows[start+v*({3:5,4:10,5:8})[n]+i];
    const answer=line.replaceAll(' ','');
    const tokens=mix(line.split(' '),line);
    if(tokens.join('')===answer)tokens.reverse();
    q.tokens=tokens;
    q.prompt=tokens.join(' / ');
    q.vocabularyTags=[];
    key.acceptedAnswers=[answer,...extra];
    key.explanation='Trật tự tham khảo: '+answer+'。';
  }else if(n===3){
    const entry=blanks[v*5+i], char=entry[0],py=entry.slice(1);
    const sentence=key.acceptedAnswers[0];
    assert(sentence.includes(char),sentence);
    q.instruction='根据拼音写汉字。 · Điền một chữ Hán theo pinyin.';
    q.prompt=sentence.replace(char,'（'+py+'）')+'。';
    q.placeholder='Nhập một chữ Hán';
    q.vocabularyTags=[];
    key.acceptedAnswers=[char];
    key.explanation=py+' → '+char+' · '+sentence+'。';
  }else{
    if(q.imagePath) q.imageAlt=scenes[q.imagePath.split('/').at(-1).split('.')[0]];
    if(n===4){
      q.instruction='看图，用所给的词造句。 · Viết một câu hoàn chỉnh đúng với tranh, dùng từ đã cho.';
      q.prompt=q.requiredWords[0];
      key.rubric={requiredWords:2,grammar:3,meaning:3};
    }
    if(n===5){
      q.instruction=i===0?'请全部使用下列词语，写一篇80字左右的短文。':'请结合图片写一篇80字左右的短文。';
      if(!i)q.prompt='Viết khoảng 80 chữ, dùng đủ 5 từ, không bắt buộc theo thứ tự.\n'+q.requiredWords.join('　');
      key.rubric={taskCompletion:9,organization:6,language:12,mechanics:3};
    }
    if(n===6){
      q.instruction='阅读原文后缩写。 · Đọc trong 10 phút, sau đó viết trong 35 phút. Không chép nguyên văn hay thêm ý kiến riêng.';
      q.prompt='请自拟题目，将原文缩写成一篇400字左右的短文。 · Tự đặt nhan đề và tóm tắt trong khoảng 400 chữ.';
    }
    key.explanation='Chấm theo mức độ đáp ứng đề, nội dung, ngữ pháp, từ vựng và tính mạch lạc.';
  }
}

const archive=root+'archive/';
fs.mkdirSync(archive,{recursive:true});
for(const meta of index){
  const live=json(meta.path);
  const path=archive+meta.id+'.json';
  const keyPath=archive+meta.id+'.answers.json';
  // Keep previous prompts and answer keys available to pre-update drafts and history.
  if(!fs.existsSync(path)){
    assert(!live.contentVersion);
    fs.writeFileSync(path,JSON.stringify({...live,answerKeyPath:keyPath}));
    fs.writeFileSync(keyPath,JSON.stringify(json(live.answerKeyPath)));
  }
  const exam=json(path), key=json(keyPath);
  const n=exam.levelNumber,v=index.filter(m=>m.levelNumber===n).indexOf(meta);
  exam.contentVersion='skills-1';
  exam.answerKeyPath=live.answerKeyPath;
  key.contentVersion=exam.contentVersion;
  exam.description='Đề mô phỏng HSK '+n+' · '+titles[n].join(' · ')+'.';
  meta.description=exam.description;
  exam.sections[1].parts.forEach((part,p)=>{
    part.title='Phần '+(p+1)+' · '+titles[n][p];
    part.instruction=prompts[n][p];
    part.questions=part.questions.map((old,i)=>{
      if(n===1 && p>=2){
        old.instruction=part.instruction;
        return old;
      }
      const [q,entry]=reading(n,v,p,i);
      key.answers[old.id]=entry;
      return {id:old.id,partId:part.id,repeatCount:0,difficulty:old.difficulty,scoreWeight:old.scoreWeight,instruction:part.instruction,...q};
    });
  });
  exam.sections[2]?.parts.forEach((part,p)=>{
    const title = n===6?'Tóm tắt bài đọc':p===0?'Xếp từ thành câu':n===3?'Viết chữ Hán':n===4?'Đặt câu theo tranh':'Viết đoạn văn';
    part.title='Phần '+(p+1)+' · '+title;
    part.instruction=title;
    part.questions.forEach((q,i)=>writing(n,v,p,i,q,key.answers[q.id]));
  });
  let number=0;
  for(const section of exam.sections)for(const part of section.parts){
    part.firstNumber=number+1;
    for(const q of part.questions)q.examNumber=++number;
  }
  write(meta.path,exam);
  write(exam.answerKeyPath,key);
}
write(root+'exams/index.json',index);
